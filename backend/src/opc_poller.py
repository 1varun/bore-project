"""OPC UA ingestion managed as background asyncio tasks.

The manager owns the OPC UA connection, creates one poller per tier, and feeds
samples directly to the in-process writer and live WebSocket hub. Poll states
are seeded from tag_current/setup_current on reconnect so transient drops do not
cause write bursts, and chunk reads across tiers are serialized so Tier 3 bulk
reads do not starve Tier 1.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import tempfile
from datetime import datetime, timezone
from typing import Any, Callable, Optional

from asyncua import Client

from .jsonutil import jsonable
from .tag_sync import excel_path, is_integer_data_type, load_and_validate_excel

logger = logging.getLogger("bore.ingestion")

# OPC UA status severity: bit 31 = Bad, bit 30 = Uncertain, neither = Good.
OPC_BAD_SEVERITY_MASK = 0x80000000
# Recorded for tags whose chunk read failed (OPC UA BadCommunicationError) or
# that the server omitted from a read response (OPC UA BadNoData). Writing
# these as bad-quality rows makes trends show a gap instead of carrying the
# last value forward as if it were still being observed.
QUALITY_READ_FAILED = 0x80050000
QUALITY_MISSING_VALUE = 0x809B0000

_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _decode_json_value(value: Any) -> Any:
    if isinstance(value, str):
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            return value
    return value


def _data_value_fields(data_value):
    """Return (value, quality_code, usable, source_timestamp).

    `usable` is False only for Bad severity. Uncertain values are kept (with
    their quality code stored) so the poller agrees with the database, whose
    rollups and trend queries treat only the Bad bit as unusable.
    """
    status = getattr(data_value, "StatusCode", None)
    quality_code = int(status.value) if status is not None else 0
    is_good = (quality_code & OPC_BAD_SEVERITY_MASK) == 0
    variant = getattr(data_value, "Value", None)
    value = jsonable(variant.Value if variant is not None else None)
    source_timestamp = getattr(data_value, "SourceTimestamp", None)
    if source_timestamp is not None:
        if source_timestamp.tzinfo is None:
            source_timestamp = source_timestamp.replace(tzinfo=timezone.utc)
        source_timestamp = source_timestamp.isoformat().replace("+00:00", "Z")
    return value, quality_code, is_good, source_timestamp


def _tags_from_workbook() -> Optional[list[dict]]:
    """Last-resort tag source when neither the database nor the cache is available."""
    path = excel_path()
    if not path:
        return None
    try:
        df, invalid_cells = load_and_validate_excel(path)
    except Exception:
        logger.warning("Could not read tag workbook %s", path, exc_info=True)
        return None
    if invalid_cells or df is None:
        return None
    tags = []
    for row in df.to_dict("records"):
        if row.get("is_active") is False or not row.get("node_path"):
            continue
        tags.append(
            {
                "name": row["tag_name"],
                "nodeId": row["node_path"],
                "tier": int(row.get("logging_tier") or 2),
                "kind": row.get("value_kind") or "numeric",
                "data_type": row.get("data_type"),
                "absolute_deadband": row.get("absolute_deadband"),
            }
        )
    return tags or None


class TagState:
    __slots__ = (
        "value_kind",
        "exact_change",
        "absolute_deadband",
        "initialized",
        "last_value",
        "last_log_time",
        "last_quality_code",
    )

    def __init__(
        self,
        value_kind: str = "numeric",
        exact_change: bool = False,
        absolute_deadband: Optional[float] = None,
    ):
        self.value_kind = value_kind
        self.exact_change = exact_change
        self.absolute_deadband = absolute_deadband
        self.initialized = False
        self.last_value = None
        self.last_log_time = _EPOCH
        self.last_quality_code = None


def _new_poll_metrics() -> dict:
    return {
        "cycles": 0,
        "tags_read": 0,
        "non_good": 0,
        "missing_values": 0,
        "chunk_failures": 0,
        "reconnects": 0,
        "publish_failures": 0,
        "overruns": 0,
        "cycle_seconds": 0.0,
        "max_cycle_seconds": 0.0,
        "read_seconds": 0.0,
        "quality_codes": {},
    }


async def _sleep_or_stop(stop_event: Optional[asyncio.Event], seconds: float) -> None:
    if seconds <= 0:
        return
    if stop_event is None:
        await asyncio.sleep(seconds)
        return
    try:
        await asyncio.wait_for(stop_event.wait(), timeout=seconds)
    except asyncio.TimeoutError:
        pass


def _metrics_report(name: str, tier: int, interval: float, metrics: dict) -> dict:
    report = {
        "name": name,
        "tier": tier,
        "interval_seconds": interval,
        "timestamp": _utc_iso(),
        **metrics,
    }
    report["quality_codes"] = dict(metrics.get("quality_codes", {}))
    return report


async def _report_poll_metrics(
    name: str,
    tier: int,
    interval: float,
    metrics: dict,
    on_report: Optional[Callable[[dict], None]],
    report_interval: float,
) -> None:
    loop = asyncio.get_running_loop()
    metrics_started = loop.time()
    while True:
        await asyncio.sleep(report_interval)
        elapsed = loop.time() - metrics_started
        cycles = max(metrics["cycles"], 1)
        logger.info(
            "[%s] Poll metrics (%0.0fs): cycles=%d tags_read=%d non_good=%d "
            "missing=%d chunk_failures=%d publish_failures=%d overruns=%d "
            "reconnects=%d avg_cycle=%.3fs max_cycle=%.3fs read_time=%.3fs quality_codes=%s",
            name,
            elapsed,
            metrics["cycles"],
            metrics["tags_read"],
            metrics["non_good"],
            metrics["missing_values"],
            metrics["chunk_failures"],
            metrics["publish_failures"],
            metrics["overruns"],
            metrics["reconnects"],
            metrics["cycle_seconds"] / cycles,
            metrics["max_cycle_seconds"],
            metrics["read_seconds"],
            metrics["quality_codes"],
        )
        if on_report is not None:
            try:
                on_report(_metrics_report(name, tier, interval, metrics.copy()))
            except Exception:
                logger.exception("[%s] Failed to record poll metrics", name)
        metrics.clear()
        metrics.update(_new_poll_metrics())
        metrics_started = loop.time()


class TieredPoller:
    CHUNK_SIZE = 250
    MAX_CHUNK_FAILURES = 5

    def __init__(
        self,
        name: str,
        tier: int,
        interval: float,
        heartbeat_minutes: float,
        opc_client,
        nodes: list,
        publish=None,
        on_report=None,
        session_id: Optional[int] = None,
        well_id: Optional[int] = None,
        tier1_deadband_pct: float = 0.005,
        deadband_pct: float = 0.01,
        tier3_deadband_pct: float = 0.0,
        metrics_interval: float = 60.0,
        tag_kinds: Optional[dict] = None,
        stop_event: Optional[asyncio.Event] = None,
        read_lock: Optional[asyncio.Lock] = None,
        initial_states: Optional[dict[str, tuple[Any, datetime, Optional[int]]]] = None,
        context_provider: Optional[Callable[[], tuple[Optional[int], Optional[int]]]] = None,
        exact_change_tags: Optional[set[str]] = None,
        tag_deadbands: Optional[dict] = None,
    ):
        self.name = name
        self.tier = tier
        self.interval = interval
        self.heartbeat_minutes = heartbeat_minutes
        self.opc_client = opc_client
        self.nodes = nodes
        self.publish = publish
        self.on_report = on_report
        self.session_id = session_id
        self.well_id = well_id
        self.tier1_deadband_pct = tier1_deadband_pct
        self.deadband_pct = deadband_pct
        self.tier3_deadband_pct = tier3_deadband_pct
        self.metrics_interval = metrics_interval
        self.stop_event = stop_event
        self.read_lock = read_lock
        self.context_provider = context_provider
        self.tag_kinds = tag_kinds or {}
        # Tags (integer counters/codes) whose every change is significant.
        self.exact_change_tags = exact_change_tags or set()
        # Optional per-tag absolute deadband (in the tag's engineering unit).
        self.tag_deadbands = tag_deadbands or {}
        self.topic = f"rig/live/tier{tier}"
        self.states: dict[str, TagState] = {}
        seeded = initial_states or {}
        for tag_name, _ in nodes:
            state = TagState(
                self.tag_kinds.get(tag_name, "numeric"),
                exact_change=tag_name in self.exact_change_tags,
                absolute_deadband=self.tag_deadbands.get(tag_name),
            )
            if tag_name in seeded:
                val, last_time, quality_code = seeded[tag_name]
                state.initialized = True
                state.last_value = val
                state.last_log_time = last_time or _EPOCH
                state.last_quality_code = quality_code
            self.states[tag_name] = state

    def _should_log(self, state: TagState, val, now: datetime) -> bool:
        # Publish the first observation (checking `initialized` so legitimate
        # None values do not re-trigger on every poll).
        if not state.initialized:
            return True

        elapsed_min = (now - state.last_log_time).total_seconds() / 60.0
        if self.heartbeat_minutes > 0 and elapsed_min >= self.heartbeat_minutes:
            return True

        if val is None or state.last_value is None:
            return val != state.last_value

        if state.value_kind != "numeric" or state.exact_change:
            return val != state.last_value

        if state.absolute_deadband is not None:
            try:
                return abs(float(val) - float(state.last_value)) > float(state.absolute_deadband)
            except (TypeError, ValueError):
                return val != state.last_value

        if self.tier == 3:
            deadband_pct = self.tier3_deadband_pct
            zero_threshold = 0.0
        elif self.tier == 1:
            deadband_pct = self.tier1_deadband_pct
            zero_threshold = 0.0001
        else:
            deadband_pct = self.deadband_pct
            zero_threshold = 0.0001

        try:
            v_new, v_old = float(val), float(state.last_value)
            threshold = max(zero_threshold, deadband_pct * abs(v_old))
            return abs(v_new - v_old) > threshold
        except (ValueError, TypeError):
            return val != state.last_value

    async def _read_chunk(self, node_objs: list):
        if self.read_lock is None:
            return await self.opc_client.read_attributes(node_objs)
        async with self.read_lock:
            return await self.opc_client.read_attributes(node_objs)

    async def run(self):
        if self.publish is None:
            raise RuntimeError(f"{self.name}: no publish callback configured")
        loop = asyncio.get_running_loop()
        logger.info(
            "[%s] Tier %s | %ss interval | %s tags",
            self.name,
            self.tier,
            self.interval,
            len(self.nodes),
        )
        metrics = _new_poll_metrics()
        if self.on_report is not None:
            try:
                self.on_report(_metrics_report(self.name, self.tier, self.interval, metrics.copy()))
            except Exception:
                logger.exception("[%s] Failed to publish initial metrics", self.name)
        metrics_task = asyncio.create_task(
            _report_poll_metrics(
                self.name,
                self.tier,
                self.interval,
                metrics,
                self.on_report,
                self.metrics_interval,
            )
        )
        chunk_failures: dict[int, int] = {}

        try:
            while not (self.stop_event is not None and self.stop_event.is_set()):
                try:
                    t0 = loop.time()
                    to_publish: dict = {}
                    quality_to_publish: dict = {}
                    source_timestamps: dict = {}
                    observed_timestamps: dict = {}
                    pending_states = {}
                    chunks_attempted = 0
                    chunks_succeeded = 0

                    for i in range(0, len(self.nodes), self.CHUNK_SIZE):
                        chunk_index = i // self.CHUNK_SIZE
                        chunk = self.nodes[i : i + self.CHUNK_SIZE]
                        tag_names = [n[0] for n in chunk]
                        node_objs = [n[1] for n in chunk]
                        chunks_attempted += 1

                        read_started = loop.time()
                        try:
                            data_values = await self._read_chunk(node_objs)
                            metrics["read_seconds"] += loop.time() - read_started
                            chunk_failures[chunk_index] = 0
                            chunks_succeeded += 1
                        except Exception as error:
                            self._mark_unread(
                                tag_names,
                                QUALITY_READ_FAILED,
                                to_publish,
                                quality_to_publish,
                                source_timestamps,
                                observed_timestamps,
                                pending_states,
                            )
                            failures = chunk_failures.get(chunk_index, 0) + 1
                            chunk_failures[chunk_index] = failures
                            metrics["chunk_failures"] += 1
                            metrics["read_seconds"] += loop.time() - read_started
                            logger.error(
                                "[%s] Chunk %s read error (%s/%s): %s",
                                self.name,
                                chunk_index,
                                failures,
                                self.MAX_CHUNK_FAILURES,
                                error,
                            )
                            if failures >= self.MAX_CHUNK_FAILURES:
                                metrics["reconnects"] += 1
                                logger.critical(
                                    "[%s] OPC chunk %s failed %s consecutive polls. Reconnecting.",
                                    self.name,
                                    chunk_index,
                                    self.MAX_CHUNK_FAILURES,
                                )
                                raise RuntimeError(
                                    f"{self.name}: OPC chunk {chunk_index} repeatedly failed"
                                ) from error
                            continue

                        chunk_observed_at = datetime.now(timezone.utc)
                        if len(data_values) != len(tag_names):
                            missing = abs(len(tag_names) - len(data_values))
                            metrics["missing_values"] += missing
                            logger.warning(
                                "[%s] OPC returned %s values for %s requested tags in chunk %s.",
                                self.name,
                                len(data_values),
                                len(tag_names),
                                chunk_index,
                            )

                        if len(data_values) < len(tag_names):
                            self._mark_unread(
                                tag_names[len(data_values):],
                                QUALITY_MISSING_VALUE,
                                to_publish,
                                quality_to_publish,
                                source_timestamps,
                                observed_timestamps,
                                pending_states,
                                observed_at=chunk_observed_at,
                            )

                        metrics["tags_read"] += len(data_values)
                        for tag_name, data_value in zip(tag_names, data_values):
                            val, quality_code, is_good, source_timestamp = _data_value_fields(
                                data_value
                            )
                            code_key = str(quality_code)
                            metrics["quality_codes"][code_key] = (
                                metrics["quality_codes"].get(code_key, 0) + 1
                            )
                            if not is_good:
                                metrics["non_good"] += 1
                                if self.tier == 3:
                                    # Keep the last known setup value and its
                                    # observed time. Bad quality must not become
                                    # a fake "Unreachable" setup change. Remember
                                    # the quality so recovery can be published.
                                    self.states[tag_name].last_quality_code = quality_code
                                    continue
                                # Do not treat stale/sentinel values with Bad quality as valid readings.
                                val = None

                            state = self.states[tag_name]
                            quality_changed = (
                                state.last_quality_code is not None
                                and quality_code != state.last_quality_code
                            )
                            if self._should_log(state, val, chunk_observed_at) or quality_changed:
                                to_publish[tag_name] = val
                                quality_to_publish[tag_name] = quality_code
                                source_timestamps[tag_name] = source_timestamp
                                observed_timestamps[tag_name] = chunk_observed_at.isoformat().replace(
                                    "+00:00", "Z"
                                )
                                pending_states[tag_name] = state

                    # For slow tiers (e.g. hourly Tier 3), do not wait 5 hours if the
                    # entire poll cycle failed to read a single chunk.
                    if chunks_attempted > 0 and chunks_succeeded == 0 and self.interval >= 60:
                        metrics["reconnects"] += 1
                        raise RuntimeError(
                            f"{self.name}: all {chunks_attempted} OPC chunk reads failed"
                        )

                    if to_publish:
                        published_at = datetime.now(timezone.utc)
                        session_id, well_id = (
                            self.context_provider()
                            if self.context_provider is not None
                            else (self.session_id, self.well_id)
                        )
                        payload = {
                            "timestamp": published_at.isoformat().replace("+00:00", "Z"),
                            "tier": self.tier,
                            "data": to_publish,
                            "quality": quality_to_publish,
                            "source_timestamps": source_timestamps,
                            "observed_timestamps": observed_timestamps,
                            "session_id": session_id,
                            "well_id": well_id,
                        }
                        try:
                            await self.publish(payload)
                        except asyncio.CancelledError:
                            raise
                        except Exception as error:
                            metrics["publish_failures"] += 1
                            logger.warning(
                                "[%s] Publish failed (%s); values remain pending for retry.",
                                self.name,
                                error,
                            )
                        else:
                            self._commit_published_states(
                                pending_states, to_publish, quality_to_publish, published_at
                            )
                            logger.debug("[%s] Published %s tags", self.name, len(to_publish))

                    cycle_seconds = loop.time() - t0
                    metrics["cycles"] += 1
                    metrics["cycle_seconds"] += cycle_seconds
                    metrics["max_cycle_seconds"] = max(
                        metrics["max_cycle_seconds"], cycle_seconds
                    )
                    if cycle_seconds > self.interval:
                        metrics["overruns"] += 1

                    await _sleep_or_stop(
                        self.stop_event, max(0.0, self.interval - cycle_seconds)
                    )

                except RuntimeError:
                    raise
                except asyncio.CancelledError:
                    raise
                except Exception as error:
                    logger.error(
                        "[%s] Transient poll error (will retry): %s",
                        self.name,
                        error,
                        exc_info=True,
                    )
                    await _sleep_or_stop(self.stop_event, self.interval)
        finally:
            metrics_task.cancel()
            await asyncio.gather(metrics_task, return_exceptions=True)
            if any(
                metrics[key]
                for key in ("cycles", "chunk_failures", "reconnects", "publish_failures")
            ) and self.on_report is not None:
                try:
                    self.on_report(
                        _metrics_report(self.name, self.tier, self.interval, metrics.copy())
                    )
                except Exception:
                    logger.exception("[%s] Failed to record final metrics", self.name)

    def _mark_unread(
        self,
        tag_names: list[str],
        quality_code: int,
        to_publish: dict,
        quality_to_publish: dict,
        source_timestamps: dict,
        observed_timestamps: dict,
        pending_states: dict,
        observed_at: Optional[datetime] = None,
    ) -> None:
        """Record tags that could not be read this cycle as Bad quality.

        Only Tier 1/2 telemetry is marked (Tier 3 setup values are change
        events, not trends). A tag is recorded once per failure episode: the
        state's quality code is set to the failure code, so the next good read
        is logged immediately because its quality differs.
        """
        if self.tier == 3:
            return
        observed_at = observed_at or datetime.now(timezone.utc)
        observed_iso = observed_at.isoformat().replace("+00:00", "Z")
        for tag_name in tag_names:
            state = self.states.get(tag_name)
            if state is None or state.last_quality_code == quality_code:
                continue
            to_publish[tag_name] = None
            quality_to_publish[tag_name] = quality_code
            source_timestamps[tag_name] = None
            observed_timestamps[tag_name] = observed_iso
            pending_states[tag_name] = state

    @staticmethod
    def _commit_published_states(pending_states, values, quality_codes, observed_at):
        for tag_name, state in pending_states.items():
            state.initialized = True
            state.last_value = values[tag_name]
            state.last_log_time = observed_at
            state.last_quality_code = quality_codes[tag_name]


class IngestionManager:
    def __init__(self, settings, pool, writer, live_hub, availability_tracker=None):
        self.settings = settings
        self.pool = pool
        self.writer = writer
        self.live_hub = live_hub
        self.availability_tracker = availability_tracker
        self.stop_event = asyncio.Event()
        self.wake_event = asyncio.Event()
        self._task: Optional[asyncio.Task] = None
        self.reload_event = asyncio.Event()
        self.tier_reports: dict[str, dict] = {}
        self._read_lock = asyncio.Lock()
        self.active_session_id: Optional[int] = None
        self.active_well_id: Optional[int] = None
        now = _utc_iso()
        self.opc_report = {
            "opc_connected": False,
            "timestamp": now,
            "received_at": now,
        }
        self.last_report_at = now

    async def start(self) -> None:
        self._task = asyncio.create_task(self._supervise(), name="bore-ingestion")
        self._task.add_done_callback(self._task_done)
        logger.info("Ingestion manager started")

    async def _supervise(self) -> None:
        """Restart the ingestion loop if it ever exits unexpectedly."""
        while not self.stop_event.is_set():
            try:
                await self._run()
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Ingestion loop crashed; restarting")
                if self.opc_report.get("opc_connected"):
                    self._set_opc(False)
                try:
                    await asyncio.wait_for(
                        self.stop_event.wait(), timeout=self.settings.opc_retry_delay
                    )
                except asyncio.TimeoutError:
                    pass

    def _task_done(self, task: asyncio.Task) -> None:
        if task.cancelled():
            return
        error = task.exception()
        if error is not None:
            logger.error("Ingestion manager stopped unexpectedly: %s", error, exc_info=error)

    def request_reload(self) -> None:
        """Ask the manager to reload tag metadata and reconnect to OPC."""
        self.reload_event.set()
        self.wake_event.set()

    def set_active_context(
        self, session_id: Optional[int], well_id: Optional[int]
    ) -> None:
        self.active_session_id = session_id
        self.active_well_id = well_id

    def _current_context(self) -> tuple[Optional[int], Optional[int]]:
        return self.active_session_id, self.active_well_id

    def snapshot(self) -> dict:
        return {
            "opc": dict(self.opc_report),
            "tiers": dict(self.tier_reports),
            "received_at": self.last_report_at,
        }

    def _set_opc(self, connected: bool) -> None:
        now = _utc_iso()
        self.opc_report = {
            "opc_connected": bool(connected),
            "timestamp": now,
            "received_at": now,
        }
        self.last_report_at = now

    def _on_tier_report(self, report: dict) -> None:
        report = dict(report)
        report["received_at"] = _utc_iso()
        self.tier_reports[str(report.get("tier", "unknown"))] = report
        self.last_report_at = report["received_at"]

    async def stop(self) -> None:
        self.stop_event.set()
        self.wake_event.set()
        task = self._task
        if task is None:
            return
        try:
            await asyncio.wait_for(task, timeout=self.settings.shutdown_timeout_seconds)
        except asyncio.TimeoutError:
            logger.warning(
                "Ingestion did not stop within %ss; cancelling",
                self.settings.shutdown_timeout_seconds,
            )
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        self._task = None
        self._set_opc(False)
        logger.info("Ingestion manager stopped")

    async def _wait_change(self, timeout: float) -> None:
        try:
            await asyncio.wait_for(self.wake_event.wait(), timeout=max(0.0, timeout))
        except asyncio.TimeoutError:
            pass
        finally:
            self.wake_event.clear()

    async def _fetch_active_tags(self) -> list[dict]:
        """Load active tags from the database, falling back to the local cache.

        The cache lets ingestion (re)connect to OPC and keep spooling locally
        while the database is unavailable.
        """
        try:
            async with self.pool.acquire() as conn:
                rows = await conn.fetch(
                    """
                    SELECT tag_name, node_path, logging_tier, value_kind, data_type, absolute_deadband
                    FROM opc_tags
                    WHERE is_active = TRUE
                    """
                )
                active_session = await conn.fetchrow(
                    """
                    SELECT id, well_id
                    FROM ingestion_sessions
                    WHERE status = 'running'
                    ORDER BY started_at DESC
                    LIMIT 1
                    """
                )
        except asyncio.CancelledError:
            raise
        except Exception as error:
            cached = await asyncio.to_thread(self._read_tag_cache)
            if cached is None:
                cached = await asyncio.to_thread(_tags_from_workbook)
            if not cached:
                raise
            logger.warning(
                "Database unavailable (%s); using %s cached tag definitions", error, len(cached)
            )
            return cached

        if active_session:
            self.set_active_context(active_session["id"], active_session["well_id"])
        else:
            self.set_active_context(None, None)

        tags = []
        for row in rows:
            try:
                tier = int(row["logging_tier"]) if row["logging_tier"] is not None else 2
            except (TypeError, ValueError):
                tier = 2
            tags.append(
                {
                    "name": row["tag_name"],
                    "nodeId": row["node_path"],
                    "tier": tier,
                    "kind": row["value_kind"] or "numeric",
                    "data_type": row["data_type"],
                    "absolute_deadband": row["absolute_deadband"],
                }
            )
        if tags:
            try:
                await asyncio.to_thread(self._write_tag_cache, tags)
            except Exception:
                logger.warning("Could not update local tag cache", exc_info=True)
        return tags

    def _cache_path(self) -> Optional[str]:
        return getattr(self.settings, "tag_cache_path", None)

    def _read_tag_cache(self) -> Optional[list[dict]]:
        path = self._cache_path()
        if not path or not os.path.exists(path):
            return None
        try:
            with open(path, "r", encoding="utf-8") as handle:
                payload = json.load(handle)
        except (OSError, ValueError):
            logger.warning("Local tag cache %s is unreadable", path, exc_info=True)
            return None
        tags = payload.get("tags") if isinstance(payload, dict) else None
        if not isinstance(tags, list) or not tags:
            return None
        return [tag for tag in tags if isinstance(tag, dict) and tag.get("name")]

    def _write_tag_cache(self, tags: list[dict]) -> None:
        path = self._cache_path()
        if not path:
            return
        directory = os.path.dirname(path) or "."
        os.makedirs(directory, exist_ok=True)
        fd, tmp_path = tempfile.mkstemp(prefix=".tag_cache.", dir=directory)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump({"saved_at": _utc_iso(), "tags": tags}, handle)
            os.replace(tmp_path, path)
        except BaseException:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
            raise

    async def _load_seed_states(self) -> dict[str, tuple[Any, datetime, Optional[int]]]:
        """Seed in-memory tag states from tag_current and setup_current."""
        seeds: dict[str, tuple[Any, datetime, Optional[int]]] = {}
        try:
            async with self.pool.acquire() as conn:
                current_rows = await conn.fetch(
                    """
                    SELECT tag_name, COALESCE(value_json, to_jsonb(value)) AS val,
                           time, quality_code
                    FROM tag_current
                    """
                )
                setup_rows = await conn.fetch(
                    """
                    SELECT tag_name, value AS val, observed_at AS time, quality_code
                    FROM setup_current
                    """
                )
        except Exception:
            logger.debug("Could not seed initial tag states", exc_info=True)
            return seeds

        for row in (*current_rows, *setup_rows):
            seeds[row["tag_name"]] = (
                _decode_json_value(row["val"]),
                row["time"] or _EPOCH,
                row["quality_code"],
            )
        return seeds

    async def publish_sample(self, payload: dict) -> None:
        tier = int(payload.get("tier", 2))
        if tier == 3:
            # Tier 3 is hourly and changes are rare. Put the batch on the
            # writer's durable setup queue; PostgreSQL can be unavailable
            # without blocking the poller.
            queued = await self.writer.enqueue_setup(payload)
            if not queued:
                raise RuntimeError("Tier 3 setup persistence failed")
            self.live_hub.broadcast(payload)
        else:
            self.writer.enqueue(payload)
            self.live_hub.broadcast(payload)

    async def _wait_for_reload(self) -> None:
        await self.reload_event.wait()

    async def _run_session(self, tags: list[dict]) -> None:
        opc_client = Client(url=self.settings.opc_url, timeout=10)
        try:
            await opc_client.connect()
        except asyncio.CancelledError:
            raise
        except Exception:
            if self.availability_tracker is not None:
                try:
                    await self.availability_tracker.transition(
                        "opc_disconnected", reason="opc_connect_failed"
                    )
                except Exception:
                    logger.debug("Could not record opc_disconnected state", exc_info=True)
            raise

        try:
            logger.info("Connected to OPC UA at %s", self.settings.opc_url)
            self._set_opc(True)
            if self.availability_tracker is not None:
                await self.availability_tracker.transition(
                    "connected", reason="opc_connected"
                )
            seed_states = await self._load_seed_states()
            tier_nodes: dict[int, list] = {1: [], 2: [], 3: []}

            for tag in tags:
                node_id = tag.get("nodeId")
                if not node_id:
                    logger.warning("Skipping tag %r - missing node_path.", tag.get("name"))
                    continue
                if not (node_id.startswith("ns=") or node_id.startswith("i=")):
                    node_id = f"ns=1;s={node_id}"
                node = opc_client.get_node(node_id)
                tier = tag.get("tier", 2)
                if tier in tier_nodes:
                    tier_nodes[tier].append((tag["name"], node))
                else:
                    logger.warning(
                        "Unknown tier %s for %r - defaulting to Tier 2.", tier, tag["name"]
                    )
                    tier_nodes[2].append((tag["name"], node))

            tag_kinds = {
                tag["name"]: tag.get("kind", "numeric") for tag in tags
            }
            exact_change_tags = {
                tag["name"] for tag in tags if is_integer_data_type(tag.get("data_type"))
            }
            tag_deadbands = {
                tag["name"]: tag.get("absolute_deadband")
                for tag in tags
                if tag.get("absolute_deadband") is not None
            }
            common = {
                "publish": self.publish_sample,
                "on_report": self._on_tier_report,
                "stop_event": self.stop_event,
                "tier1_deadband_pct": self.settings.tier1_deadband_pct,
                "deadband_pct": self.settings.deadband_pct,
                "tier3_deadband_pct": self.settings.tier3_deadband_pct,
                "metrics_interval": self.settings.poll_metrics_interval,
                "tag_kinds": tag_kinds,
                "read_lock": self._read_lock,
                "initial_states": seed_states,
                "context_provider": self._current_context,
                "exact_change_tags": exact_change_tags,
                "tag_deadbands": tag_deadbands,
            }
            pollers = [
                TieredPoller(
                    "High-Freq",
                    1,
                    self.settings.tier1_interval,
                    self.settings.tier1_heartbeat_minutes,
                    opc_client,
                    tier_nodes[1],
                    **common,
                ),
                TieredPoller(
                    "Low-Freq",
                    2,
                    self.settings.tier2_interval,
                    self.settings.heartbeat_minutes,
                    opc_client,
                    tier_nodes[2],
                    **common,
                ),
                TieredPoller(
                    "Minimum-Freq",
                    3,
                    self.settings.tier3_interval,
                    self.settings.tier3_heartbeat_minutes,
                    opc_client,
                    tier_nodes[3],
                    **common,
                ),
            ]
            pollers = [poller for poller in pollers if poller.nodes]
            if not pollers:
                logger.warning("No pollable tags configured")
                await self._wait_change(self.settings.session_reconcile_interval)
                return

            poller_tasks = [
                asyncio.create_task(poller.run(), name=f"bore-poller-tier{poller.tier}")
                for poller in pollers
            ]
            reload_task = asyncio.create_task(
                self._wait_for_reload(), name="bore-tag-reload"
            )
            try:
                done, _ = await asyncio.wait(
                    [*poller_tasks, reload_task],
                    return_when=asyncio.FIRST_COMPLETED,
                )
                if self.stop_event.is_set():
                    await asyncio.gather(*poller_tasks, return_exceptions=True)
                    return
                if reload_task in done:
                    logger.info("Tag metadata reload requested; reconnecting ingestion")
                    return
                for task in done:
                    if task is reload_task:
                        continue
                    try:
                        task.result()
                    except asyncio.CancelledError:
                        raise
                    except Exception as error:
                        logger.error("Poller terminated: %s", error)
                return
            finally:
                for task in [*poller_tasks, reload_task]:
                    if not task.done():
                        task.cancel()
                await asyncio.gather(*poller_tasks, reload_task, return_exceptions=True)
        finally:
            if self.opc_report.get("opc_connected"):
                self._set_opc(False)
            if self.availability_tracker is not None and not self.stop_event.is_set():
                try:
                    await self.availability_tracker.transition(
                        "opc_disconnected", reason="opc_session_ended"
                    )
                except Exception:
                    logger.debug("Could not record opc_disconnected transition", exc_info=True)
            try:
                await asyncio.wait_for(opc_client.disconnect(), timeout=5.0)
            except Exception as error:
                logger.warning("Error disconnecting OPC client: %s", error)

    async def _run(self) -> None:
        """Poll OPC continuously; well association is derived from timestamps."""
        warning_logged_for_no_tags = False
        while not self.stop_event.is_set():
            if self.reload_event.is_set():
                self.reload_event.clear()
            try:
                tags = await self._fetch_active_tags()
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.warning("Could not load active tags: %s", error)
                await self._wait_change(self.settings.session_reconcile_interval)
                continue

            if not tags:
                if not warning_logged_for_no_tags:
                    logger.warning(
                        "No active tags in opc_tags; waiting for tags to be imported."
                    )
                    warning_logged_for_no_tags = True
                if self.opc_report.get("opc_connected"):
                    self._set_opc(False)
                await self._wait_change(self.settings.session_reconcile_interval)
                continue
            warning_logged_for_no_tags = False

            try:
                await self._run_session(tags)
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.error(
                    "OPC connection/session error: %s - retrying in %ss",
                    error,
                    self.settings.opc_retry_delay,
                    exc_info=True,
                )
            finally:
                if self.opc_report.get("opc_connected"):
                    self._set_opc(False)

            if self.reload_event.is_set():
                continue
            if not self.stop_event.is_set():
                await self._wait_change(self.settings.opc_retry_delay)
