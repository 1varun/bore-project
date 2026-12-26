"""Lightweight PostgreSQL LISTEN/NOTIFY IPC between bore-ingestor and bore-backend.

PostgreSQL NOTIFY enforces an 8,000-byte payload limit, so large multi-tag
batches are automatically split into self-contained JSON messages under 7,500
bytes per notification.
"""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any, Callable, Optional

import asyncpg

logger = logging.getLogger("bore.ipc")

LIVE_CHANNEL = "bore_live_telemetry"
CONTROL_CHANNEL = "bore_ingestor_control"
_MAX_NOTIFY_BYTES = 7200


def split_live_payload_for_notify(
    payload: dict, max_bytes: int = _MAX_NOTIFY_BYTES
) -> list[str]:
    """Serialize payload into one or more JSON strings each <= max_bytes."""
    full_text = json.dumps(payload, separators=(",", ":"), default=str)
    if len(full_text.encode("utf-8")) <= max_bytes:
        return [full_text]

    data = payload.get("data")
    if not isinstance(data, dict) or not data:
        return []

    base = {
        key: val
        for key, val in payload.items()
        if key not in ("data", "quality", "source_timestamps", "observed_timestamps", "meta")
    }
    quality_all = payload.get("quality") if isinstance(payload.get("quality"), dict) else {}
    source_all = (
        payload.get("source_timestamps")
        if isinstance(payload.get("source_timestamps"), dict)
        else {}
    )
    observed_all = (
        payload.get("observed_timestamps")
        if isinstance(payload.get("observed_timestamps"), dict)
        else {}
    )

    chunks: list[str] = []
    cur_data: dict[str, Any] = {}
    cur_quality: dict[str, Any] = {}
    cur_source: dict[str, Any] = {}
    cur_observed: dict[str, Any] = {}

    def build_chunk() -> str:
        msg = {**base, "data": cur_data}
        if cur_quality:
            msg["quality"] = cur_quality
        if cur_source:
            msg["source_timestamps"] = cur_source
        if cur_observed:
            msg["observed_timestamps"] = cur_observed
        return json.dumps(msg, separators=(",", ":"), default=str)

    for tag, value in data.items():
        cur_data[tag] = value
        if tag in quality_all:
            cur_quality[tag] = quality_all[tag]
        if tag in source_all:
            cur_source[tag] = source_all[tag]
        if tag in observed_all:
            cur_observed[tag] = observed_all[tag]

        encoded = build_chunk()
        if len(encoded.encode("utf-8")) > max_bytes and len(cur_data) > 1:
            # Pop the last tag into the next chunk.
            cur_data.pop(tag)
            cur_quality.pop(tag, None)
            cur_source.pop(tag, None)
            cur_observed.pop(tag, None)
            chunks.append(build_chunk())

            cur_data = {tag: value}
            cur_quality = {tag: quality_all[tag]} if tag in quality_all else {}
            cur_source = {tag: source_all[tag]} if tag in source_all else {}
            cur_observed = {tag: observed_all[tag]} if tag in observed_all else {}

    if cur_data:
        single = build_chunk()
        if len(single.encode("utf-8")) <= max_bytes:
            chunks.append(single)
        else:
            logger.debug("Skipping oversized single-tag notify payload (%s bytes)", len(single))
    return chunks


class PostgresLivePublisher:
    """Publishes live telemetry payloads from the ingestor via pg_notify."""

    def __init__(self, pool, channel: str = LIVE_CHANNEL):
        self.pool = pool
        self.channel = channel
        self._queue: asyncio.Queue = asyncio.Queue(maxsize=500)
        self._task: Optional[asyncio.Task] = None
        self.dropped_notifications = 0

    async def start(self) -> None:
        self._task = asyncio.create_task(self._run(), name="bore-ipc-pub")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None

    def broadcast(self, payload: dict) -> None:
        try:
            self._queue.put_nowait(payload)
        except asyncio.QueueFull:
            try:
                self._queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
            try:
                self._queue.put_nowait(payload)
            except asyncio.QueueFull:
                pass
            self.dropped_notifications += 1

    async def _run(self) -> None:
        while True:
            payload = await self._queue.get()
            try:
                chunks = split_live_payload_for_notify(payload)
                if not chunks:
                    continue
                async with self.pool.acquire() as conn:
                    for text in chunks:
                        await conn.execute(
                            "SELECT pg_notify($1, $2)", self.channel, text
                        )
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.debug("Could not publish live pg_notify: %s", error)


class PostgresChannelListener:
    """Maintains a dedicated asyncpg LISTEN connection with automatic reconnect."""

    def __init__(
        self,
        settings,
        channel: str,
        on_message: Callable[[dict], None],
        *,
        name: str = "bore-ipc-sub",
    ):
        self.settings = settings
        self.channel = channel
        self.on_message = on_message
        self.name = name
        self._stop = asyncio.Event()
        self._task: Optional[asyncio.Task] = None

    async def start(self) -> None:
        self._stop.clear()
        self._task = asyncio.create_task(self._run(), name=self.name)

    async def stop(self) -> None:
        self._stop.set()
        if self._task is not None:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None

    async def _run(self) -> None:
        while not self._stop.is_set():
            conn: Optional[asyncpg.Connection] = None
            try:
                conn = await asyncpg.connect(
                    user=self.settings.pg_user,
                    password=self.settings.pg_password,
                    host=self.settings.pg_host,
                    port=self.settings.pg_port,
                    database=self.settings.pg_database,
                )

                def _callback(_conn, _pid, _channel, raw_payload: str) -> None:
                    try:
                        parsed = json.loads(raw_payload)
                        self.on_message(parsed)
                    except Exception:
                        logger.debug("Invalid notify payload on %s", self.channel)

                await conn.add_listener(self.channel, _callback)
                logger.info("Listening on PostgreSQL channel %s", self.channel)
                while not self._stop.is_set():
                    await asyncio.sleep(30)
                    await conn.fetchval("SELECT 1")
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.warning(
                    "PostgreSQL listener (%s) disconnected (%s); retrying in %ss",
                    self.channel,
                    error,
                    self.settings.db_retry_delay,
                )
                try:
                    await asyncio.wait_for(
                        self._stop.wait(), timeout=self.settings.db_retry_delay
                    )
                except asyncio.TimeoutError:
                    pass
            finally:
                if conn is not None:
                    try:
                        await conn.close()
                    except Exception:
                        pass


async def notify_ingestor_reload(pool, reason: str = "excel_reload") -> None:
    try:
        async with pool.acquire() as conn:
            await conn.execute(
                "SELECT pg_notify($1, $2)",
                CONTROL_CHANNEL,
                json.dumps({"action": "reload_tags", "reason": reason}),
            )
    except Exception:
        logger.debug("Could not send reload_tags notification", exc_info=True)
