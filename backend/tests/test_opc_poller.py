import asyncio
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock

from src.config import Settings
from src.opc_poller import (
    TagState,
    TieredPoller,
    _data_value_fields,
    _new_poll_metrics,
    _report_poll_metrics,
)


class Tier3ChangeDetectionTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime.now(timezone.utc)
        self.poller = TieredPoller(
            "Minimum-Freq", 3, 3600, 0, Mock(), [("setting", Mock())]
        )

    def test_publishes_initial_value(self):
        self.assertTrue(self.poller._should_log(TagState(), 10, self.now))

    def test_does_not_repeat_unchanged_value_after_heartbeat_window(self):
        state = TagState()
        state.initialized = True
        state.last_value = 10
        state.last_log_time = self.now - timedelta(days=3)

        self.assertFalse(self.poller._should_log(state, 10, self.now))

    def test_publishes_any_numeric_change_by_default(self):
        state = TagState()
        state.initialized = True
        state.last_value = 10
        state.last_log_time = self.now

        self.assertTrue(self.poller._should_log(state, 10.001, self.now))

    def test_publishes_changed_text_setting(self):
        state = TagState()
        state.initialized = True
        state.last_value = "AUTO"
        state.last_log_time = self.now

        self.assertTrue(self.poller._should_log(state, "MANUAL", self.now))

    def test_extracts_value_quality_and_normalizes_source_timestamp(self):
        source_timestamp = datetime(2026, 11, 19, 0, 0, 0)
        data_value = SimpleNamespace(
            Value=SimpleNamespace(Value=123.5),
            StatusCode=SimpleNamespace(value=0, is_good=lambda: True),
            SourceTimestamp=source_timestamp,
        )

        self.assertEqual(
            _data_value_fields(data_value),
            (123.5, 0, True, "2026-11-19T00:00:00Z"),
        )

    def test_non_good_quality_is_reported(self):
        data_value = SimpleNamespace(
            Value=SimpleNamespace(Value=123.5),
            StatusCode=SimpleNamespace(
                value=0x80320000,
                is_good=lambda: False,
            ),
            SourceTimestamp=None,
        )

        self.assertEqual(_data_value_fields(data_value), (123.5, 0x80320000, False, None))

    def test_rejects_non_positive_poll_interval(self):
        with self.assertRaisesRegex(ValueError, "TIER1_INTERVAL"):
            Settings(tier1_interval=0).validate()

    def test_rejects_negative_deadband(self):
        with self.assertRaisesRegex(ValueError, "DEADBAND_PCT"):
            Settings(deadband_pct=-1).validate()


class ValueKindChangeFilterTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime.now(timezone.utc)
        self.poller = TieredPoller(
            "High-Freq", 1, 1, 0, Mock(), [("code", Mock())],
            tag_kinds={"code": "discrete"},
        )

    def test_discrete_status_change_publishes_even_below_percentage(self):
        state = TagState("discrete")
        state.initialized = True
        state.last_value = 1000
        state.last_log_time = self.now
        # 1000 -> 1001 is 0.1%, which a numeric percentage filter would drop.
        self.assertTrue(self.poller._should_log(state, 1001, self.now))

    def test_discrete_unchanged_value_not_published(self):
        state = TagState("discrete")
        state.initialized = True
        state.last_value = 2
        state.last_log_time = self.now
        self.assertFalse(self.poller._should_log(state, 2, self.now))

    def test_boolean_toggle_publishes(self):
        state = TagState("boolean")
        state.initialized = True
        state.last_value = True
        state.last_log_time = self.now
        self.assertTrue(self.poller._should_log(state, False, self.now))

    def test_text_change_publishes(self):
        state = TagState("text")
        state.initialized = True
        state.last_value = "RUN"
        state.last_log_time = self.now
        self.assertTrue(self.poller._should_log(state, "STOP", self.now))
        self.assertFalse(self.poller._should_log(state, "RUN", self.now))


class Tier1ChangeFilterTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime.now(timezone.utc)
        self.poller = TieredPoller("High-Freq", 1, 1, 0, Mock(), [("tag", Mock())])

    def test_publishes_initial_value(self):
        self.assertTrue(self.poller._should_log(TagState(), 10, self.now))

    def test_does_not_publish_unchanged_value(self):
        state = TagState()
        state.initialized = True
        state.last_value = 10
        state.last_log_time = self.now
        self.assertFalse(self.poller._should_log(state, 10, self.now))

    def test_does_not_publish_change_below_tier1_deadband(self):
        state = TagState()
        state.initialized = True
        state.last_value = 100
        state.last_log_time = self.now
        self.assertFalse(self.poller._should_log(state, 100.4, self.now))

    def test_does_not_publish_change_at_tier1_deadband(self):
        state = TagState()
        state.initialized = True
        state.last_value = 100
        state.last_log_time = self.now
        self.assertFalse(self.poller._should_log(state, 100.5, self.now))

    def test_publishes_change_above_tier1_deadband(self):
        state = TagState()
        state.initialized = True
        state.last_value = 100
        state.last_log_time = self.now
        self.assertTrue(self.poller._should_log(state, 100.6, self.now))

    def test_tier2_keeps_one_percent_deadband(self):
        poller = TieredPoller("Low-Freq", 2, 10, 60, Mock(), [("tag", Mock())])
        state = TagState()
        state.initialized = True
        state.last_value = 100
        state.last_log_time = self.now
        self.assertFalse(poller._should_log(state, 100.5, self.now))
        self.assertTrue(poller._should_log(state, 101.1, self.now))

    def test_publishes_changed_text_value(self):
        state = TagState()
        state.initialized = True
        state.last_value = "OFF"
        state.last_log_time = self.now
        self.assertTrue(self.poller._should_log(state, "ON", self.now))

    def test_near_zero_noise_respects_zero_threshold_and_none_does_not_spam(self):
        state = TagState()
        state.initialized = True
        state.last_value = 0.00005
        state.last_log_time = self.now
        self.assertFalse(self.poller._should_log(state, 0.00006, self.now))

        none_state = TagState()
        self.assertTrue(self.poller._should_log(none_state, None, self.now))
        none_state.initialized = True
        none_state.last_value = None
        none_state.last_log_time = self.now
        self.assertFalse(self.poller._should_log(none_state, None, self.now))


class PollerTelemetryTests(unittest.IsolatedAsyncioTestCase):
    async def test_published_sample_contains_quality_and_source_time(self):
        source_timestamp = datetime(2026, 11, 19, 0, 0, 0)
        data_value = SimpleNamespace(
            Value=SimpleNamespace(Value=42),
            StatusCode=SimpleNamespace(value=0, is_good=lambda: True),
            SourceTimestamp=source_timestamp,
        )

        class FakeOpcClient:
            async def read_attributes(self, nodes):
                return [data_value]

        published = []
        event = asyncio.Event()

        async def publish(payload):
            published.append(payload)
            event.set()

        poller = TieredPoller(
            "High-Freq",
            1,
            60,
            0,
            FakeOpcClient(),
            [("tag", object())],
            publish=publish,
            session_id=23,
            well_id=11,
            stop_event=asyncio.Event(),
        )
        task = asyncio.create_task(poller.run())
        try:
            await asyncio.wait_for(event.wait(), timeout=1)
        finally:
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task

        message = published[0]
        self.assertEqual(message["data"], {"tag": 42})
        self.assertEqual(message["quality"], {"tag": 0})
        self.assertEqual(
            message["source_timestamps"],
            {"tag": "2026-11-19T00:00:00Z"},
        )
        self.assertIn("tag", message["observed_timestamps"])
        self.assertEqual(message["session_id"], 23)
        self.assertEqual(message["well_id"], 11)

    async def test_tier2_retries_values_after_immediate_publish_failure(self):
        data_value = SimpleNamespace(
            Value=SimpleNamespace(Value=7),
            StatusCode=SimpleNamespace(value=0, is_good=lambda: True),
            SourceTimestamp=None,
        )

        class FakeOpcClient:
            async def read_attributes(self, nodes):
                return [data_value]

        attempts = 0
        published = asyncio.Event()

        async def publish(payload):
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                raise RuntimeError("simulated publish failure")
            published.set()

        poller = TieredPoller(
            "Low-Freq",
            2,
            0.001,
            60,
            FakeOpcClient(),
            [("tag", object())],
            publish=publish,
            stop_event=asyncio.Event(),
        )
        task = asyncio.create_task(poller.run())
        try:
            await asyncio.wait_for(published.wait(), timeout=1)
        finally:
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task

        self.assertGreaterEqual(attempts, 2)
        self.assertEqual(poller.states["tag"].last_value, 7)

    async def test_persistent_chunk_failure_triggers_reconnect_threshold(self):
        class SmallChunkPoller(TieredPoller):
            CHUNK_SIZE = 1

        data_value = SimpleNamespace(
            Value=SimpleNamespace(Value=1),
            StatusCode=SimpleNamespace(value=0, is_good=lambda: True),
            SourceTimestamp=None,
        )

        class FakeOpcClient:
            async def read_attributes(self, nodes):
                if nodes[0] == "failing-node":
                    raise OSError("test read failure")
                return [data_value]

        async def publish(payload):
            return None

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
        with self.assertRaisesRegex(RuntimeError, "chunk 0"):
            await asyncio.wait_for(poller.run(), timeout=1)

    async def test_tier3_bad_quality_does_not_overwrite_setup_value(self):
        data_value = SimpleNamespace(
            Value=SimpleNamespace(Value=12.5),
            StatusCode=SimpleNamespace(value=0x80320000, is_good=lambda: False),
            SourceTimestamp=None,
        )

        class FakeOpcClient:
            async def read_attributes(self, nodes):
                return [data_value]

        published = []

        async def publish(payload):
            published.append(payload)

        poller = TieredPoller(
            "Minimum-Freq",
            3,
            3600,
            0,
            FakeOpcClient(),
            [("setting", object())],
            publish=publish,
            stop_event=asyncio.Event(),
        )
        state = poller.states["setting"]
        state.initialized = True
        state.last_value = 12.5
        state.last_log_time = datetime.now(timezone.utc)
        state.last_quality_code = 0
        task = asyncio.create_task(poller.run())
        try:
            await asyncio.sleep(0.05)
        finally:
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task

        self.assertEqual(published, [])
        self.assertEqual(poller.states["setting"].last_value, 12.5)
        self.assertEqual(poller.states["setting"].last_quality_code, 0x80320000)

    async def test_metrics_report_independently_of_poll_cycles(self):
        metrics = _new_poll_metrics()
        reports = []

        def on_report(report):
            reports.append(report)

        task = asyncio.create_task(
            _report_poll_metrics("slow-tier", 2, 3600, metrics, on_report, 0.01)
        )
        try:
            await asyncio.sleep(0.025)
        finally:
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
        self.assertTrue(reports)
        self.assertEqual(reports[0]["name"], "slow-tier")
        self.assertEqual(reports[0]["tier"], 2)
        self.assertEqual(reports[0]["interval_seconds"], 3600)

    def test_seeded_initial_state_prevents_reconnect_duplicate_publish(self):
        now = datetime.now(timezone.utc)
        poller = TieredPoller(
            "High-Freq",
            1,
            1,
            0,
            Mock(),
            [("Depth", object())],
            initial_states={"Depth": (1500.0, now, 0)},
        )
        state = poller.states["Depth"]
        self.assertTrue(state.initialized)
        self.assertFalse(poller._should_log(state, 1500.0, now))
        self.assertTrue(poller._should_log(state, 1520.0, now))


if __name__ == "__main__":
    unittest.main()
