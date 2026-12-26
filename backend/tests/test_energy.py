import unittest
from datetime import datetime, timedelta, timezone

from src.energy import (
    CONSUMER_GROUPS,
    GENERATORS,
    POWERPACK_STATUS,
    build_engine_mode_distribution,
    build_engine_operation_distribution,
    build_runtime_intervals,
    DIESEL_KWH_PER_LITRE,
    GENERATOR_FUEL_UNIT,
    TOTAL_LOAD_FALLBACK_TAG,
    TOTAL_LOAD_PERCENT_TAG,
    TOTAL_LOAD_TAG,
    downsample_series,
    minute_rows_energy,
    minute_rows_run_hours,
    resolve_window,
)


class EnergyCalculationTests(unittest.TestCase):
    def test_minute_energy_integration_ignores_negative_noise(self):
        rows = [{"avg_value": 60}, {"avg_value": 120}, {"avg_value": -3}, {"avg_value": None}]
        self.assertAlmostEqual(minute_rows_energy(rows), 1.0 + 2.0)

    def test_running_hours_counts_minutes_above_threshold(self):
        rows = [{"avg_value": 9.9}, {"avg_value": 10.1}, {"avg_value": 300}, {"avg_value": None}]
        self.assertAlmostEqual(minute_rows_run_hours(rows), 2 / 60)

    def test_resolve_window_clips_to_available_data(self):
        latest = datetime(2026, 12, 18, 21, 0, tzinfo=timezone.utc)
        earliest = latest - timedelta(hours=4)
        start, end = resolve_window("24h", earliest, latest)
        self.assertEqual(start, earliest)
        self.assertEqual(end, latest)
        start, end = resolve_window("1h", earliest, latest)
        self.assertEqual(end - start, timedelta(hours=1))
        start, end = resolve_window("all", earliest, latest)
        self.assertEqual(start, earliest)

    def test_custom_window_clips_and_validates(self):
        latest = datetime(2026, 12, 18, 21, 0, tzinfo=timezone.utc)
        earliest = latest - timedelta(hours=4)
        start, end = resolve_window(
            "custom", earliest, latest,
            latest - timedelta(hours=1), latest + timedelta(minutes=30),
        )
        self.assertEqual(start, latest - timedelta(hours=1))
        self.assertEqual(end, latest)
        with self.assertRaises(ValueError):
            resolve_window("custom", earliest, latest, latest, latest - timedelta(minutes=1))
        with self.assertRaises(ValueError):
            resolve_window("custom", earliest, latest, earliest - timedelta(days=1), earliest - timedelta(hours=1))

    def test_series_downsampling(self):
        base = datetime(2026, 12, 18, 0, 0, tzinfo=timezone.utc)
        rows = [{"bucket": base + timedelta(minutes=i), "avg_value": i} for i in range(10)]
        downsampled = downsample_series(rows, max_points=3)
        self.assertEqual(len(downsampled), 3)
        self.assertEqual(set(downsampled[0]), {"time", "value"})
        self.assertAlmostEqual(downsampled[0]["value"], 1.5)

    def test_diesel_constant_is_ten_kwh_per_litre(self):
        self.assertEqual(DIESEL_KWH_PER_LITRE, 10.0)

    def test_energy_tag_mappings(self):
        self.assertEqual(TOTAL_LOAD_TAG, "GST_General_TotActPowerInUse")
        self.assertEqual(TOTAL_LOAD_FALLBACK_TAG, "PWR_General_ActPowerInUse")
        self.assertEqual(TOTAL_LOAD_PERCENT_TAG, "GST_General_TotActPowerInUsePerc")
        self.assertEqual(GENERATOR_FUEL_UNIT, "L")
        groups = {group["key"]: group for group in CONSUMER_GROUPS}
        self.assertEqual(groups["drawworks"]["tags"], ["DWW_MainMotorA_Motor_Power_Kw", "DWW_MainMotorB_Motor_Power_Kw"])
        self.assertNotIn("dpcr_aux", groups)
        self.assertNotIn("mpcr_aux", groups)


class PowerPackDetailTests(unittest.TestCase):
    def test_powerpack_detail_tag_mappings(self):
        for generator in GENERATORS:
            prefix = generator["id"]
            self.assertEqual(generator["power_tag"], f"{prefix}_TotActPower")
            self.assertEqual(generator["reactive_tag"], f"{prefix}_TotReactPower")
            self.assertEqual(generator["current_tag"], f"{prefix}_AverageCurrent")
            self.assertEqual(generator["status_tag"], f"{prefix}_General_StatusCode")
            self.assertEqual(generator["run_hours_tag"], f"{prefix}_Engine_RunHours")
            self.assertEqual(generator["capacity_tag"], f"{prefix}_ActPowerAvailable")
        self.assertTrue(POWERPACK_STATUS[1][1])
        self.assertTrue(POWERPACK_STATUS[3][1])
        self.assertTrue(POWERPACK_STATUS[4][1])
        self.assertFalse(POWERPACK_STATUS[6][1])

    def test_engine_operation_distribution_includes_circulating_and_merges_transition_to_idle(self):
        base = datetime(2026, 12, 18, 0, 0, tzinfo=timezone.utc)
        power_rows = [
            {"bucket": base, "avg_value": 100},
            {"bucket": base + timedelta(minutes=1), "avg_value": 100},
            {"bucket": base + timedelta(minutes=2), "avg_value": 100},
            {"bucket": base + timedelta(minutes=3), "avg_value": 0},
        ]
        operation_points = [
            (base, "CIRCULATING"),
            (base + timedelta(minutes=2), "TRANSITION"),
        ]
        distribution, engine_on_hours = build_engine_operation_distribution(power_rows, operation_points)
        by_key = {item["key"]: item for item in distribution}
        self.assertEqual(by_key["circulating"]["minutes"], 2)
        self.assertEqual(by_key["idle"]["minutes"], 1)
        self.assertEqual(by_key["idle"]["label"], "InSlip")
        self.assertEqual(by_key["tripping_in"]["minutes"], 0)
        self.assertAlmostEqual(engine_on_hours, 3 / 60)

    def test_engine_mode_distribution_uses_latest_mode_per_on_minute(self):
        base = datetime(2026, 12, 18, 0, 0, tzinfo=timezone.utc)
        power_rows = [
            {"bucket": base, "avg_value": 100},
            {"bucket": base + timedelta(minutes=1), "avg_value": 0},
            {"bucket": base + timedelta(minutes=2), "avg_value": 100},
            {"bucket": base + timedelta(minutes=3), "avg_value": 100},
        ]
        mode_points = [
            (base - timedelta(minutes=1), 1),
            (base + timedelta(minutes=1, seconds=30), 2),
            (base + timedelta(minutes=2, seconds=30), 3),
        ]
        distribution, engine_on_hours = build_engine_mode_distribution(power_rows, mode_points)
        by_key = {item["key"]: item for item in distribution}
        self.assertEqual(by_key["drilling"]["minutes"], 1)
        self.assertEqual(by_key["trip_in"]["minutes"], 1)
        self.assertEqual(by_key["trip_out"]["minutes"], 1)
        self.assertEqual(by_key["other"]["minutes"], 0)
        self.assertAlmostEqual(engine_on_hours, 3 / 60)


if __name__ == "__main__":
    unittest.main()
