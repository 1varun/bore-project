import unittest
from datetime import datetime, timedelta, timezone

from src.trends import (
    MUD_FLOW_IN_TOTAL_TAG,
    _sum_mud_flow_points,
    apply_gated_locf_to_buckets,
    choose_resolution,
    compute_gated_locf_stats,
    resolve_bucket_state_value,
)


class AdaptiveTrendsTests(unittest.TestCase):
    def test_choose_resolution_scales_with_time_range(self):
        t0 = datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)
        self.assertEqual(choose_resolution(t0, t0 + timedelta(minutes=15), 1200), ("raw", 0))
        self.assertEqual(choose_resolution(t0, t0 + timedelta(minutes=60), 1200), ("raw", 12))
        self.assertEqual(choose_resolution(t0, t0 + timedelta(hours=4), 1200), ("1m", 60))
        self.assertEqual(choose_resolution(t0, t0 + timedelta(days=10), 1200), ("1h", 3600))
        self.assertEqual(choose_resolution(t0, t0 + timedelta(days=30), 1200), ("1h", 10800))
        self.assertEqual(choose_resolution(t0, t0 + timedelta(days=30), 1200, mode="avg"), ("1h", 3600))
        self.assertEqual(choose_resolution(t0, t0 + timedelta(days=365), 1200), ("1d", 172800))

    def test_expand_m4_preserves_spikes_and_state_transitions(self):
        t0 = datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)
        spp_points = apply_gated_locf_to_buckets(
            tag_name="SPP",
            value_kind="numeric",
            bucket_rows_by_ts={
                t0: {
                    "first_value": 100.0,
                    "min_value": 90.0,
                    "max_value": 350.0,
                    "last_value": 120.0,
                    "avg_value": 115.0,
                    "good_count": 60,
                    "bad_count": 0,
                    "sample_count": 60,
                }
            },
            start_time=t0,
            end_time=t0 + timedelta(minutes=1),
            bucket_seconds=60,
            anchor=None,
            offline_intervals=[],
            mode="m4",
            fill_gaps=False,
        )
        pump_points = apply_gated_locf_to_buckets(
            tag_name="PumpOn",
            value_kind="boolean",
            bucket_rows_by_ts={
                t0: {"value": True, "good_count": 10, "bad_count": 0, "sample_count": 10},
                t0 + timedelta(minutes=1): {"value": True, "good_count": 10, "bad_count": 0, "sample_count": 10},
                t0 + timedelta(minutes=2): {"value": False, "good_count": 10, "bad_count": 0, "sample_count": 10},
            },
            start_time=t0,
            end_time=t0 + timedelta(minutes=3),
            bucket_seconds=60,
            anchor=None,
            offline_intervals=[],
            mode="m4",
            fill_gaps=False,
        )
        self.assertEqual([p["value"] for p in spp_points], [100.0, 90.0, 350.0, 120.0])
        self.assertEqual([p["value"] for p in pump_points], [True, False])


class GatedLocfTrendsAndStatsTests(unittest.TestCase):
    def test_locf_holds_anchor_and_breaks_on_outage_and_bad_quality(self):
        t0 = datetime(2026, 12, 18, 0, 0, tzinfo=timezone.utc)
        t_end = t0 + timedelta(minutes=5)
        anchor = {"time": t0 - timedelta(minutes=10), "value": 3, "quality_code": 0}
        offline = [(t0 + timedelta(minutes=2), t0 + timedelta(minutes=3), "opc_disconnected")]
        buckets = {
            t0 + timedelta(minutes=3): {
                "good_count": 0,
                "bad_count": 1,
                "last_quality_code": 0x80320000,
                "value": None,
            },
            t0 + timedelta(minutes=4): {
                "good_count": 1,
                "bad_count": 0,
                "last_quality_code": 0,
                "value": 4,
                "sample_count": 1,
            },
        }
        points = apply_gated_locf_to_buckets(
            tag_name="PumpState",
            value_kind="discrete",
            bucket_rows_by_ts=buckets,
            start_time=t0,
            end_time=t_end,
            bucket_seconds=60,
            anchor=anchor,
            offline_intervals=offline,
            mode="auto",
            fill_gaps=True,
        )
        statuses = [
            (int((p["time"] - t0).total_seconds() // 60), p["value"], p["status"])
            for p in points
        ]
        self.assertIn((0, 3, "held"), statuses)
        self.assertIn((2, None, "unreachable"), statuses)
        self.assertIn((3, None, "bad_quality"), statuses)
        self.assertIn((4, 4, "good"), statuses)

    def test_numeric_time_weighted_avg_and_boolean_state_durations(self):
        t0 = datetime(2026, 12, 18, 0, 0, tzinfo=timezone.utc)
        t_end = t0 + timedelta(minutes=10)
        num_stats = compute_gated_locf_stats(
            tag_name="Hookload",
            value_kind="numeric",
            events=[{"time": t0 + timedelta(minutes=8), "value": 200.0, "quality_code": 0}],
            anchor={"time": t0 - timedelta(minutes=2), "value": 100.0, "quality_code": 0},
            offline_intervals=[(t0 + timedelta(minutes=9), t_end, "opc_disconnected")],
            start_time=t0,
            end_time=t_end,
        )
        self.assertAlmostEqual(num_stats["time_weighted_avg"], 1000.0 / 9.0, places=4)
        self.assertEqual(num_stats["good_seconds"], 540.0)
        self.assertEqual(num_stats["unreachable_seconds"], 60.0)
        self.assertEqual(num_stats["coverage_pct"], 90.0)

        bool_stats = compute_gated_locf_stats(
            tag_name="MP1_Running",
            value_kind="boolean",
            events=[
                {"time": t0 + timedelta(minutes=4), "value": False, "quality_code": 0},
                {"time": t0 + timedelta(minutes=7), "value": None, "quality_code": 0x80000000},
                {"time": t0 + timedelta(minutes=9), "value": True, "quality_code": 0},
            ],
            anchor={"time": t0 - timedelta(minutes=5), "value": True, "quality_code": 0},
            offline_intervals=[],
            start_time=t0,
            end_time=t_end,
        )
        self.assertEqual(bool_stats["good_seconds"], 480.0)
        self.assertEqual(bool_stats["bad_quality_seconds"], 120.0)
        self.assertEqual(bool_stats["transition_count"], 2)
        by_val = {item["value"]: item["seconds"] for item in bool_stats["state_durations"]}
        self.assertEqual(by_val[True], 300.0)
        self.assertEqual(by_val[False], 180.0)

    def test_discrete_bucket_state_falls_back_to_last_value_when_json_null(self):
        self.assertEqual(resolve_bucket_state_value("discrete", None, 3.0), 3)
        self.assertIsInstance(resolve_bucket_state_value("discrete", None, 3.0), int)
        self.assertEqual(resolve_bucket_state_value("boolean", None, 1.0), True)
        self.assertEqual(resolve_bucket_state_value("boolean", "false", 0.0), False)


if __name__ == "__main__":
    unittest.main()


class MudFlowSumTests(unittest.TestCase):
    def test_sums_asynchronous_pump_samples_with_latest_held_flow(self):
        t0 = datetime(2026, 12, 19, 8, 0, tzinfo=timezone.utc)
        def point(tag, minutes, value):
            return {"time": t0 + timedelta(minutes=minutes), "tag_name": tag, "value_kind": "numeric", "value": value, "status": "good"}
        points = {
            "MP1_General_InletFlow": [point("MP1_General_InletFlow", 0, 100), point("MP1_General_InletFlow", 2, 120)],
            "MP2_General_InletFlow": [point("MP2_General_InletFlow", 1, 50)],
            "MP3_General_InletFlow": [],
        }
        output = _sum_mud_flow_points(points)
        self.assertEqual([round(item["value"], 1) for item in output], [100.0, 150.0, 170.0])
        self.assertTrue(all(item["tag_name"] == MUD_FLOW_IN_TOTAL_TAG for item in output))
