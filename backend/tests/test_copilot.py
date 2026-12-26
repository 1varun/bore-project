import unittest
from datetime import datetime, timezone

from src.copilot import LOCAL_TZ, METRICS, metric_catalog, parse_time_range, plan_question


class CopilotPlanTests(unittest.TestCase):
    def test_spm_trend_last_30_minutes(self):
        plan = plan_question(
            "Show me the SPM trend for last 30 min",
            now=datetime(2026, 12, 20, 8, 0, tzinfo=timezone.utc),
        )
        self.assertEqual(plan["route"], "data")
        self.assertEqual(plan["metric"], "SPM")
        self.assertEqual(plan["intent"], "trend")
        self.assertEqual(plan["range"]["bucket_minutes"], 1)
        self.assertEqual(plan["range"]["span_seconds"], 1800)
        self.assertEqual(plan["range"]["label"], "Last 30 Minutes")

    def test_current_metric_uses_latest_intent(self):
        plan = plan_question("what is the current bit depth?")
        self.assertEqual(plan["route"], "data")
        self.assertEqual(plan["metric"], "BIT_DEPTH")
        self.assertEqual(plan["intent"], "latest")
        self.assertEqual(plan["aggregation"], "last")

    def test_average_rop_today(self):
        plan = plan_question(
            "What is average ROP today?",
            now=datetime(2026, 12, 20, 8, 0, tzinfo=timezone.utc),
        )
        self.assertEqual(plan["route"], "data")
        self.assertEqual(plan["metric"], "ROP")
        self.assertEqual(plan["intent"], "aggregate")
        self.assertEqual(plan["aggregation"], "avg")
        self.assertEqual(plan["range"]["label"], "Today")
        local_start = plan["range"]["start"].astimezone(LOCAL_TZ)
        self.assertEqual((local_start.hour, local_start.minute), (0, 0))

    def test_manual_question_routes_to_rag(self):
        plan = plan_question("What does the mud pump manual say about priming?")
        self.assertEqual(plan["route"], "manual")

    def test_data_catalog_has_all_critical_metrics(self):
        catalog = metric_catalog()
        keys = {item["key"] for item in catalog}
        self.assertEqual(len(catalog), 22)
        self.assertTrue({"SPM", "ROP", "WOB", "SPP", "DRILL_STRING_TORQUE", "FLOW_IN"}.issubset(keys))
        self.assertEqual(METRICS["SPM"]["tag"], "MPS_General_TotSpm")
        self.assertEqual(METRICS["ROP"]["unit"], "m/h")
        self.assertEqual(len(METRICS["FLOW_IN"]["tags"]), 3)

    def test_longest_metric_alias_wins(self):
        self.assertEqual(plan_question("top drive torque trend last 30 min")["metric"], "TOP_DRIVE_TORQUE")
        self.assertEqual(plan_question("drill string rpm trend last 1 hour")["metric"], "DRILL_STRING_RPM")
        self.assertEqual(plan_question("show mud flow in last 30 min")["metric"], "FLOW_IN")


if __name__ == "__main__":
    unittest.main()


class CopilotAliasAndRangeTests(unittest.TestCase):
    def test_bare_duration_is_not_defaulted_to_24_hours(self):
        plan = plan_question(
            "show me SPM trend for 6 hours",
            now=datetime(2026, 12, 20, 8, 0, tzinfo=timezone.utc),
        )
        self.assertEqual(plan["route"], "data")
        self.assertEqual(plan["range"]["span_seconds"], 6 * 3600)
        self.assertEqual(plan["range"]["label"], "Last 6 Hours")

    def test_requested_abbreviations_and_defaults(self):
        self.assertEqual(plan_question("tds torque last 1 hour")["metric"], "TOP_DRIVE_TORQUE")
        self.assertEqual(plan_question("tds rpm last 1 hour")["metric"], "TOP_DRIVE_RPM")
        self.assertEqual(plan_question("dww block height last 1 hour")["metric"], "BLOCK_HEIGHT")
        self.assertEqual(plan_question("drawworks block height last 1 hour")["metric"], "BLOCK_HEIGHT")
        self.assertEqual(plan_question("dww speed last 1 hour")["metric"], "BLOCK_SPEED")
        self.assertEqual(plan_question("bit position trend last 1 hour")["metric"], "BIT_DEPTH")
        self.assertEqual(plan_question("hole depth trend last 1 hour")["metric"], "WELL_DEPTH")
        self.assertEqual(plan_question("active mud volume trend last 1 hour")["metric"], "PIT_VOLUME")

    def test_generic_torque_and_rpm_prefer_drill_string(self):
        self.assertEqual(plan_question("torque trend last 1 hour")["metric"], "DRILL_STRING_TORQUE")
        self.assertEqual(plan_question("rpm trend last 1 hour")["metric"], "DRILL_STRING_RPM")
        self.assertEqual(plan_question("top drive torque trend last 1 hour")["metric"], "TOP_DRIVE_TORQUE")
        self.assertEqual(plan_question("rotary rpm trend last 1 hour")["metric"], "ROTARY_RPM")

    def test_pump_labels_use_spm(self):
        self.assertEqual(METRICS["PUMP_1_SPEED"]["label"], "Pump #1 SPM")
        self.assertEqual(METRICS["PUMP_2_SPEED"]["label"], "Pump #2 SPM")
        self.assertEqual(METRICS["SPM"]["label"], "Total Pump SPM")


class CopilotLiveAndSpmTests(unittest.TestCase):
    def test_live_uses_current_tag_logic(self):
        for question in ("live bit depth", "live torque", "latest bit depth"):
            plan = plan_question(question)
            self.assertEqual(plan["intent"], "latest")

    def test_spm_metrics_are_integer_outputs(self):
        self.assertTrue(METRICS["SPM"]["integer"])
        self.assertTrue(METRICS["PUMP_1_SPEED"]["integer"])
        self.assertTrue(METRICS["PUMP_2_SPEED"]["integer"])
        catalog = {item["key"]: item for item in metric_catalog()}
        self.assertTrue(catalog["SPM"]["integer"])
        self.assertFalse(catalog["ROP"]["integer"])
