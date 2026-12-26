import unittest
from datetime import datetime, timedelta, timezone

from src.operations import (
    BACKREAMING, CASING, CIRCULATING, DRILLING, IDLE, REAMING,
    TRIPPING_IN, TRIPPING_OUT, TRANSITION, UNKNOWN, OperationFeatureTracker,
    OperationStateMachine, classify_operation,
)


def features(**overrides):
    base = {
        "pump_spm": 18.0,
        "flow_lpm": 300.0,
        "rotation_rpm": 40.0,
        "wob_ton": 2.0,
        "rop_mph": 1.0,
        "block_speed_mms": 20.0,
        "block_speed_latest_mms": 20.0,
        "block_height_m": 20.0,
        "block_height_delta_m": 0.0,
        "hookload_ton": 90.0,
        "bit_depth_m": 3900.0,
        "bit_depth_delta_m": 0.1,
        "bit_depth_span_s": 180.0,
        "dri_op_mode": 1,
        "missing_tags": [],
    }
    base.update(overrides)
    return base


class OperationClassifierTests(unittest.TestCase):
    def test_drilling_requires_pumps_rotation_and_cutting_evidence(self):
        result = classify_operation(features(), DRILLING)
        self.assertEqual(result["operation"], DRILLING)

    def test_pumps_without_cutting_evidence_is_circulation(self):
        result = classify_operation(features(wob_ton=0.05, rop_mph=0.0, bit_depth_delta_m=0.0, block_speed_mms=0.0, block_speed_latest_mms=0.0, block_height_delta_m=0.0), CIRCULATING)
        self.assertEqual(result["operation"], CIRCULATING)

    def test_no_pumps_or_motion_is_idle(self):
        result = classify_operation(features(pump_spm=0, flow_lpm=0, rotation_rpm=0, wob_ton=0, rop_mph=0, block_speed_mms=0, block_speed_latest_mms=0.0, block_height_delta_m=0.0, bit_depth_delta_m=0.0), IDLE)
        self.assertEqual(result["operation"], IDLE)

    def test_casing_mode_is_preserved(self):
        self.assertEqual(classify_operation(features(dri_op_mode=4), DRILLING)["operation"], CASING)

    def test_loaded_block_motion_with_pumps_off_determines_trip_direction(self):
        common = dict(pump_spm=0, flow_lpm=0, rotation_rpm=0, wob_ton=0, rop_mph=0, block_speed_mms=0, hookload_ton=90.0)
        self.assertEqual(classify_operation(features(**common, block_speed_latest_mms=15, block_height_delta_m=0.2, bit_depth_delta_m=0.2), IDLE)["operation"], TRIPPING_OUT)
        self.assertEqual(classify_operation(features(**common, block_speed_latest_mms=-15, block_height_delta_m=-0.2, bit_depth_delta_m=-0.2), IDLE)["operation"], TRIPPING_IN)

    def test_empty_return_keeps_latched_trip_direction(self):
        common = dict(pump_spm=0, flow_lpm=0, rotation_rpm=0, wob_ton=0, rop_mph=0, block_speed_mms=0, hookload_ton=34.0, bit_depth_delta_m=0.0)
        self.assertEqual(classify_operation(features(**common, block_speed_latest_mms=-15, block_height_delta_m=-0.2), TRIPPING_OUT)["operation"], TRIPPING_OUT)
        self.assertEqual(classify_operation(features(**common, block_speed_latest_mms=15, block_height_delta_m=0.2), TRIPPING_IN)["operation"], TRIPPING_IN)

    def test_hookload_threshold_is_55_tons(self):
        common = dict(pump_spm=0, flow_lpm=0, rotation_rpm=0, wob_ton=0, rop_mph=0, block_speed_mms=0, block_speed_latest_mms=15, block_height_delta_m=0.2, bit_depth_delta_m=0.0)
        self.assertEqual(classify_operation(features(**common, hookload_ton=55.0), IDLE)["operation"], TRIPPING_OUT)
        self.assertEqual(classify_operation(features(**common, hookload_ton=54.9), IDLE)["operation"], TRANSITION)

    def test_bit_depth_rebound_does_not_trigger_trip_direction(self):
        common = dict(pump_spm=0, flow_lpm=0, rotation_rpm=0, wob_ton=0, rop_mph=0, block_speed_mms=0, block_speed_latest_mms=0, block_height_delta_m=0, bit_depth_delta_m=5.0, hookload_ton=34.0)
        self.assertEqual(classify_operation(features(**common), TRIPPING_OUT)["operation"], IDLE)

    def test_moving_pipe_with_pumps_and_rotation_is_reaming(self):
        self.assertEqual(classify_operation(features(wob_ton=0, rop_mph=0, block_speed_mms=20, bit_depth_delta_m=0.2), CIRCULATING)["operation"], REAMING)
        self.assertEqual(classify_operation(features(wob_ton=0, rop_mph=0, block_speed_mms=20, bit_depth_delta_m=-0.2), CIRCULATING)["operation"], BACKREAMING)

    def test_missing_critical_data_returns_unknown(self):
        result = classify_operation(features(missing_tags=["rotation_rpm"], rotation_rpm=None), DRILLING)
        self.assertEqual(result["operation"], UNKNOWN)
        self.assertLess(result["confidence"], 0.5)


class OperationStateMachineTests(unittest.TestCase):
    def test_transition_waits_for_dwell(self):
        t0 = datetime(2026, 12, 19, 8, 0, tzinfo=timezone.utc)
        machine = OperationStateMachine()
        cr = classify_operation(features(), DRILLING)
        machine.evaluate(cr, t0)
        self.assertEqual(machine.state, DRILLING)
        idle = classify_operation(features(pump_spm=0, flow_lpm=0, rotation_rpm=0, wob_ton=0, rop_mph=0, block_speed_mms=0, block_speed_latest_mms=0, block_height_delta_m=0, bit_depth_delta_m=0), DRILLING)
        self.assertIsNone(machine.evaluate(idle, t0 + timedelta(seconds=10)))
        self.assertEqual(machine.state, DRILLING)
        transition = machine.evaluate(idle, t0 + timedelta(seconds=40))
        self.assertIsNotNone(transition)
        self.assertEqual(machine.state, IDLE)

    def test_trip_hold_covers_stationary_slips_then_expires(self):
        t0 = datetime(2026, 12, 19, 8, 0, tzinfo=timezone.utc)
        machine = OperationStateMachine()
        trip = classify_operation(features(pump_spm=0, flow_lpm=0, rotation_rpm=0, wob_ton=0, rop_mph=0, block_speed_mms=0, block_speed_latest_mms=15, block_height_delta_m=0.2, bit_depth_delta_m=0.0), IDLE)
        machine.evaluate(trip, t0)
        self.assertEqual(machine.state, TRIPPING_OUT)
        idle = classify_operation(features(pump_spm=0, flow_lpm=0, rotation_rpm=0, wob_ton=0, rop_mph=0, block_speed_mms=0, block_speed_latest_mms=0, block_height_delta_m=0, bit_depth_delta_m=0.0, hookload_ton=34.0), TRIPPING_OUT)
        self.assertIsNone(machine.evaluate(idle, t0 + timedelta(minutes=10)))
        self.assertEqual(machine.state, TRIPPING_OUT)
        transition = machine.evaluate(idle, t0 + timedelta(minutes=16))
        self.assertIsNotNone(transition)
        self.assertEqual(machine.state, IDLE)

    def test_trip_direction_change_needs_two_loaded_strokes(self):
        t0 = datetime(2026, 12, 19, 8, 0, tzinfo=timezone.utc)
        machine = OperationStateMachine()
        common = dict(pump_spm=0, flow_lpm=0, rotation_rpm=0, wob_ton=0, rop_mph=0, block_speed_mms=0, bit_depth_delta_m=0.0)
        up = classify_operation(features(**common, hookload_ton=90.0, block_speed_latest_mms=15, block_height_delta_m=0.2), IDLE)
        machine.evaluate(up, t0)
        self.assertEqual(machine.state, TRIPPING_OUT)
        down = classify_operation(features(**common, hookload_ton=67.0, block_speed_latest_mms=-15, block_height_delta_m=-0.2), machine.state)
        self.assertIsNone(machine.evaluate(down, t0 + timedelta(minutes=1)))
        self.assertEqual(machine.state, TRIPPING_OUT)
        empty_up = classify_operation(features(**common, hookload_ton=34.0, block_speed_latest_mms=15, block_height_delta_m=0.2), machine.state)
        self.assertIsNone(machine.evaluate(empty_up, t0 + timedelta(minutes=2)))
        self.assertEqual(machine.state, TRIPPING_OUT)
        transition = machine.evaluate(down, t0 + timedelta(minutes=3))
        self.assertIsNotNone(transition)
        self.assertEqual(machine.state, TRIPPING_IN)

    def test_feature_tracker_derives_bit_depth_delta(self):
        t0 = datetime(2026, 12, 19, 8, 0, tzinfo=timezone.utc)
        tracker = OperationFeatureTracker()
        tracker.add("DRI_Tracking_ActualBitDepth", 3900.0, t0)
        tracker.add("DRI_Tracking_ActualBitDepth", 3900.2, t0 + timedelta(seconds=120))
        tracker.add("DRI_Tracking_ActualBitDepth", 3900.25, t0 + timedelta(seconds=150))
        found = tracker.features(t0 + timedelta(seconds=150))
        self.assertAlmostEqual(found["bit_depth_delta_m"], 0.25, places=4)
