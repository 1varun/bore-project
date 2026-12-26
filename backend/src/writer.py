"""In-process persistence for telemetry, Tier 3 setup values, and dead letters.

Design:
- Tier 1/2 messages go through a fast in-memory queue backed by an overflow
  SQLite WAL disk spool so prolonged database outages or clean shutdowns do
  not drop telemetry.
- Batches are deduplicated on (tag_name, time), stored compactly (numeric
  floats skip redundant JSONB), and written without per-row session/well FKs.
- Transient database errors retry with idempotent deduplication; permanent
  errors bisect down to the offending message/row so healthy rows still commit.
- Tier 3 setup updates and unreachable transitions run as set-based batch SQL
  instead of per-tag round-trips.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import sqlite3
import threading
import zlib
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import asyncpg

from .jsonutil import encode_telemetry_columns, jsonable

logger = logging.getLogger("bore.writer")

UNREACHABLE_VALUE = "Unreachable"
_OPC_BAD_SEVERITY_MASK = 0x80000000

# Errors worth retrying: connection/interface problems, lock/serialization
# conflicts, server shutdown/cancel, and resource exhaustion.
_TRANSIENT_DB_ERRORS = (
    asyncio.TimeoutError,
    TimeoutError,
    OSError,
    asyncpg.exceptions.InterfaceError,
    asyncpg.exceptions.InternalClientError,
    asyncpg.exceptions.PostgresConnectionError,
    asyncpg.exceptions.TransactionRollbackError,
    asyncpg.exceptions.OperatorInterventionError,
    asyncpg.exceptions.InsufficientResourcesError,
)

_TAG_CURRENT_SQL = """
INSERT INTO tag_current (
    tag_name, time, value, quality_code, source_timestamp, value_json
)
SELECT DISTINCT ON (incoming.tag_name)
       incoming.tag_name, incoming.time, incoming.value,
       incoming.quality_code, incoming.source_timestamp, incoming.value_json
FROM (
    SELECT unnest($1::text[]) AS tag_name,
           unnest($2::timestamptz[]) AS time,
           unnest($3::double precision[]) AS value,
           unnest($4::bigint[]) AS quality_code,
           unnest($5::timestamptz[]) AS source_timestamp,
           unnest($6::jsonb[]) AS value_json
) AS incoming
ORDER BY incoming.tag_name, incoming.time DESC
ON CONFLICT (tag_name) DO UPDATE SET
    time             = EXCLUDED.time,
    value            = EXCLUDED.value,
    quality_code     = EXCLUDED.quality_code,
    source_timestamp = EXCLUDED.source_timestamp,
    value_json       = EXCLUDED.value_json
WHERE EXCLUDED.time > tag_current.time
"""

_TAG_DATA_SQL = """
INSERT INTO tag_data (
    time, tag_name, value, quality_code, source_timestamp, value_json
)
SELECT incoming.time, incoming.tag_name, incoming.value,
       incoming.quality_code, incoming.source_timestamp, incoming.value_json
FROM (
    SELECT unnest($1::timestamptz[]) AS time,
           unnest($2::text[]) AS tag_name,
           unnest($3::double precision[]) AS value,
           unnest($4::bigint[]) AS quality_code,
           unnest($5::timestamptz[]) AS source_timestamp,
           unnest($6::jsonb[]) AS value_json
) AS incoming
"""

_TAG_DATA_DEDUP_SQL = """
INSERT INTO tag_data (
    time, tag_name, value, quality_code, source_timestamp, value_json
)
SELECT incoming.time, incoming.tag_name, incoming.value,
       incoming.quality_code, incoming.source_timestamp, incoming.value_json
FROM (
    SELECT unnest($1::timestamptz[]) AS time,
           unnest($2::text[]) AS tag_name,
           unnest($3::double precision[]) AS value,
           unnest($4::bigint[]) AS quality_code,
           unnest($5::timestamptz[]) AS source_timestamp,
           unnest($6::jsonb[]) AS value_json
) AS incoming
WHERE NOT EXISTS (
    SELECT 1
    FROM tag_data d
    WHERE d.tag_name = incoming.tag_name
      AND d.time = incoming.time
)
"""


def is_transient_db_error(error: BaseException) -> bool:
    return isinstance(error, _TRANSIENT_DB_ERRORS)


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _parse_timestamp(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def _coerce_int(value: Any) -> Optional[int]:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return None


def _json_text(value: Any) -> str:
    if isinstance(value, str):
        return value
    return json.dumps(value, separators=(",", ":"))


def _decode_json(value: Any) -> Any:
    if isinstance(value, str):
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            return value
    return value


def _jsonb_equal(left: Any, right: Any) -> bool:
    """Compare decoded JSON values using PostgreSQL jsonb equality rules."""
    if type(left) is bool or type(right) is bool:
        return type(left) is type(right) and left == right
    if isinstance(left, (int, float)) and isinstance(right, (int, float)):
        return float(left) == float(right)
    if isinstance(left, list) and isinstance(right, list):
        return len(left) == len(right) and all(
            _jsonb_equal(a, b) for a, b in zip(left, right)
        )
    if isinstance(left, dict) and isinstance(right, dict):
        return left.keys() == right.keys() and all(
            _jsonb_equal(left[k], right[k]) for k in left
        )
    return left == right


def _is_bad_quality(quality_code: Optional[int]) -> bool:
    return quality_code is not None and (quality_code & _OPC_BAD_SEVERITY_MASK) != 0


def _message_span(message: dict) -> Optional[tuple[datetime, datetime]]:
    """Earliest/latest observation time carried by one telemetry message."""
    times: list[datetime] = []
    ts = _parse_timestamp(message.get("timestamp"))
    if ts is not None:
        times.append(ts)
    observed = message.get("observed_timestamps")
    if isinstance(observed, dict):
        for value in observed.values():
            parsed = _parse_timestamp(value)
            if parsed is not None:
                times.append(parsed)
    if not times:
        return None
    return min(times), max(times)


def _messages_span(messages: list[dict]) -> Optional[tuple[datetime, datetime]]:
    spans = [span for span in (_message_span(m) for m in messages) if span is not None]
    if not spans:
        return None
    return min(s[0] for s in spans), max(s[1] for s in spans)


# A lost message means its tags' values are unknown from that instant until each
# tag's next stored sample. A 1 s minimum gap is enough for trend/stat gating to
# stop carrying the previous value forward.
_MIN_GAP = timedelta(seconds=1)


class _TelemetrySpool:
    """Durable SQLite WAL FIFO queue for telemetry messages during DB outages.

    Thread-safe: every method takes an internal lock, because the writer calls
    it from worker threads (asyncio.to_thread). Sizes and counts are tracked in
    memory so a push never scans the table. Payloads are zlib-compressed.
    Messages trimmed to respect the disk budget are recorded in spool_gaps so
    the loss is visible in trends after the gap rows are shipped to the DB.
    """

    def __init__(
        self, spool_dir: str, max_bytes: int, filename: str = "telemetry_spool.db"
    ):
        self.spool_dir = spool_dir
        self.max_bytes = max_bytes
        self.filename = filename
        self.db_path = os.path.join(spool_dir, filename)
        self._conn: Optional[sqlite3.Connection] = None
        self._lock = threading.Lock()
        self._inflight: set[int] = set()
        self.pending_count = 0
        self.pending_bytes = 0
        self.gap_count = 0
        self.trimmed_messages = 0

    def init(self) -> None:
        try:
            Path(self.spool_dir).mkdir(parents=True, exist_ok=True)
            conn = sqlite3.connect(self.db_path, check_same_thread=False)
        except (OSError, sqlite3.Error):
            fallback = "/tmp/bore-spool"
            Path(fallback).mkdir(parents=True, exist_ok=True)
            self.spool_dir = fallback
            self.db_path = os.path.join(fallback, self.filename)
            conn = sqlite3.connect(self.db_path, check_same_thread=False)
            logger.warning("Spool dir fallback active: %s", self.db_path)

        with self._lock:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=NORMAL")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS spooled_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    payload TEXT NOT NULL,
                    row_count INTEGER NOT NULL DEFAULT 0,
                    byte_size INTEGER NOT NULL DEFAULT 0
                )
                """
            )
            columns = {row[1] for row in conn.execute("PRAGMA table_info(spooled_messages)")}
            for column in ("first_ts", "last_ts"):
                if column not in columns:
                    conn.execute(f"ALTER TABLE spooled_messages ADD COLUMN {column} TEXT")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS spool_gaps (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    started_at TEXT NOT NULL,
                    ended_at TEXT NOT NULL,
                    message_count INTEGER NOT NULL DEFAULT 0,
                    reason TEXT NOT NULL
                )
                """
            )
            conn.commit()
            self._conn = conn
            row = conn.execute(
                "SELECT COUNT(*), COALESCE(SUM(byte_size), 0) FROM spooled_messages"
            ).fetchone()
            self.pending_count = int(row[0]) if row else 0
            self.pending_bytes = int(row[1]) if row else 0
            row = conn.execute("SELECT COUNT(*) FROM spool_gaps").fetchone()
            self.gap_count = int(row[0]) if row else 0

    @property
    def available(self) -> bool:
        return self._conn is not None

    def close(self) -> None:
        with self._lock:
            if self._conn is not None:
                self._conn.close()
                self._conn = None

    @staticmethod
    def _encode(msg: dict) -> tuple[bytes, int, int, Optional[str], Optional[str]]:
        text = json.dumps(jsonable(msg), separators=(",", ":"), default=str)
        blob = zlib.compress(text.encode("utf-8"), 6)
        data = msg.get("data")
        rows = len(data) if isinstance(data, dict) else 0
        span = _message_span(msg)
        first_ts = span[0].isoformat() if span else None
        last_ts = span[1].isoformat() if span else None
        return blob, rows, len(blob), first_ts, last_ts

    @staticmethod
    def _decode(payload: Any) -> dict:
        if isinstance(payload, (bytes, bytearray, memoryview)):
            return json.loads(zlib.decompress(bytes(payload)).decode("utf-8"))
        return json.loads(payload)

    def push_many(self, messages: list[dict]) -> int:
        if not messages:
            return 0
        encoded = [self._encode(msg) for msg in messages]
        incoming_bytes = sum(item[2] for item in encoded)
        with self._lock:
            if self._conn is None or incoming_bytes > self.max_bytes:
                return 0
            if self.pending_bytes + incoming_bytes > self.max_bytes:
                self._trim_locked(self.pending_bytes + incoming_bytes - self.max_bytes)
            self._conn.executemany(
                "INSERT INTO spooled_messages (payload, row_count, byte_size, first_ts, last_ts) "
                "VALUES (?, ?, ?, ?, ?)",
                [(sqlite3.Binary(blob), rows, size, first, last) for blob, rows, size, first, last in encoded],
            )
            self._conn.commit()
            self.pending_count += len(encoded)
            self.pending_bytes += incoming_bytes
            return len(encoded)

    def _trim_locked(self, overflow: int) -> None:
        """Delete the oldest messages (never ones being replayed) and record the gap."""
        trimmed_ids: list[int] = []
        freed = 0
        first_seen: Optional[datetime] = None
        last_seen: Optional[datetime] = None
        for row_id, row_bytes, first_ts, last_ts in self._conn.execute(
            "SELECT id, byte_size, first_ts, last_ts FROM spooled_messages ORDER BY id ASC"
        ):
            if row_id in self._inflight:
                continue
            trimmed_ids.append(row_id)
            freed += int(row_bytes)
            for value in (first_ts, last_ts):
                parsed = _parse_timestamp(value)
                if parsed is not None:
                    first_seen = parsed if first_seen is None else min(first_seen, parsed)
                    last_seen = parsed if last_seen is None else max(last_seen, parsed)
            if freed >= overflow:
                break
        if not trimmed_ids:
            return
        self._conn.executemany(
            "DELETE FROM spooled_messages WHERE id = ?", [(i,) for i in trimmed_ids]
        )
        self.pending_count -= len(trimmed_ids)
        self.pending_bytes -= freed
        self.trimmed_messages += len(trimmed_ids)
        if first_seen is not None:
            self._conn.execute(
                "INSERT INTO spool_gaps (started_at, ended_at, message_count, reason) VALUES (?, ?, ?, ?)",
                (
                    first_seen.isoformat(),
                    max(last_seen, first_seen + _MIN_GAP).isoformat(),
                    len(trimmed_ids),
                    "spool_full",
                ),
            )
            self.gap_count += 1
        logger.error(
            "Spool budget exceeded: discarded %s oldest message(s) (%s bytes); "
            "the loss is recorded as a telemetry gap",
            len(trimmed_ids),
            freed,
        )

    def peek_batch(self, max_rows: int) -> tuple[list[int], list[dict]]:
        with self._lock:
            if self._conn is None or self.pending_count <= 0:
                return [], []
            ids: list[int] = []
            messages: list[dict] = []
            total_rows = 0
            cursor = self._conn.execute(
                "SELECT id, payload, row_count FROM spooled_messages ORDER BY id ASC LIMIT 500"
            )
            for row_id, payload, row_count in cursor:
                if ids and total_rows + int(row_count) > max_rows:
                    break
                try:
                    message = self._decode(payload)
                except (ValueError, zlib.error):
                    logger.error("Discarding corrupt spool message %s", row_id)
                    message = None
                ids.append(int(row_id))
                if message is not None:
                    messages.append(message)
                total_rows += int(row_count)
            self._inflight.update(ids)
            return ids, messages

    def release(self, ids: list[int]) -> None:
        """Return peeked messages to the queue without deleting them."""
        with self._lock:
            self._inflight.difference_update(ids)

    def ack_batch(self, ids: list[int]) -> None:
        with self._lock:
            self._inflight.difference_update(ids)
            if self._conn is None or not ids:
                return
            placeholders = ",".join("?" for _ in ids)
            row = self._conn.execute(
                f"SELECT COUNT(*), COALESCE(SUM(byte_size), 0) FROM spooled_messages WHERE id IN ({placeholders})",
                ids,
            ).fetchone()
            self._conn.execute(
                f"DELETE FROM spooled_messages WHERE id IN ({placeholders})",
                ids,
            )
            self._conn.commit()
            self.pending_count -= int(row[0]) if row else 0
            self.pending_bytes -= int(row[1]) if row else 0

    def record_gap(self, started_at: datetime, ended_at: datetime, count: int, reason: str) -> bool:
        with self._lock:
            if self._conn is None:
                return False
            self._conn.execute(
                "INSERT INTO spool_gaps (started_at, ended_at, message_count, reason) VALUES (?, ?, ?, ?)",
                (started_at.isoformat(), ended_at.isoformat(), count, reason),
            )
            self._conn.commit()
            self.gap_count += 1
            return True

    def fetch_gaps(self, limit: int = 500) -> list[tuple[int, datetime, datetime, int, str]]:
        with self._lock:
            if self._conn is None or self.gap_count <= 0:
                return []
            rows = self._conn.execute(
                "SELECT id, started_at, ended_at, message_count, reason FROM spool_gaps ORDER BY id LIMIT ?",
                (limit,),
            ).fetchall()
        gaps = []
        for row_id, started, ended, count, reason in rows:
            start_dt, end_dt = _parse_timestamp(started), _parse_timestamp(ended)
            if start_dt is not None and end_dt is not None:
                gaps.append((int(row_id), start_dt, end_dt, int(count), str(reason)))
        return gaps

    def delete_gaps(self, ids: list[int]) -> None:
        with self._lock:
            if self._conn is None or not ids:
                return
            self._conn.executemany("DELETE FROM spool_gaps WHERE id = ?", [(i,) for i in ids])
            self._conn.commit()
            row = self._conn.execute("SELECT COUNT(*) FROM spool_gaps").fetchone()
            self.gap_count = int(row[0]) if row else 0


class WriterService:
    def __init__(self, settings, pool):
        self.settings = settings
        self.pool = pool
        self.queue: asyncio.Queue = asyncio.Queue(maxsize=settings.writer_queue_size)
        self._consumer_task: Optional[asyncio.Task] = None
        self._spooler_task: Optional[asyncio.Task] = None
        self._stopping = False
        self._spool = _TelemetrySpool(
            settings.spool_dir, max_bytes=max(settings.spool_max_mb, 1) * 1024 * 1024
        )
        # Tier 3 writes use their own durable FIFO so a database outage never
        # blocks the OPC poller or the telemetry writer.
        self._setup_spool = _TelemetrySpool(
            settings.spool_dir,
            max_bytes=max(settings.spool_max_mb, 1) * 1024 * 1024,
            filename="setup_spool.db",
        )
        self._setup_event = asyncio.Event()
        self._setup_consumer_task: Optional[asyncio.Task] = None
        # Messages evicted from the full in-memory queue, waiting to be written
        # to the disk spool by a worker thread (never on the event loop).
        self._overflow: list[dict] = []
        self._overflow_event = asyncio.Event()
        # Data-loss gaps not yet persisted to the spool or shipped to the DB.
        self._memory_gaps: list[tuple[datetime, datetime, int, str]] = []
        self._next_gap_ship_at = 0.0
        self._inflight_batch: Optional[list[dict]] = None
        self.health = {
            "status": "starting",
            "database": "unknown",
            "successful_batches": 0,
            "failed_batches": 0,
            "dropped_messages": 0,
            "spooled_messages": 0,
            "spool_trimmed_messages": 0,
            "data_loss_gaps": 0,
            "dead_lettered_messages": 0,
            "tier3_messages": 0,
            "tier3_spool_depth": 0,
            "tier3_spool_bytes": 0,
            "queue_depth": 0,
            "spool_depth": 0,
            "spool_bytes": 0,
            "last_db_success_at": None,
            "last_error": None,
        }

    # ------------------------------------------------------------------
    # lifecycle / health
    # ------------------------------------------------------------------
    async def start(self) -> None:
        await asyncio.to_thread(self._spool.init)
        await asyncio.to_thread(self._setup_spool.init)
        self.health["database"] = "ok"
        self.health["status"] = "ok"
        self.health["last_error"] = None
        self.health["spool_depth"] = self._spool.pending_count
        self.health["tier3_spool_depth"] = self._setup_spool.pending_count
        self.health["tier3_spool_bytes"] = self._setup_spool.pending_bytes
        self._stopping = False
        self._spooler_task = asyncio.create_task(
            self._spooler_loop(), name="bore-writer-spooler"
        )
        self._consumer_task = asyncio.create_task(
            self._supervise(), name="bore-writer"
        )
        self._consumer_task.add_done_callback(self._consumer_done)
        self._setup_consumer_task = asyncio.create_task(
            self._supervise_setup(), name="bore-writer-setup"
        )
        self._setup_consumer_task.add_done_callback(self._setup_done)
        logger.info(
            "Writer started (queue limit %s messages, batch %s rows, spool pending %s, setup spool pending %s)",
            self.settings.writer_queue_size,
            self.settings.writer_batch_rows,
            self._spool.pending_count,
            self._setup_spool.pending_count,
        )

    async def _supervise(self) -> None:
        """Restart the queue consumer if it ever exits unexpectedly."""
        while not self._stopping:
            try:
                await self._consume_loop()
                return
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.exception("Writer consumer crashed; restarting")
                self._mark_failure(error, database_error=True)
                await asyncio.sleep(self.settings.db_retry_delay)

    def _consumer_done(self, task: asyncio.Task) -> None:
        if task.cancelled():
            return
        error = task.exception()
        if error is not None:
            logger.error("Writer consumer stopped unexpectedly: %s", error, exc_info=error)
            self._mark_failure(error, database_error=False)

    def _setup_done(self, task: asyncio.Task) -> None:
        if task.cancelled():
            return
        error = task.exception()
        if error is not None:
            logger.error("Writer setup consumer stopped unexpectedly: %s", error, exc_info=error)
            self._mark_failure(error, database_error=False)

    async def _supervise_setup(self) -> None:
        """Restart the Tier 3 spool consumer if it ever exits unexpectedly."""
        while not self._stopping:
            try:
                await self._consume_setup_loop()
                return
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.exception("Writer setup consumer crashed; restarting")
                self._mark_failure(error, database_error=True)
                await asyncio.sleep(self.settings.db_retry_delay)

    async def _consume_setup_loop(self) -> None:
        """Drain the durable Tier 3 FIFO independently of telemetry writes."""
        while not self._stopping:
            self._setup_event.clear()
            if self._setup_spool.pending_count <= 0:
                await self._setup_event.wait()
                if self._stopping:
                    return
            ids, batch = await asyncio.to_thread(self._setup_spool.peek_batch, 1)
            if not ids:
                await asyncio.sleep(self.settings.db_retry_delay)
                continue
            completed = False
            try:
                for payload in batch:
                    persisted = await self.write_setup_changes(payload)
                    if not persisted and self._stopping:
                        return
                    # A permanent rejection has already been logged/dead-lettered
                    # by write_setup_changes; do not retry it forever.
                completed = True
            finally:
                if completed:
                    await asyncio.to_thread(self._setup_spool.ack_batch, ids)
                else:
                    await asyncio.to_thread(self._setup_spool.release, ids)
                self.health["tier3_spool_depth"] = self._setup_spool.pending_count
                self.health["tier3_spool_bytes"] = self._setup_spool.pending_bytes

    def snapshot(self) -> dict:
        report = dict(self.health)
        report["queue_depth"] = self.queue.qsize()
        report["overflow_depth"] = len(self._overflow)
        report["spool_depth"] = self._spool.pending_count
        report["spool_bytes"] = self._spool.pending_bytes
        report["spool_trimmed_messages"] = self._spool.trimmed_messages
        report["pending_gap_records"] = self._spool.gap_count + len(self._memory_gaps)
        return report

    def _mark_success(self) -> None:
        self.health["status"] = "ok"
        self.health["database"] = "ok"
        self.health["successful_batches"] += 1
        self.health["last_db_success_at"] = _iso_now()
        self.health["last_error"] = None

    def _mark_failure(self, error: BaseException, *, database_error: bool) -> None:
        self.health["status"] = "degraded"
        if database_error:
            self.health["database"] = "error"
        self.health["failed_batches"] += 1
        self.health["last_error"] = str(error)

    async def stop(self) -> None:
        """Drain the Tier 1/2 queue to DB (or disk spool on timeout), then stop."""
        task = self._consumer_task
        if task is None:
            await self._stop_spooler()
            await self._stop_setup_consumer()
            await asyncio.to_thread(self._spool.close)
            return
        self._stopping = True
        try:
            await asyncio.wait_for(
                self.queue.join(), timeout=self.settings.shutdown_timeout_seconds
            )
        except asyncio.TimeoutError:
            logger.warning(
                "Writer queue did not drain within %ss (%s messages pending); spooling to disk",
                self.settings.shutdown_timeout_seconds,
                self.queue.qsize(),
            )
        finally:
            if not task.done():
                task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            self._consumer_task = None
            await self._stop_spooler()
            leftover = []
            if self._inflight_batch:
                # Cancelled mid-write: replay is deduplicated, so spooling is safe.
                leftover.extend(self._inflight_batch)
                self._inflight_batch = None
            leftover.extend(self._overflow)
            self._overflow = []
            while True:
                try:
                    leftover.append(self.queue.get_nowait())
                    self.queue.task_done()
                except asyncio.QueueEmpty:
                    break
            if leftover:
                spooled = await asyncio.to_thread(self._spool.push_many, leftover)
                self.health["spooled_messages"] += spooled
                if spooled < len(leftover):
                    self._drop(leftover, "shutdown_spool_unavailable")
            # Persist unshipped gap records so they survive the restart.
            for started_at, ended_at, count, reason in self._memory_gaps:
                await asyncio.to_thread(self._spool.record_gap, started_at, ended_at, count, reason)
            self._memory_gaps = []
            self.health["queue_depth"] = self.queue.qsize()
            self.health["spool_depth"] = self._spool.pending_count
            await self._stop_setup_consumer()
            await asyncio.to_thread(self._spool.close)
        logger.info(
            "Writer stopped (queue depth %s, spool depth %s)",
            self.queue.qsize(),
            self._spool.pending_count,
        )

    async def _stop_setup_consumer(self) -> None:
        task = self._setup_consumer_task
        if task is not None:
            if not task.done():
                task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            self._setup_consumer_task = None
        await asyncio.to_thread(self._setup_spool.close)

    async def _stop_spooler(self) -> None:
        if self._spooler_task is not None:
            self._spooler_task.cancel()
            await asyncio.gather(self._spooler_task, return_exceptions=True)
            self._spooler_task = None

    async def enqueue_setup(self, payload: dict) -> bool:
        """Durably queue one Tier 3 setup batch without waiting for PostgreSQL."""
        try:
            spooled = await asyncio.to_thread(self._setup_spool.push_many, [payload])
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Could not spool Tier 3 setup message")
            return False
        if spooled < 1:
            logger.error("Tier 3 setup spool rejected message (spool unavailable/full)")
            return False
        self.health["tier3_spool_depth"] = self._setup_spool.pending_count
        self.health["tier3_spool_bytes"] = self._setup_spool.pending_bytes
        self._setup_event.set()
        return True

    # ------------------------------------------------------------------
    # Tier 1/2 queue + overflow spool
    # ------------------------------------------------------------------
    def enqueue(self, payload: dict) -> None:
        """Queue a Tier 1/2 message without waiting or doing disk I/O.

        When the in-memory queue is full, the oldest message moves to an
        overflow buffer that a background task writes to the disk spool.
        """
        try:
            self.queue.put_nowait(payload)
        except asyncio.QueueFull:
            try:
                evicted = self.queue.get_nowait()
                self.queue.task_done()
            except asyncio.QueueEmpty:
                evicted = None
            if evicted is not None:
                self._overflow_add(evicted)
            try:
                self.queue.put_nowait(payload)
            except asyncio.QueueFull:
                self._drop([payload], "queue_full")
        self.health["queue_depth"] = self.queue.qsize()

    def _overflow_add(self, message: dict) -> None:
        if not self._spool.available:
            self._drop([message], "queue_full_no_spool")
            return
        self._overflow.append(message)
        limit = max(self.settings.writer_queue_size, 1)
        if len(self._overflow) > limit:
            excess = len(self._overflow) - limit
            dropped = self._overflow[:excess]
            del self._overflow[:excess]
            self._drop(dropped, "spool_backlog")
        if len(self._overflow) == 1 or len(self._overflow) % 50 == 0:
            logger.warning(
                "Writer queue full; buffering telemetry to the disk spool (%s waiting)",
                len(self._overflow),
            )
        self._overflow_event.set()

    def _drop(self, messages: list[dict], reason: str) -> None:
        """Count lost messages and remember their time span as a data-loss gap."""
        if not messages:
            return
        self.health["dropped_messages"] += len(messages)
        span = _messages_span(messages)
        if span is not None:
            started_at, ended_at = span
            self._memory_gaps.append(
                (started_at, max(ended_at, started_at + _MIN_GAP), len(messages), reason)
            )
            self.health["data_loss_gaps"] += 1
        logger.error("Dropped %s telemetry message(s) (%s)", len(messages), reason)

    async def _spooler_loop(self) -> None:
        while True:
            await self._overflow_event.wait()
            self._overflow_event.clear()
            await self._drain_overflow()

    async def _drain_overflow(self) -> None:
        if not self._overflow:
            return
        batch = self._overflow
        self._overflow = []
        try:
            spooled = await asyncio.to_thread(self._spool.push_many, batch)
        except Exception:
            logger.exception("Could not write overflow telemetry to the disk spool")
            spooled = 0
        if spooled:
            self.health["spooled_messages"] += spooled
        else:
            self._drop(batch, "spool_write_failed")
        self.health["spool_depth"] = self._spool.pending_count

    @staticmethod
    def _message_row_count(payload: dict) -> int:
        data = payload.get("data")
        return len(data) if isinstance(data, dict) else 0

    # ------------------------------------------------------------------
    # Data-loss gap records
    # ------------------------------------------------------------------
    def _has_gaps(self) -> bool:
        return bool(self._memory_gaps) or self._spool.gap_count > 0

    async def _ship_gaps(self) -> None:
        """Best-effort single attempt to move gap records into telemetry_gaps."""
        loop = asyncio.get_running_loop()
        if loop.time() < self._next_gap_ship_at:
            return
        self._next_gap_ship_at = loop.time() + self.settings.db_retry_delay
        memory = list(self._memory_gaps)
        spooled = await asyncio.to_thread(self._spool.fetch_gaps)
        rows = [(s, e, c, r) for s, e, c, r in memory] + [
            (s, e, c, r) for _id, s, e, c, r in spooled
        ]
        if not rows:
            return
        try:
            async with self.pool.acquire() as conn:
                await conn.executemany(
                    """
                    INSERT INTO telemetry_gaps (started_at, ended_at, message_count, reason)
                    VALUES ($1, $2, $3, $4)
                    """,
                    rows,
                )
        except asyncio.CancelledError:
            raise
        except Exception as error:
            logger.debug("Could not ship telemetry gap records yet: %s", error)
            return
        del self._memory_gaps[: len(memory)]
        await asyncio.to_thread(self._spool.delete_gaps, [row[0] for row in spooled])
        logger.warning("Recorded %s telemetry data-loss gap(s) in the database", len(rows))

    async def _flush_spool_once(self) -> bool:
        if self._spool.pending_count <= 0 or self._stopping:
            return False
        ids, batch = await asyncio.to_thread(
            self._spool.peek_batch, self.settings.writer_batch_rows
        )
        if not ids:
            return False
        completed = False
        try:
            completed = (
                await self._write_telemetry_with_retry(
                    batch, spool_on_stop=False, is_spooled=True
                )
                if batch
                else True
            )
        finally:
            if completed:
                await asyncio.to_thread(self._spool.ack_batch, ids)
            else:
                await asyncio.to_thread(self._spool.release, ids)
            self.health["spool_depth"] = self._spool.pending_count
        return completed

    async def _consume_loop(self) -> None:
        try:
            while True:
                if self._has_gaps() and not self._stopping:
                    await self._ship_gaps()
                if self._spool.pending_count > 0 and not self._stopping:
                    flushed = await self._flush_spool_once()
                    if flushed:
                        continue

                first = await self.queue.get()
                batch = [first]
                rows = self._message_row_count(first)
                while rows < self.settings.writer_batch_rows:
                    try:
                        message = self.queue.get_nowait()
                    except asyncio.QueueEmpty:
                        break
                    batch.append(message)
                    rows += self._message_row_count(message)
                self._inflight_batch = batch
                try:
                    await self._write_telemetry_with_retry(
                        batch, spool_on_stop=True, is_spooled=False
                    )
                    self._inflight_batch = None
                finally:
                    for _ in batch:
                        self.queue.task_done()
                    self.health["queue_depth"] = self.queue.qsize()
        except asyncio.CancelledError:
            raise
        except Exception as error:
            logger.exception("Writer consumer crashed")
            self._mark_failure(error, database_error=True)
            raise

    async def _write_telemetry_with_retry(
        self,
        batch: list[dict],
        *,
        spool_on_stop: bool = True,
        is_spooled: bool = False,
    ) -> bool:
        attempt = 0
        while True:
            try:
                async with self.pool.acquire() as conn:
                    async with conn.transaction():
                        written = await self._write_telemetry(
                            conn, batch, deduplicate=is_spooled or attempt > 0
                        )
                self._mark_success()
                if written:
                    logger.debug(
                        "Wrote %s telemetry rows from %s messages", written, len(batch)
                    )
                return True
            except asyncio.CancelledError:
                raise
            except Exception as error:
                self._mark_failure(error, database_error=True)
                if not is_transient_db_error(error):
                    await self._isolate_permanent_failure(batch, error)
                    return True
                if self._stopping:
                    if spool_on_stop and self._spool.available:
                        spooled = await asyncio.to_thread(self._spool.push_many, batch)
                        self.health["spooled_messages"] += spooled
                        self.health["spool_depth"] = self._spool.pending_count
                        if spooled < len(batch):
                            self._drop(batch, "shutdown_spool_unavailable")
                    return False
                attempt += 1
                logger.error(
                    "Telemetry batch write failed (%s); retrying in %ss (attempt %s)",
                    error,
                    self.settings.db_retry_delay,
                    attempt,
                )
                await asyncio.sleep(self.settings.db_retry_delay)

    async def _isolate_permanent_failure(
        self, batch: list[dict], batch_error: BaseException
    ) -> None:
        """Split a failing batch so one invalid row does not discard valid rows."""
        if len(batch) > 1:
            logger.warning(
                "Permanent telemetry write error (%r) on %s-message batch; isolating messages",
                batch_error,
                len(batch),
            )
            mid = len(batch) // 2
            for half in (batch[:mid], batch[mid:]):
                await self._write_telemetry_with_retry(half, spool_on_stop=True)
            return

        payload = batch[0]
        data = payload.get("data")
        if isinstance(data, dict) and len(data) > 1:
            logger.warning(
                "Permanent telemetry write error (%r) on single message (%s tags); isolating tags",
                batch_error,
                len(data),
            )
            items = list(data.items())
            mid = len(items) // 2
            for slice_items in (items[:mid], items[mid:]):
                sub_payload = dict(payload)
                sub_payload["data"] = dict(slice_items)
                await self._write_telemetry_with_retry([sub_payload], spool_on_stop=True)
            return

        logger.error(
            "Permanent telemetry write error (%r); dead-lettering message",
            batch_error,
        )
        await self._dead_letter(batch, "telemetry", batch_error)

    async def _write_telemetry(
        self, conn, batch: list[dict], *, deduplicate: bool = False
    ) -> int:
        deduped_rows: dict[tuple[str, datetime], tuple] = {}

        for payload in batch:
            data = payload.get("data")
            if not isinstance(data, dict) or not data:
                continue
            if _coerce_int(payload.get("tier")) == 3:
                logger.warning("Tier 3 message unexpectedly reached telemetry queue; skipped")
                continue
            timestamp = _parse_timestamp(payload.get("timestamp"))
            quality_map = payload.get("quality") if isinstance(payload.get("quality"), dict) else {}
            source_map = (
                payload.get("source_timestamps")
                if isinstance(payload.get("source_timestamps"), dict)
                else {}
            )
            observed_map = (
                payload.get("observed_timestamps")
                if isinstance(payload.get("observed_timestamps"), dict)
                else {}
            )

            for raw_tag_name, raw_value in data.items():
                tag_name = str(jsonable(raw_tag_name))
                observed_at = _parse_timestamp(observed_map.get(tag_name)) or timestamp
                if observed_at is None:
                    logger.warning(
                        "Skipping telemetry row for %s: no valid observed timestamp", tag_name
                    )
                    continue
                quality_code = _coerce_int(quality_map.get(tag_name))
                if _is_bad_quality(quality_code):
                    # Bad OPC quality must not pollute numeric values or rollups.
                    numeric_val, value_json = None, None
                else:
                    numeric_val, value_json = encode_telemetry_columns(raw_value)
                deduped_rows[(tag_name, observed_at)] = (
                    tag_name,
                    observed_at,
                    numeric_val,
                    quality_code,
                    _parse_timestamp(source_map.get(tag_name)),
                    value_json,
                )

        rows = list(deduped_rows.values())
        if not rows:
            return 0

        data_sql = _TAG_DATA_DEDUP_SQL if deduplicate else _TAG_DATA_SQL
        chunk_size = max(self.settings.writer_batch_rows, 1)
        total = 0
        for start in range(0, len(rows), chunk_size):
            chunk = rows[start : start + chunk_size]
            tag_names = [row[0] for row in chunk]
            observed_times = [row[1] for row in chunk]
            numeric_values = [row[2] for row in chunk]
            quality_codes = [row[3] for row in chunk]
            source_timestamps = [row[4] for row in chunk]
            typed_values = [row[5] for row in chunk]

            await conn.execute(
                _TAG_CURRENT_SQL,
                tag_names,
                observed_times,
                numeric_values,
                quality_codes,
                source_timestamps,
                typed_values,
            )
            await conn.execute(
                data_sql,
                observed_times,
                tag_names,
                numeric_values,
                quality_codes,
                source_timestamps,
                typed_values,
            )
            total += len(chunk)
        return total

    # ------------------------------------------------------------------
    # Dead letters
    # ------------------------------------------------------------------
    async def _dead_letter(self, messages: list[dict], source: str, error: BaseException) -> None:
        try:
            payload = json.dumps(jsonable(messages), default=str)
            async with self.pool.acquire() as conn:
                await conn.execute(
                    "INSERT INTO dead_letters (source, payload, error) VALUES ($1, $2::jsonb, $3)",
                    source,
                    payload,
                    str(jsonable(str(error)))[:4000],
                )
            self.health["dead_lettered_messages"] += len(messages)
            logger.error(
                "Dead-lettered %s message(s) from %s due to permanent error: %s",
                len(messages),
                source,
                error,
            )
        except asyncio.CancelledError:
            raise
        except Exception as dead_letter_error:
            logger.error(
                "Could not persist dead letter for %s batch (%s message(s)): %s",
                source,
                len(messages),
                dead_letter_error,
            )

    # ------------------------------------------------------------------
    # Tier 3 setup changes (set-based, global)
    # ------------------------------------------------------------------
    async def write_setup_changes(self, payload: dict) -> bool:
        """Persist one global Tier 3 batch, retrying transient DB errors."""
        while True:
            try:
                async with self.pool.acquire() as conn:
                    async with conn.transaction():
                        await self._store_setup_changes(conn, payload)
            except asyncio.CancelledError:
                raise
            except ValueError as error:
                self._mark_failure(error, database_error=False)
                logger.error("Rejected invalid Tier 3 setup message: %s", error)
                return False
            except Exception as error:
                self._mark_failure(error, database_error=True)
                if not is_transient_db_error(error):
                    logger.error(
                        "Permanent Tier 3 setup write error (%r); dead-lettering message", error
                    )
                    await self._dead_letter([payload], "setup", error)
                    return False
                if self._stopping:
                    return False
                logger.error(
                    "Tier 3 setup write failed (%s); retrying in %ss",
                    error,
                    self.settings.db_retry_delay,
                )
                await asyncio.sleep(self.settings.db_retry_delay)
            else:
                self.health["tier3_messages"] += 1
                self._mark_success()
                return True

    async def _store_setup_changes(self, conn, payload: dict) -> None:
        data = payload.get("data")
        if not isinstance(data, dict):
            raise ValueError("Tier 3 message is missing a data object.")
        if not data:
            return

        timestamp = payload.get("timestamp")
        quality_map = payload.get("quality") if isinstance(payload.get("quality"), dict) else {}
        source_map = (
            payload.get("source_timestamps")
            if isinstance(payload.get("source_timestamps"), dict)
            else {}
        )
        observed_map = (
            payload.get("observed_timestamps")
            if isinstance(payload.get("observed_timestamps"), dict)
            else {}
        )

        prepared: list[tuple[str, Any, str, datetime, Optional[int], Optional[datetime]]] = []
        for raw_tag_name, raw_value in data.items():
            tag_name = str(jsonable(raw_tag_name))
            observed_at = _parse_timestamp(observed_map.get(tag_name)) or _parse_timestamp(timestamp)
            if observed_at is None:
                raise ValueError(f"Invalid observed timestamp for Tier 3 tag {tag_name!r}.")
            clean_val = jsonable(raw_value)
            try:
                new_value = json.dumps(clean_val, allow_nan=False, separators=(",", ":"))
            except (TypeError, ValueError) as error:
                raise ValueError(f"Tier 3 value for {tag_name!r} is not JSON serializable.") from error
            prepared.append(
                (
                    tag_name,
                    clean_val,
                    new_value,
                    observed_at,
                    _coerce_int(quality_map.get(tag_name)),
                    _parse_timestamp(source_map.get(tag_name)),
                )
            )

        tag_names = [item[0] for item in prepared]
        existing_rows = await conn.fetch(
            "SELECT tag_name, value FROM setup_current WHERE tag_name = ANY($1::text[]) FOR UPDATE",
            tag_names,
        )
        existing_by_tag = {
            row["tag_name"]: (_json_text(row["value"]), _decode_json(row["value"]))
            for row in existing_rows
        }

        upsert_tags: list[str] = []
        upsert_values: list[str] = []
        upsert_observed: list[datetime] = []
        upsert_quality: list[Optional[int]] = []
        upsert_source: list[Optional[datetime]] = []

        log_tags: list[str] = []
        log_observed: list[datetime] = []
        log_types: list[str] = []
        log_old: list[Optional[str]] = []
        log_new: list[str] = []
        log_quality: list[Optional[int]] = []
        log_source: list[Optional[datetime]] = []

        for tag_name, decoded_new, new_value_json, observed_at, quality_code, source_ts in prepared:
            existing = existing_by_tag.get(tag_name)
            if existing is None:
                upsert_tags.append(tag_name)
                upsert_values.append(new_value_json)
                upsert_observed.append(observed_at)
                upsert_quality.append(quality_code)
                upsert_source.append(source_ts)

                log_tags.append(tag_name)
                log_observed.append(observed_at)
                log_types.append("baseline")
                log_old.append(None)
                log_new.append(new_value_json)
                log_quality.append(quality_code)
                log_source.append(source_ts)
                continue

            old_value_json, decoded_old = existing
            if _jsonb_equal(decoded_old, decoded_new):
                continue

            upsert_tags.append(tag_name)
            upsert_values.append(new_value_json)
            upsert_observed.append(observed_at)
            upsert_quality.append(quality_code)
            upsert_source.append(source_ts)

            log_tags.append(tag_name)
            log_observed.append(observed_at)
            log_types.append("change")
            log_old.append(old_value_json)
            log_new.append(new_value_json)
            log_quality.append(quality_code)
            log_source.append(source_ts)

        if upsert_tags:
            await conn.execute(
                """
                INSERT INTO setup_current (
                    tag_name, value, observed_at, quality_code, source_timestamp
                )
                SELECT unnest($1::text[]),
                       unnest($2::jsonb[]),
                       unnest($3::timestamptz[]),
                       unnest($4::bigint[]),
                       unnest($5::timestamptz[])
                ON CONFLICT (tag_name) DO UPDATE SET
                    value = EXCLUDED.value,
                    observed_at = EXCLUDED.observed_at,
                    quality_code = EXCLUDED.quality_code,
                    source_timestamp = EXCLUDED.source_timestamp
                """,
                upsert_tags,
                upsert_values,
                upsert_observed,
                upsert_quality,
                upsert_source,
            )
            await conn.execute(
                """
                INSERT INTO setup_change_log (
                    session_id, well_id, tag_name, observed_at,
                    event_type, old_value, new_value, quality_code, source_timestamp
                )
                SELECT NULL, NULL,
                       unnest($1::text[]),
                       unnest($2::timestamptz[]),
                       unnest($3::text[]),
                       unnest($4::jsonb[]),
                       unnest($5::jsonb[]),
                       unnest($6::bigint[]),
                       unnest($7::timestamptz[])
                ON CONFLICT (tag_name, observed_at) WHERE session_id IS NULL DO NOTHING
                """,
                log_tags,
                log_observed,
                log_types,
                log_old,
                log_new,
                log_quality,
                log_source,
            )
