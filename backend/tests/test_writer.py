import asyncio
import math
import tempfile
import unittest

import asyncpg
from datetime import datetime, timezone

from src.config import Settings
from src.jsonutil import encode_telemetry_columns, jsonable, numeric_projection
from src.opc_poller import IngestionManager
from src.live import LiveClient, LiveHub
from src.writer import WriterService, _TelemetrySpool, _jsonb_equal, _parse_timestamp, is_transient_db_error


class JsonUtilTests(unittest.TestCase):
    def test_non_finite_floats_become_null(self):
        payload = jsonable({"ok": 1.5, "nan": math.nan, "inf": math.inf})
        self.assertEqual(payload, {"ok": 1.5, "nan": None, "inf": None})

    def test_bytes_and_datetimes_are_json_friendly(self):
        when = datetime(2026, 12, 15, 0, 0, tzinfo=timezone.utc)
        self.assertEqual(jsonable(b"\x01\xff"), "01ff")
        self.assertEqual(jsonable(when), "2026-12-15T00:00:00+00:00")

    def test_numeric_projection(self):
        self.assertEqual(numeric_projection(True), 1.0)
        self.assertEqual(numeric_projection(" 42.5 "), 42.5)
        self.assertIsNone(numeric_projection("not-a-number"))
        self.assertIsNone(numeric_projection(math.nan))

    def test_nul_bytes_are_stripped_from_strings_and_keys(self):
        cleaned = jsonable({"tag\x00": "VAL\x00\x00", "nested": ["OK\x00"]})
        self.assertEqual(cleaned, {"tag": "VAL", "nested": ["OK"]})

    def test_encode_telemetry_columns_omits_redundant_json_for_floats(self):
        self.assertEqual(encode_telemetry_columns(12.5), (12.5, None))
        self.assertEqual(encode_telemetry_columns(True), (1.0, "true"))
        self.assertEqual(encode_telemetry_columns("RUN\x00"), (None, '"RUN"'))
        self.assertTrue(_jsonb_equal(1, 1.0))
        self.assertFalse(_jsonb_equal(True, 1))


class TimestampTests(unittest.TestCase):
    def test_parses_iso_with_and_without_timezone(self):
        self.assertEqual(
            _parse_timestamp("2026-12-15T00:00:00Z"),
            datetime(2026, 12, 15, 0, 0, tzinfo=timezone.utc),
        )
        self.assertEqual(
            _parse_timestamp("2026-12-15T00:00:00"),
            datetime(2026, 12, 15, 0, 0, tzinfo=timezone.utc),
        )
        self.assertIsNone(_parse_timestamp("not-a-time"))
        self.assertIsNone(_parse_timestamp(None))


class WriterQueueTests(unittest.IsolatedAsyncioTestCase):
    async def test_queue_is_bounded_and_drops_oldest(self):
        writer = WriterService(Settings(writer_queue_size=2), pool=None)
        writer.enqueue({"id": 1})
        writer.enqueue({"id": 2})
        writer.enqueue({"id": 3})
        self.assertEqual(writer.queue.qsize(), 2)
        remaining = [writer.queue.get_nowait()["id"] for _ in range(2)]
        self.assertEqual(remaining, [2, 3])
        self.assertEqual(writer.health["dropped_messages"], 1)

    async def test_telemetry_rows_are_flattened_with_types(self):
        class FakeConnection:
            def __init__(self):
                self.calls = []

            async def execute(self, sql, *args):
                self.calls.append((sql, args))
                return "INSERT 0 1"

        writer = WriterService(Settings(), pool=None)
        conn = FakeConnection()
        payload = {
            "timestamp": "2026-12-15T00:00:00Z",
            "tier": 1,
            "data": {"Depth": 12.5, "PumpOn": True, "Label": "RUN"},
            "quality": {"Depth": 0, "PumpOn": 0, "Label": 0},
            "source_timestamps": {"Depth": "2026-12-14T23:59:59Z"},
            "observed_timestamps": {
                "Depth": "2026-12-15T00:00:00.100Z",
                "PumpOn": "2026-12-15T00:00:00.100Z",
                "Label": "2026-12-15T00:00:00.100Z",
            },
            "session_id": 5,
            "well_id": 7,
        }
        written = await writer._write_telemetry(conn, [payload])
        self.assertEqual(written, 3)
        self.assertEqual(len(conn.calls), 2)
        current_args = conn.calls[0][1]
        tag_names, times, numeric, quality, source_ts, value_json = current_args
        self.assertEqual(tag_names, ["Depth", "PumpOn", "Label"])
        self.assertEqual(numeric, [12.5, 1.0, None])
        self.assertEqual(quality, [0, 0, 0])
        self.assertEqual(value_json, [None, "true", '"RUN"'])
        self.assertEqual(source_ts[0], datetime(2026, 12, 14, 23, 59, 59, tzinfo=timezone.utc))
        self.assertIsNone(source_ts[1])

    async def test_bad_quality_clears_numeric_value_and_dedups_batch(self):
        class FakeConnection:
            def __init__(self):
                self.calls = []

            async def execute(self, sql, *args):
                self.calls.append((sql, args))
                return "INSERT 0 1"

        writer = WriterService(Settings(), pool=None)
        conn = FakeConnection()
        payload1 = {
            "timestamp": "2026-12-15T00:00:00Z",
            "tier": 1,
            "data": {"Pressure": -9999.0, "GoodTag": 10.0},
            "quality": {"Pressure": 0x80320000, "GoodTag": 0},
        }
        payload2 = {
            "timestamp": "2026-12-15T00:00:00Z",
            "tier": 1,
            "data": {"GoodTag": 12.5},
            "quality": {"GoodTag": 0},
        }
        written = await writer._write_telemetry(conn, [payload1, payload2])
        self.assertEqual(written, 2)
        tag_names, _times, numeric, quality, _source_ts, value_json = conn.calls[0][1]
        self.assertEqual(tag_names, ["Pressure", "GoodTag"])
        self.assertEqual(numeric, [None, 12.5])
        self.assertEqual(quality, [0x80320000, 0])
        self.assertEqual(value_json, [None, None])

    async def test_spool_stores_overflow_and_flushes_on_recovery(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            writer = WriterService(
                Settings(writer_queue_size=1, spool_dir=tmpdir), pool=None
            )
            await asyncio.to_thread(writer._spool.init)
            try:
                writer.enqueue({"tier": 1, "timestamp": "2026-12-15T00:00:00Z", "data": {"A": 1}})
                writer.enqueue({"tier": 1, "timestamp": "2026-12-15T00:00:01Z", "data": {"A": 2}})
                self.assertEqual(writer.queue.qsize(), 1)
                # Spooling happens off the event loop in the background spooler.
                self.assertEqual(writer.health["spooled_messages"], 0)
                await writer._drain_overflow()
                self.assertEqual(writer.health["spooled_messages"], 1)
                self.assertEqual(writer.health["dropped_messages"], 0)
                ids, batch = writer._spool.peek_batch(100)
                self.assertEqual(len(ids), 1)
                self.assertEqual(batch[0]["data"], {"A": 1})
                writer._spool.ack_batch(ids)
                self.assertEqual(writer._spool.pending_count, 0)
            finally:
                writer._spool.close()

    async def test_tier3_setup_payload_is_durable_and_uses_separate_spool(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            writer = WriterService(Settings(spool_dir=tmpdir), pool=None)
            await asyncio.to_thread(writer._setup_spool.init)
            payload = {
                "tier": 3,
                "timestamp": "2026-12-18T00:00:00Z",
                "data": {"setting": 12.5},
                "quality": {"setting": 0},
            }
            try:
                self.assertTrue(await writer.enqueue_setup(payload))
                self.assertEqual(writer._setup_spool.pending_count, 1)
                self.assertEqual(writer._spool.pending_count, 0)
                self.assertEqual(writer.snapshot()["tier3_spool_depth"], 1)
                writer._setup_spool.close()
                reopened = _TelemetrySpool(
                    tmpdir, max_bytes=1024 * 1024, filename="setup_spool.db"
                )
                reopened.init()
                try:
                    ids, batch = reopened.peek_batch(1)
                    self.assertEqual(batch, [payload])
                    reopened.ack_batch(ids)
                    self.assertEqual(reopened.pending_count, 0)
                finally:
                    reopened.close()
            finally:
                writer._setup_spool.close()

    async def test_tier3_setup_consumer_drains_durable_spool(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            writer = WriterService(Settings(spool_dir=tmpdir), pool=None)
            await asyncio.to_thread(writer._setup_spool.init)
            written = []

            async def fake_write(payload):
                written.append(payload)
                return True

            writer.write_setup_changes = fake_write
            payload = {
                "tier": 3,
                "timestamp": "2026-12-18T00:00:00Z",
                "data": {"setting": 12.5},
                "quality": {"setting": 0},
            }
            task = asyncio.create_task(writer._consume_setup_loop())
            try:
                self.assertTrue(await writer.enqueue_setup(payload))
                for _ in range(100):
                    if writer._setup_spool.pending_count == 0 and written:
                        break
                    await asyncio.sleep(0.01)
                self.assertEqual(written, [payload])
                self.assertEqual(writer._setup_spool.pending_count, 0)
            finally:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
                writer._setup_spool.close()

    async def test_permanent_error_isolates_only_bad_row(self):
        class FakeTx:
            async def __aenter__(self):
                return self

            async def __aexit__(self, exc_type, exc, tb):
                return False

        class FakeConnection:
            def __init__(self):
                self.committed_tags = []
                self.dead_letters = []

            def transaction(self):
                return FakeTx()

            async def execute(self, sql, *args):
                if "INSERT INTO dead_letters" in sql:
                    self.dead_letters.append(args)
                    return "INSERT 0 1"
                if "INSERT INTO tag_data" in sql:
                    tags = args[1]
                    if "BadTag" in tags:
                        raise asyncpg.exceptions.DataError("bad row")
                    self.committed_tags.extend(tags)
                return "INSERT 0 1"

        class FakePoolAcquire:
            def __init__(self, conn):
                self.conn = conn

            async def __aenter__(self):
                return self.conn

            async def __aexit__(self, exc_type, exc, tb):
                return False

        class FakePool:
            def __init__(self, conn):
                self.conn = conn

            def acquire(self):
                return FakePoolAcquire(self.conn)

        conn = FakeConnection()
        writer = WriterService(Settings(), pool=FakePool(conn))
        bad_msg = {
            "tier": 1,
            "timestamp": "2026-12-15T00:00:00Z",
            "data": {"BadTag": 1, "GoodTag1": 2},
            "quality": {"BadTag": 0, "GoodTag1": 0},
        }
        good_msg = {
            "tier": 1,
            "timestamp": "2026-12-15T00:00:01Z",
            "data": {"GoodTag2": 3},
            "quality": {"GoodTag2": 0},
        }
        await writer._write_telemetry_with_retry([bad_msg, good_msg])
        self.assertEqual(sorted(conn.committed_tags), ["GoodTag1", "GoodTag2"])
        self.assertEqual(len(conn.dead_letters), 1)
        self.assertEqual(writer.health["dead_lettered_messages"], 1)

    async def test_rows_without_valid_timestamp_are_skipped(self):
        class FakeConnection:
            def __init__(self):
                self.calls = []

            async def execute(self, sql, *args):
                self.calls.append((sql, args))

        writer = WriterService(Settings(), pool=None)
        conn = FakeConnection()
        written = await writer._write_telemetry(
            conn, [{"tier": 2, "data": {"A": 1}}]
        )
        self.assertEqual(written, 0)
        self.assertEqual(conn.calls, [])


class ErrorClassificationTests(unittest.TestCase):
    def test_permanent_data_error_is_not_transient(self):
        self.assertFalse(is_transient_db_error(asyncpg.exceptions.DataError("bad value")))
        self.assertFalse(is_transient_db_error(asyncpg.exceptions.UniqueViolationError("dup")))

    def test_connection_error_is_transient(self):
        self.assertTrue(is_transient_db_error(asyncpg.exceptions.ConnectionFailureError("down")))
        self.assertTrue(is_transient_db_error(TimeoutError()))


class LiveHubTests(unittest.IsolatedAsyncioTestCase):
    async def test_public_clients_receive_all_tiers_and_full_queues_drop_oldest(self):
        class FakeWebSocket:
            async def send_json(self, payload):
                return None

            async def close(self, code=1000):
                return None

        hub = LiveHub(pool=None, queue_size=1)
        authenticated = LiveClient(FakeWebSocket(), public=False, queue_size=1)
        public = LiveClient(FakeWebSocket(), public=True, queue_size=1)
        hub.clients.update({authenticated, public})

        hub.broadcast({"tier": 1, "data": {"a": 1}})
        hub.broadcast({"tier": 3, "data": {"a": 2}})

        self.assertEqual(public.queue.get_nowait()["tier"], 3)
        self.assertEqual(authenticated.queue.get_nowait()["tier"], 3)
        self.assertEqual(hub.dropped_messages, 2)


class IngestionPublishTests(unittest.IsolatedAsyncioTestCase):
    class FakeWriter:
        def __init__(self):
            self.enqueued = []
            self.setup = []

        def enqueue(self, payload):
            self.enqueued.append(payload)

        async def enqueue_setup(self, payload):
            self.setup.append(payload)
            return True

    class FakeHub:
        def __init__(self):
            self.broadcasts = []

        def broadcast(self, payload):
            self.broadcasts.append(payload)

    async def test_tier3_without_session_is_persisted_globally(self):
        writer = self.FakeWriter()
        hub = self.FakeHub()
        manager = IngestionManager(Settings(), None, writer, hub)
        payload = {"tier": 3, "data": {"setting": 1}, "session_id": None, "well_id": None}

        await manager.publish_sample(payload)

        self.assertEqual(writer.setup, [payload])
        self.assertEqual(hub.broadcasts, [payload])

    async def test_tier3_with_session_is_persisted(self):
        writer = self.FakeWriter()
        hub = self.FakeHub()
        manager = IngestionManager(Settings(), None, writer, hub)
        manager.session_id = 5
        manager.well_id = 7
        payload = {"tier": 3, "data": {"setting": 1}, "session_id": 5, "well_id": 7}

        await manager.publish_sample(payload)

        self.assertEqual(writer.setup, [payload])
        self.assertEqual(hub.broadcasts, [payload])

    async def test_tier3_failure_raises_and_skips_broadcast(self):
        class FailingWriter(self.FakeWriter):
            async def enqueue_setup(self, payload):
                return False

        writer = FailingWriter()
        hub = self.FakeHub()
        manager = IngestionManager(Settings(), None, writer, hub)
        payload = {"tier": 3, "data": {"setting": 1}}

        with self.assertRaisesRegex(RuntimeError, "Tier 3 setup persistence failed"):
            await manager.publish_sample(payload)
        self.assertEqual(hub.broadcasts, [])

    async def test_tier1_without_session_still_records(self):
        writer = self.FakeWriter()
        hub = self.FakeHub()
        manager = IngestionManager(Settings(), None, writer, hub)
        payload = {"tier": 1, "data": {"depth": 10.0}, "session_id": None, "well_id": None}

        await manager.publish_sample(payload)

        self.assertEqual(writer.enqueued, [payload])
        self.assertEqual(hub.broadcasts, [payload])


if __name__ == "__main__":
    unittest.main()
