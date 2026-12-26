"""Regression tests for the Phase 0 storage/retrieval reliability fixes."""

import asyncio
import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch

from src.availability import AvailabilityTracker
from src.config import Settings
from src.opc_poller import (
    QUALITY_READ_FAILED,
    IngestionManager,
    TieredPoller,
    _data_value_fields,
)
from src.tag_sync import is_integer_data_type, load_and_validate_excel, value_kind_for_data_type
from src.trends import (
    compute_gated_locf_stats,
    m4_points,
    merge_offline_intervals,
    rollup_rows_to_events,
    sweep_rollups,
    window_exclusions,
)
from src.writer import WriterService, _TelemetrySpool

T0 = datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)


class _FailingAcquire:
    async def __aenter__(self):
        raise OSError("database unavailable")

    async def __aexit__(self, *exc):
        return False


class _DownPool:
    def acquire(self):
        return _FailingAcquire()


def _msg(second: int, value=1) -> dict:
    ts = (T0 + timedelta(seconds=second)).isoformat().replace("+00:00", "Z")
    return {"tier": 1, "timestamp": ts, "data": {"A": value}}


# ----------------------------------------------------------------------
# Quality classification and value kinds
# ----------------------------------------------------------------------
class QualityAndKindTests(unittest.TestCase):
    def test_uncertain_quality_is_kept_as_usable(self):
        data_value = SimpleNamespace(
            Value=SimpleNamespace(Value=55.0),
            StatusCode=SimpleNamespace(value=0x40000000, is_good=lambda: False),
            SourceTimestamp=None,
        )
        value, quality, is_good, _ = _data_value_fields(data_value)
        self.assertEqual(value, 55.0)
        self.assertEqual(quality, 0x40000000)
        self.assertTrue(is_good)

    def test_bad_quality_is_not_usable(self):
        data_value = SimpleNamespace(
            Value=SimpleNamespace(Value=55.0),
            StatusCode=SimpleNamespace(value=0x80320000, is_good=lambda: False),
            SourceTimestamp=None,
        )
        self.assertFalse(_data_value_fields(data_value)[2])

    def test_integer_with_engineering_unit_is_numeric(self):
        self.assertEqual(value_kind_for_data_type("Int4", "Hours"), "numeric")
        self.assertEqual(value_kind_for_data_type("Int2", "mm"), "numeric")
        self.assertEqual(value_kind_for_data_type("Int2", ""), "discrete")
        self.assertEqual(value_kind_for_data_type("Int2", None), "discrete")
        self.assertEqual(value_kind_for_data_type("Int4", "Status"), "discrete")
        self.assertEqual(value_kind_for_data_type("Boolean", "Hours"), "boolean")
        self.assertEqual(value_kind_for_data_type("Float4", "bar"), "numeric")
        self.assertTrue(is_integer_data_type("Int4"))
        self.assertFalse(is_integer_data_type("Float4"))


class AbsoluteDeadbandTests(unittest.TestCase):
    def test_absolute_deadband_uses_engineering_units(self):
        now = datetime.now(timezone.utc)
        poller = TieredPoller(
            "High-Freq", 1, 1, 0, Mock(), [("Depth", Mock())],
            tag_deadbands={"Depth": 0.01},
        )
        state = poller.states["Depth"]
        self.assertEqual(state.absolute_deadband, 0.01)
        state.initialized = True
        state.last_value = 3000.0
        state.last_log_time = now
        self.assertFalse(poller._should_log(state, 3000.005, now))
        self.assertTrue(poller._should_log(state, 3000.02, now))

    def test_workbook_loader_reads_absolute_deadband(self):
        import pandas as pd
        rows = [
            {
                "id": 1, "logging_frequency": "high", "node_path": "ns=2;s=A",
                "tag_name": "Depth", "description": "Depth", "equipment": "DRI",
                "type": "ToHMI", "dataType": "Float4", "unit": "m",
                "absolute_deadband": 0.01,
            },
            {
                "id": 2, "logging_frequency": "low", "node_path": "ns=2;s=B",
                "tag_name": "Pressure", "description": "Pressure", "equipment": "DRI",
                "type": "ToHMI", "dataType": "Float4", "unit": "bar",
                "absolute_deadband": None,
            },
        ]
        with tempfile.NamedTemporaryFile(suffix=".xlsx", delete=False) as handle:
            path = handle.name
        try:
            pd.DataFrame(rows).to_excel(path, index=False)
            df, errors = load_and_validate_excel(path)
            self.assertEqual(errors, [])
            by_name = df.set_index("tag_name")["absolute_deadband"].to_dict()
            self.assertEqual(by_name["Depth"], 0.01)
            self.assertIsNone(by_name["Pressure"])
        finally:
            os.unlink(path)


class ExactChangeTests(unittest.TestCase):
    def test_integer_counter_logs_every_change_despite_deadband(self):
        now = datetime.now(timezone.utc)
        poller = TieredPoller(
            "Low-Freq",
            2,
            10,
            0,
            Mock(),
            [("RunHours", Mock()), ("Pressure", Mock())],
            exact_change_tags={"RunHours"},
        )
        hours = poller.states["RunHours"]
        hours.initialized = True
        hours.last_value = 10000
        hours.last_log_time = now
        self.assertTrue(hours.exact_change)
        # 1 h on 10000 h is 0.01 %, far below the 1 % Tier 2 deadband.
        self.assertTrue(poller._should_log(hours, 10001, now))
        self.assertFalse(poller._should_log(hours, 10000, now))

        pressure = poller.states["Pressure"]
        pressure.initialized = True
        pressure.last_value = 10000.0
        pressure.last_log_time = now
        self.assertFalse(poller._should_log(pressure, 10001.0, now))


# ----------------------------------------------------------------------
# Poller: failed reads are recorded as Bad, not silently held
# ----------------------------------------------------------------------
class ChunkFailureTests(unittest.IsolatedAsyncioTestCase):
    async def test_failed_chunk_publishes_bad_quality_once(self):
        class SmallChunkPoller(TieredPoller):
            CHUNK_SIZE = 1

        good_value = SimpleNamespace(
            Value=SimpleNamespace(Value=1.0),
            StatusCode=SimpleNamespace(value=0, is_good=lambda: True),
            SourceTimestamp=None,
        )

        class FakeOpcClient:
            async def read_attributes(self, nodes):
                if nodes[0] == "failing-node":
                    raise OSError("test read failure")
                return [good_value]

        published = []

        async def publish(payload):
            published.append(payload)

        poller = SmallChunkPoller(
            "High-Freq",
            1,
            0.001,
            0,
            FakeOpcClient(),
            [("failing-tag", "failing-node"), ("good-tag", "good-node")],
            publish=publish,
            stop_event=asyncio.Event(),
        )
        with self.assertRaises(RuntimeError):
            await asyncio.wait_for(poller.run(), timeout=2)

        failing = [p for p in published if "failing-tag" in p["data"]]
        self.assertEqual(len(failing), 1, "failure is recorded once per episode")
        self.assertIsNone(failing[0]["data"]["failing-tag"])
        self.assertEqual(failing[0]["quality"]["failing-tag"], QUALITY_READ_FAILED)
        self.assertEqual(poller.states["failing-tag"].last_quality_code, QUALITY_READ_FAILED)
        self.assertEqual(poller.states["good-tag"].last_value, 1.0)

    def test_tier3_unread_tags_are_not_marked(self):
        poller = TieredPoller("Minimum-Freq", 3, 3600, 0, Mock(), [("setting", Mock())])
        out = {}
        poller._mark_unread(["setting"], QUALITY_READ_FAILED, out, {}, {}, {}, {})
        self.assertEqual(out, {})


# ----------------------------------------------------------------------
# Ingestion without a database: local tag cache
# ----------------------------------------------------------------------
class TagCacheTests(unittest.IsolatedAsyncioTestCase):
    async def test_falls_back_to_local_cache_when_database_is_down(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            manager = IngestionManager(Settings(spool_dir=tmpdir), _DownPool(), Mock(), Mock())
            tags = [{"name": "SPP", "nodeId": "ns=2;s=SPP", "tier": 1, "kind": "numeric", "data_type": "Float4"}]
            manager._write_tag_cache(tags)
            with open(os.path.join(tmpdir, "tag_cache.json"), encoding="utf-8") as handle:
                self.assertEqual(json.load(handle)["tags"], tags)
            self.assertEqual(await manager._fetch_active_tags(), tags)

    async def test_raises_when_no_database_cache_or_workbook(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            manager = IngestionManager(Settings(spool_dir=tmpdir), _DownPool(), Mock(), Mock())
            with patch("src.opc_poller._tags_from_workbook", return_value=None):
                with self.assertRaises(OSError):
                    await manager._fetch_active_tags()


# ----------------------------------------------------------------------
# Availability timeline survives a database outage
# ----------------------------------------------------------------------
class AvailabilityBufferTests(unittest.IsolatedAsyncioTestCase):
    async def test_transitions_are_buffered_while_database_is_down(self):
        tracker = AvailabilityTracker(_DownPool())
        await tracker.transition("connected", reason="opc_connected")
        await tracker.transition("opc_disconnected", reason="read_error")
        self.assertEqual(tracker.current_state, "opc_disconnected")
        self.assertEqual(tracker.pending_transitions, 2)
        self.assertFalse(await tracker.flush())
        self.assertEqual(tracker.pending_transitions, 2)


# ----------------------------------------------------------------------
# Writer spool
# ----------------------------------------------------------------------
class SpoolTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.spool = _TelemetrySpool(self._tmp.name, max_bytes=10**9)
        self.spool.init()

    def tearDown(self):
        self.spool.close()
        self._tmp.cleanup()

    def test_trim_records_gap_and_never_deletes_inflight_rows(self):
        self.assertEqual(self.spool.push_many([_msg(i, i) for i in range(4)]), 4)
        ids, batch = self.spool.peek_batch(2)
        self.assertEqual([m["data"]["A"] for m in batch], [0, 1])

        # Budget for roughly three messages: the push must trim, skipping the
        # two in-flight rows and deleting the oldest unsent ones instead.
        self.spool.max_bytes = self.spool.pending_bytes - 1
        self.assertEqual(self.spool.push_many([_msg(10, 10)]), 1)
        self.assertGreater(self.spool.trimmed_messages, 0)
        self.assertEqual(self.spool.gap_count, 1)

        gaps = self.spool.fetch_gaps()
        self.assertEqual(gaps[0][4], "spool_full")
        self.assertGreaterEqual(gaps[0][1], T0 + timedelta(seconds=2))
        self.assertGreater(gaps[0][2], gaps[0][1])

        self.spool.ack_batch(ids)
        remaining = []
        while True:
            more_ids, more = self.spool.peek_batch(100)
            if not more_ids:
                break
            remaining.extend(m["data"]["A"] for m in more)
            self.spool.ack_batch(more_ids)
        self.assertIn(10, remaining)
        self.assertNotIn(0, remaining)
        self.assertNotIn(1, remaining)
        self.assertEqual(self.spool.pending_count, 0)
        self.assertEqual(self.spool.pending_bytes, 0)

    def test_released_batch_is_replayed(self):
        self.spool.push_many([_msg(0), _msg(1)])
        ids, _ = self.spool.peek_batch(100)
        self.spool.release(ids)
        again, batch = self.spool.peek_batch(100)
        self.assertEqual(again, ids)
        self.assertEqual(len(batch), 2)

    def test_counters_survive_reopen(self):
        self.spool.push_many([_msg(0), _msg(1), _msg(2)])
        self.spool.record_gap(T0, T0 + timedelta(seconds=5), 3, "queue_full")
        pending_bytes = self.spool.pending_bytes
        self.spool.close()
        reopened = _TelemetrySpool(self._tmp.name, max_bytes=10**9)
        reopened.init()
        try:
            self.assertEqual(reopened.pending_count, 3)
            self.assertEqual(reopened.pending_bytes, pending_bytes)
            self.assertEqual(reopened.gap_count, 1)
        finally:
            reopened.close()


class WriterDropTests(unittest.IsolatedAsyncioTestCase):
    async def test_drop_without_spool_records_data_loss_gap(self):
        writer = WriterService(Settings(writer_queue_size=1), pool=None)
        writer.enqueue(_msg(0))
        writer.enqueue(_msg(1))
        self.assertEqual(writer.health["dropped_messages"], 1)
        self.assertEqual(writer.health["data_loss_gaps"], 1)
        started_at, ended_at, count, reason = writer._memory_gaps[0]
        self.assertEqual(started_at, T0)
        self.assertEqual(ended_at, T0 + timedelta(seconds=1))
        self.assertEqual(count, 1)
        self.assertEqual(reason, "queue_full_no_spool")


# ----------------------------------------------------------------------
# Trend helpers
# ----------------------------------------------------------------------
class TrendHelperTests(unittest.TestCase):
    def test_merge_offline_intervals_splits_by_priority(self):
        merged = merge_offline_intervals(
            [
                (T0, T0 + timedelta(minutes=10), "opc_disconnected"),
                (T0 + timedelta(minutes=4), T0 + timedelta(minutes=6), "ingestor_offline"),
                (T0 + timedelta(minutes=10), T0 + timedelta(minutes=12), "opc_disconnected"),
            ]
        )
        self.assertEqual(
            merged,
            [
                (T0, T0 + timedelta(minutes=4), "opc_disconnected"),
                (T0 + timedelta(minutes=4), T0 + timedelta(minutes=6), "ingestor_offline"),
                (T0 + timedelta(minutes=6), T0 + timedelta(minutes=12), "opc_disconnected"),
            ],
        )

    def test_window_exclusions_cover_time_outside_sessions(self):
        end = T0 + timedelta(hours=10)
        gaps = window_exclusions(
            [
                (T0 + timedelta(hours=1), T0 + timedelta(hours=3)),
                (T0 + timedelta(hours=2), T0 + timedelta(hours=4)),
                (T0 + timedelta(hours=8), None),
            ],
            T0,
            end,
        )
        self.assertEqual(
            gaps,
            [
                (T0, T0 + timedelta(hours=1), "outside_window"),
                (T0 + timedelta(hours=4), T0 + timedelta(hours=8), "outside_window"),
            ],
        )

    def test_m4_uses_real_min_max_times(self):
        step = timedelta(minutes=10)
        points = m4_points(
            T0,
            step,
            first_val=5.0,
            min_val=1.0,
            max_val=9.0,
            last_val=4.0,
            min_time=T0 + timedelta(minutes=7),
            max_time=T0 + timedelta(minutes=2),
        )
        self.assertEqual([v for _, v in points], [5.0, 9.0, 1.0, 4.0])
        self.assertEqual(points[1][0], T0 + timedelta(minutes=2))
        self.assertEqual(points[2][0], T0 + timedelta(minutes=7))

    def test_m4_without_times_orders_spike_before_recovery(self):
        points = m4_points(
            T0, timedelta(minutes=10), first_val=10.0, min_val=10.0, max_val=90.0, last_val=11.0
        )
        values = [v for _, v in points]
        self.assertEqual(values, [10.0, 90.0, 11.0])
        times = [t for t, _ in points]
        self.assertEqual(times, sorted(times))


class RollupStatsTests(unittest.TestCase):
    def _rows(self):
        def row(bucket, avg, lo, hi, first, last):
            return {
                "tag_name": "SPP",
                "time": bucket,
                "avg_value": avg,
                "min_value": lo,
                "max_value": hi,
                "first_value": first,
                "last_value": last,
                "last_value_json": None,
                "last_quality_code": 0,
                "good_count": 100,
                "bad_count": 0,
            }

        return [
            row(T0, 10.0, 5.0, 50.0, 6.0, 8.0),
            row(T0 + timedelta(hours=1), 20.0, 15.0, 25.0, 15.0, 22.0),
        ]

    def test_rollup_stats_report_true_extremes_and_last(self):
        events = rollup_rows_to_events(self._rows(), ["SPP"], {"SPP": "numeric"}, 3600)
        stats = compute_gated_locf_stats(
            tag_name="SPP",
            value_kind="numeric",
            events=events["SPP"],
            anchor=None,
            offline_intervals=[],
            start_time=T0,
            end_time=T0 + timedelta(hours=2),
        )
        self.assertAlmostEqual(stats["time_weighted_avg"], 15.0)
        self.assertEqual(stats["max"], 50.0)
        self.assertEqual(stats["min"], 5.0)
        self.assertEqual(stats["first"], 6.0)
        self.assertEqual(stats["last"], 22.0)
        self.assertEqual(stats["delta"], 16.0)
        self.assertEqual(stats["sample_count"], 200)

    def test_excluded_time_is_not_counted(self):
        stats = compute_gated_locf_stats(
            tag_name="SPP",
            value_kind="numeric",
            events=[
                {"time": T0, "value": 10.0, "quality_code": 0},
                {"time": T0 + timedelta(minutes=5), "value": 1000.0, "quality_code": 0},
                {"time": T0 + timedelta(minutes=6), "value": 30.0, "quality_code": 0},
            ],
            anchor=None,
            offline_intervals=[],
            start_time=T0,
            end_time=T0 + timedelta(minutes=10),
            excluded_intervals=[
                (T0 + timedelta(minutes=5), T0 + timedelta(minutes=6), "outside_window")
            ],
        )
        self.assertEqual(stats["excluded_seconds"], 60.0)
        self.assertEqual(stats["total_seconds"], 540.0)
        self.assertEqual(stats["good_seconds"], 540.0)
        self.assertEqual(stats["max"], 30.0)
        self.assertAlmostEqual(stats["time_weighted_avg"], (10.0 * 300 + 30.0 * 240) / 540.0)
        self.assertEqual(stats["coverage_pct"], 100.0)

    def test_data_lost_gap_breaks_carry_forward(self):
        stats = compute_gated_locf_stats(
            tag_name="SPP",
            value_kind="numeric",
            events=[{"time": T0, "value": 10.0, "quality_code": 0}],
            anchor=None,
            offline_intervals=[(T0 + timedelta(minutes=2), T0 + timedelta(minutes=3), "data_lost")],
            start_time=T0,
            end_time=T0 + timedelta(minutes=10),
        )
        self.assertEqual(stats["good_seconds"], 120.0)
        self.assertEqual(stats["unreachable_seconds"], 60.0)
        self.assertEqual(stats["unknown_seconds"], 420.0)


if __name__ == "__main__":
    unittest.main()


class RollupSweepBoundTests(unittest.IsolatedAsyncioTestCase):
    async def test_sweep_starts_at_oldest_retained_raw_chunk(self):
        raw_start = T0
        boundary = T0 + timedelta(days=30)
        calls = []

        class Conn:
            async def fetchval(self, sql, *args):
                if "MIN(range_start)" in sql:
                    return raw_start
                if "NOW() - INTERVAL" in sql:
                    return boundary
                return None

            async def execute(self, sql, *args):
                calls.append((sql, args))

        class Acquire:
            async def __aenter__(self):
                return Conn()

            async def __aexit__(self, *exc):
                return False

        class Pool:
            def acquire(self):
                return Acquire()

        await sweep_rollups(Pool())
        refresh = [call for call in calls if call[0].startswith("CALL refresh_continuous_aggregate")]
        self.assertEqual(len(refresh), 3)
        for _sql, args in refresh:
            self.assertIn(args[0], {"telemetry_1m", "telemetry_1h", "telemetry_1d"})
            self.assertEqual(args[1], raw_start)
            self.assertEqual(args[2], boundary)
