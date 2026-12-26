"""Deterministic rig-operation classification and persistence.

The classifier uses only critical drilling telemetry plus the existing
DRI/DWW operation status.  It intentionally has no dependency on power-slip
signals; idle time is stored simply as ``IDLE``.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import os
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from statistics import median
from typing import Any, Optional

logger = logging.getLogger("bore.operations")

RIG_ID = "default"
RULE_VERSION = "rig-operation-v2"
POLL_INTERVAL_SECONDS = max(15.0, float(os.getenv("OPERATION_MONITOR_INTERVAL_SECONDS", "60")))
FEATURE_WINDOW_SECONDS = 180.0
MAX_SAMPLE_AGE_SECONDS = 45 * 60.0

DRILLING = "DRILLING"
CIRCULATING = "CIRCULATING"
REAMING = "REAMING"
BACKREAMING = "BACKREAMING"
TRIPPING_IN = "TRIPPING_IN"
TRIPPING_OUT = "TRIPPING_OUT"
CASING = "CASING"
IDLE = "IDLE"
TRANSITION = "TRANSITION"
UNKNOWN = "UNKNOWN"
OPERATION_STATES = (
    DRILLING, CIRCULATING, REAMING, BACKREAMING,
    TRIPPING_IN, TRIPPING_OUT, CASING, IDLE, TRANSITION, UNKNOWN,
)

DWELL_SECONDS = {
    DRILLING: 20.0, CIRCULATING: 20.0, REAMING: 20.0, BACKREAMING: 20.0,
    TRIPPING_IN: 15.0, TRIPPING_OUT: 15.0, CASING: 10.0,
    IDLE: 30.0, TRANSITION: 20.0, UNKNOWN: 10.0,
}
PUMPING_STATES = {DRILLING, CIRCULATING, REAMING, BACKREAMING}
ROTATING_STATES = {DRILLING, REAMING, BACKREAMING}

TAG_BIT_DEPTH = "DRI_Tracking_ActualBitDepth"
TAG_OP_MODE = "DRI_OpMode_StatusCode"
TAG_DWW_MODE = "DWW_OpMode_StatusCode"
TAG_HOOKLOAD = "DRI_Weight_WeightOnHookSmooth"
TAG_WOB = "DRI_Weight_WeightOnBitSmooth"
TAG_ROP = "DRI_ROP"
TAG_BLOCK_HEIGHT = "DWW_HookPos_ActTopDriveTipPos"
TAG_BLOCK_SPEED = "DWW_HookPos_ActTopDriveVertSpeed"
TAG_TOP_DRIVE_RPM = "ETD_Rotation_SpeedAct"
TAG_TOP_DRIVE_TORQUE = "ETD_Rotation_TorqueAct"
TAG_ROTARY_RPM = "HRT_Rotation_SpeedAct"
TAG_ROTARY_TORQUE = "HRT_Rotation_TorqueAct"
TAG_DRILL_STRING_RPM = "DRI_DRString_DRString_ActSpeed"
TAG_DRILL_STRING_TORQUE = "DRI_DRString_DRString_ActTorque"
TAG_SPP = "DRI_SPP_ActPressure"
TAG_TOTAL_SPM = "MPS_General_TotSpm"
TAG_PUMP_SPEEDS = (
    "MP1_General_SpeedFdbk_SPM",
    "MP2_General_SpeedFdbk_SPM",
    "MP3_General_SpeedFdbk_SPM",
)
TAG_INLET_FLOWS = (
    "MP1_General_InletFlow",
    "MP2_General_InletFlow",
    "MP3_General_InletFlow",
)
CLASSIFIER_TAG_NAMES = (
    TAG_BIT_DEPTH, TAG_OP_MODE, TAG_DWW_MODE, TAG_HOOKLOAD, TAG_WOB, TAG_ROP,
    TAG_BLOCK_HEIGHT, TAG_BLOCK_SPEED, TAG_TOP_DRIVE_RPM, TAG_TOP_DRIVE_TORQUE,
    TAG_ROTARY_RPM, TAG_ROTARY_TORQUE, TAG_DRILL_STRING_RPM,
    TAG_DRILL_STRING_TORQUE, TAG_SPP, TAG_TOTAL_SPM,
    *TAG_PUMP_SPEEDS, *TAG_INLET_FLOWS,
)

# Calibrated defaults.  They are deliberately conservative: a state is
# reported only when its evidence is present, otherwise UNKNOWN is returned.
PUMP_SPM_ON = 5.0
PUMP_SPM_OFF = 3.0
FLOW_ON_LPM = 30.0
FLOW_OFF_LPM = 15.0
ROTATION_ON_RPM = 5.0
ROTATION_OFF_RPM = 2.0
WOB_ON_TON = 0.5
WOB_OFF_TON = 0.25
ROP_ON_MPH = 0.2
ROP_OFF_MPH = 0.05
BLOCK_SPEED_ON_MMS = 10.0
BLOCK_SPEED_OFF_MMS = 3.0
BIT_DEPTH_MOVE_M = 0.02
BLOCK_HEIGHT_MOVE_M = 0.5
HOOKLOAD_LOADED_TON = 55.0
TRIP_HOLD_SECONDS = 900.0
TRIP_STATES = {TRIPPING_IN, TRIPPING_OUT}


def _utc(value: Optional[datetime]) -> datetime:
    if value is None:
        return datetime.now(timezone.utc)
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _finite(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return None
    return numeric if math.isfinite(numeric) else None


def _round(value: Optional[float], digits: int = 4) -> Optional[float]:
    return None if value is None else round(float(value), digits)


class OperationFeatureTracker:
    """Holds a short rolling feature window for the live worker or backfill."""

    def __init__(self) -> None:
        self.latest: dict[str, tuple[datetime, float]] = {}
        self.history: dict[str, deque[tuple[datetime, float]]] = defaultdict(deque)

    def add(self, tag_name: str, value: Any, timestamp: datetime) -> None:
        numeric = _finite(value)
        if numeric is None:
            return
        stamp = _utc(timestamp)
        existing = self.history[tag_name]
        if existing and stamp < existing[-1][0]:
            return
        if existing and stamp == existing[-1][0]:
            existing[-1] = (stamp, numeric)
        else:
            existing.append((stamp, numeric))
        self.latest[tag_name] = (stamp, numeric)
        self._prune(tag_name, stamp)

    def _prune(self, tag_name: str, now: datetime) -> None:
        cutoff = now - timedelta(seconds=FEATURE_WINDOW_SECONDS)
        values = self.history[tag_name]
        while values and values[0][0] < cutoff:
            values.popleft()

    def _latest(self, tag_name: str, now: datetime, max_age: float = MAX_SAMPLE_AGE_SECONDS) -> Optional[float]:
        item = self.latest.get(tag_name)
        if item is None:
            return None
        stamp, value = item
        age = (now - stamp).total_seconds()
        return value if -5.0 <= age <= max_age else None

    def _recent(self, tag_name: str, now: datetime) -> Optional[float]:
        self._prune(tag_name, now)
        values = [value for stamp, value in self.history.get(tag_name, ()) if stamp <= now]
        if values:
            return median(values)
        return self._latest(tag_name, now)

    def features(self, now: Optional[datetime] = None) -> dict[str, Any]:
        now = _utc(now)
        for tag_name in list(self.history):
            self._prune(tag_name, now)

        total_spm = self._recent(TAG_TOTAL_SPM, now)
        if total_spm is None:
            pump_speeds = [self._recent(tag_name, now) for tag_name in TAG_PUMP_SPEEDS]
            present_speeds = [value for value in pump_speeds if value is not None]
            total_spm = sum(present_speeds) if present_speeds else None

        inlet_flows = [self._latest(tag_name, now) for tag_name in TAG_INLET_FLOWS]
        present_flows = [value for value in inlet_flows if value is not None]
        flow_lpm = sum(present_flows) if present_flows else None

        rotation_values = [
            self._recent(TAG_TOP_DRIVE_RPM, now),
            self._recent(TAG_ROTARY_RPM, now),
            self._recent(TAG_DRILL_STRING_RPM, now),
        ]
        present_rotation = [abs(value) for value in rotation_values if value is not None]
        rotation_rpm = max(present_rotation) if present_rotation else None

        wob = self._recent(TAG_WOB, now)
        rop = self._recent(TAG_ROP, now)
        block_speed = self._recent(TAG_BLOCK_SPEED, now)
        bit_depth = self._latest(TAG_BIT_DEPTH, now)
        dri_mode = self._latest(TAG_OP_MODE, now)
        dww_mode = self._latest(TAG_DWW_MODE, now)

        bit_points = [
            (stamp, value)
            for stamp, value in self.history.get(TAG_BIT_DEPTH, ())
            if 0 <= (now - stamp).total_seconds() <= FEATURE_WINDOW_SECONDS
        ]
        if len(bit_points) >= 2:
            first_stamp, first_value = bit_points[0]
            last_stamp, last_value = bit_points[-1]
            bit_depth_delta = last_value - first_value
            bit_depth_span_s = max(1.0, (last_stamp - first_stamp).total_seconds())
        else:
            bit_depth_delta = 0.0
            bit_depth_span_s = 0.0

        block_height = self._latest(TAG_BLOCK_HEIGHT, now)
        block_height_points = [
            (stamp, value)
            for stamp, value in self.history.get(TAG_BLOCK_HEIGHT, ())
            if 0 <= (now - stamp).total_seconds() <= FEATURE_WINDOW_SECONDS
        ]
        if len(block_height_points) >= 2:
            block_height_delta = block_height_points[-1][1] - block_height_points[0][1]
        else:
            block_height_delta = 0.0
        block_speed_latest = self._latest(TAG_BLOCK_SPEED, now)
        hookload_latest = self._latest(TAG_HOOKLOAD, now)

        missing: list[str] = []
        if bit_depth is None:
            missing.append(TAG_BIT_DEPTH)
        if total_spm is None and flow_lpm is None:
            missing.append("pump/flow")
        if rotation_rpm is None:
            missing.append("rotation_rpm")
        if wob is None:
            missing.append(TAG_WOB)
        if rop is None:
            missing.append(TAG_ROP)
        if block_speed is None and block_height is None:
            missing.append("block_movement")
        if total_spm is None:
            missing.append(TAG_TOTAL_SPM)

        return {
            "pump_spm": _round(total_spm),
            "flow_lpm": _round(flow_lpm),
            "rotation_rpm": _round(rotation_rpm),
            "wob_ton": _round(wob),
            "rop_mph": _round(rop),
            "block_speed_mms": _round(block_speed),
            "block_speed_latest_mms": _round(block_speed_latest),
            "block_height_m": _round(block_height),
            "block_height_delta_m": _round(block_height_delta, 5),
            "bit_depth_m": _round(bit_depth),
            "bit_depth_delta_m": _round(bit_depth_delta, 5),
            "bit_depth_span_s": _round(bit_depth_span_s, 1),
            "hookload_ton": _round(hookload_latest),
            "dri_op_mode": int(dri_mode) if dri_mode is not None else None,
            "dww_op_mode": int(dww_mode) if dww_mode is not None else None,
            "missing_tags": missing,
        }


def _at_least(value: Optional[float], on: float, off: float, prior_active: bool) -> bool:
    return value is not None and value >= (off if prior_active else on)


def classify_operation(features: dict[str, Any], prior_state: Optional[str] = None) -> dict[str, Any]:
    """Classify one feature snapshot with hysteresis and return evidence."""
    prior_state = prior_state if prior_state in OPERATION_STATES else None
    missing = list(features.get("missing_tags") or [])
    if missing:
        return {
            "operation": UNKNOWN,
            "confidence": 0.2,
            "reason": f"Missing/stale critical telemetry: {', '.join(missing)}",
            "features": features,
        }

    pump_spm = _finite(features.get("pump_spm"))
    flow_lpm = _finite(features.get("flow_lpm"))
    rotation_rpm = _finite(features.get("rotation_rpm"))
    wob = _finite(features.get("wob_ton"))
    rop = _finite(features.get("rop_mph"))
    block_speed = _finite(features.get("block_speed_mms"))
    block_speed_latest = _finite(features.get("block_speed_latest_mms"))
    block_height_delta = _finite(features.get("block_height_delta_m")) or 0.0
    hookload = _finite(features.get("hookload_ton"))
    bit_delta = _finite(features.get("bit_depth_delta_m")) or 0.0
    dri_mode = features.get("dri_op_mode")
    try:
        dri_mode = int(dri_mode) if dri_mode is not None else None
    except (TypeError, ValueError):
        dri_mode = None

    pump_on = (
        _at_least(pump_spm, PUMP_SPM_ON, PUMP_SPM_OFF, prior_state in PUMPING_STATES)
        or _at_least(flow_lpm, FLOW_ON_LPM, FLOW_OFF_LPM, prior_state in PUMPING_STATES)
    )
    rotation_on = _at_least(rotation_rpm, ROTATION_ON_RPM, ROTATION_OFF_RPM, prior_state in ROTATING_STATES)
    wob_on = _at_least(wob, WOB_ON_TON, WOB_OFF_TON, prior_state == DRILLING)
    rop_on = _at_least(rop, ROP_ON_MPH, ROP_OFF_MPH, prior_state == DRILLING)
    bit_down = bit_delta >= BIT_DEPTH_MOVE_M
    bit_up = bit_delta <= -BIT_DEPTH_MOVE_M
    loaded = hookload is not None and hookload >= HOOKLOAD_LOADED_TON
    motion_speeds = [
        abs(value) for value in (block_speed, block_speed_latest)
        if value is not None
    ]
    block_motion_speed = _at_least(
        max(motion_speeds) if motion_speeds else None,
        BLOCK_SPEED_ON_MMS,
        BLOCK_SPEED_OFF_MMS,
        prior_state in TRIP_STATES,
    )
    block_moving = block_motion_speed or abs(block_height_delta) >= BLOCK_HEIGHT_MOVE_M
    if block_speed_latest is not None and abs(block_speed_latest) >= BLOCK_SPEED_ON_MMS:
        block_up = block_speed_latest > 0
        block_down = block_speed_latest < 0
    else:
        block_up = block_height_delta >= BLOCK_HEIGHT_MOVE_M
        block_down = block_height_delta <= -BLOCK_HEIGHT_MOVE_M
    drilling_evidence = rotation_on and pump_on and (
        (wob_on and (rop_on or bit_down))
        or (rop_on and bit_down)
    )
    signals = {
        "pump_on": pump_on,
        "rotation_on": rotation_on,
        "wob_on": wob_on,
        "rop_on": rop_on,
        "block_moving": block_moving,
        "block_moving_up": block_up,
        "block_moving_down": block_down,
        "trip_loaded": loaded,
        "bit_depth_down": bit_down,
        "bit_depth_up": bit_up,
    }
    features = {**features, "signals": signals}

    def result(operation: str, confidence: float, reason: str) -> dict[str, Any]:
        return {"operation": operation, "confidence": round(confidence, 2), "reason": reason, "features": features}

    if dri_mode == 4:
        return result(CASING, 0.9, "DRI operation mode reports casing")
    if drilling_evidence:
        confidence = 0.92 if (wob_on and rop_on) else 0.84
        return result(DRILLING, confidence, "Pump and rotation on with WOB/ROP drilling evidence")
    if pump_on:
        if rotation_on and block_moving:
            if bit_down or (not bit_up and dri_mode == 2):
                return result(REAMING, 0.72, "Pump and rotation on with downward motion and no drilling evidence")
            if bit_up or (not bit_down and dri_mode == 3):
                return result(BACKREAMING, 0.72, "Pump and rotation on with upward motion and no drilling evidence")
        return result(CIRCULATING, 0.86, "Pump on without drilling evidence")
    if block_moving:
        if block_up:
            if loaded:
                return result(TRIPPING_OUT, 0.86, "Loaded block moving upward with pumps off")
            if prior_state == TRIPPING_OUT:
                return result(TRIPPING_OUT, 0.8, "Empty block return; holding trip-out direction")
            if prior_state == TRIPPING_IN:
                return result(TRIPPING_IN, 0.8, "Empty block return; holding trip-in direction")
            if dri_mode == 3:
                return result(TRIPPING_OUT, 0.62, "Empty block moving upward; DRI mode reports trip out")
            if dri_mode == 2:
                return result(TRIPPING_IN, 0.62, "Empty block moving upward; DRI mode reports trip in")
            return result(TRANSITION, 0.45, "Empty block moving without a trip direction to latch")
        if block_down:
            if loaded:
                return result(TRIPPING_IN, 0.86, "Loaded block moving downward with pumps off")
            if prior_state == TRIPPING_IN:
                return result(TRIPPING_IN, 0.8, "Empty block return; holding trip-in direction")
            if prior_state == TRIPPING_OUT:
                return result(TRIPPING_OUT, 0.8, "Empty block return; holding trip-out direction")
            if dri_mode == 2:
                return result(TRIPPING_IN, 0.62, "Empty block moving downward; DRI mode reports trip in")
            if dri_mode == 3:
                return result(TRIPPING_OUT, 0.62, "Empty block moving downward; DRI mode reports trip out")
            return result(TRANSITION, 0.45, "Empty block moving without a trip direction to latch")
        if prior_state in TRIP_STATES:
            return result(prior_state, 0.65, "Block movement below direction threshold; holding trip direction")
        if dri_mode == 2:
            return result(TRIPPING_IN, 0.6, "DRI operation mode reports trip in")
        if dri_mode == 3:
            return result(TRIPPING_OUT, 0.6, "DRI operation mode reports trip out")
    if not rotation_on and not rop_on and not block_moving:
        return result(IDLE, 0.86, "Pumps, rotation, ROP and block motion are inactive")
    return result(TRANSITION, 0.45, "Signals are mixed or changing between operation states")


class OperationStateMachine:
    """Dwell/hysteresis state machine with a hold for trips during slips."""

    def __init__(self, state: Optional[str] = None, state_since: Optional[datetime] = None) -> None:
        self.state = state if state in OPERATION_STATES else None
        self.state_since = _utc(state_since) if state_since is not None else None
        self.pending: Optional[str] = None
        self.pending_since: Optional[datetime] = None
        self.last_motion_at: Optional[datetime] = None
        self.trip_pending_direction: Optional[str] = None
        self.trip_pending_since: Optional[datetime] = None

    def adopt(self, state: str, state_since: Optional[datetime] = None) -> None:
        if state not in OPERATION_STATES:
            return
        self.state = state
        self.state_since = _utc(state_since)
        self.pending = None
        self.pending_since = None
        self.trip_pending_direction = None
        self.trip_pending_since = None
        self.last_motion_at = self.state_since if state in TRIP_STATES else None

    def _clear_transition_pending(self) -> None:
        self.pending = None
        self.pending_since = None

    def _clear_trip_direction_pending(self) -> None:
        self.trip_pending_direction = None
        self.trip_pending_since = None

    def evaluate(self, result: dict[str, Any], now: datetime) -> Optional[dict[str, Any]]:
        now = _utc(now)
        raw = result["operation"]
        signals = (result.get("features") or {}).get("signals") or {}
        moving = bool(signals.get("block_moving"))
        loaded = bool(signals.get("trip_loaded"))

        if self.state is None:
            self.state = raw
            self.state_since = now
            self.pending = None
            self.pending_since = None
            self.trip_pending_direction = None
            self.trip_pending_since = None
            self.last_motion_at = now if raw in TRIP_STATES else None
            return {"previous": None, "operation": raw, "at": now, "result": result}

        if self.state in TRIP_STATES:
            if moving:
                self.last_motion_at = now

            # Opposite trip direction is accepted only from confirmed loaded
            # strokes, and only after a second loaded stroke confirms it.
            if raw in TRIP_STATES and raw != self.state:
                self._clear_transition_pending()
                if self.trip_pending_direction != raw:
                    self.trip_pending_direction = raw
                    self.trip_pending_since = now
                elapsed = (
                    (now - self.trip_pending_since).total_seconds()
                    if self.trip_pending_since else 0.0
                )
                if elapsed >= DWELL_SECONDS.get(raw, 15.0):
                    previous = self.state
                    self.state = raw
                    self.state_since = now
                    self._clear_transition_pending()
                    self._clear_trip_direction_pending()
                    self.last_motion_at = now
                    return {"previous": previous, "operation": raw, "at": now, "result": result}
                return None

            if raw == self.state:
                self._clear_transition_pending()
                # A loaded stroke in the current direction cancels a pending
                # opposite-direction candidate. Empty returns do not.
                if loaded:
                    self._clear_trip_direction_pending()
                return None

            if raw == IDLE:
                self._clear_transition_pending()
                if self.last_motion_at is None:
                    self.last_motion_at = self.state_since or now
                held_for = (now - self.last_motion_at).total_seconds()
                if held_for >= TRIP_HOLD_SECONDS:
                    previous = self.state
                    self.state = IDLE
                    self.state_since = now
                    self._clear_trip_direction_pending()
                    self.last_motion_at = None
                    return {"previous": previous, "operation": IDLE, "at": now, "result": result}
                return None

            # Clear pump/rotation/ROP et al. remain normal dwell candidates.
            self._clear_trip_direction_pending()

        if raw == self.state:
            self._clear_transition_pending()
            return None
        if self.pending != raw:
            self.pending = raw
            self.pending_since = now
        elapsed = (now - self.pending_since).total_seconds() if self.pending_since else 0.0
        if elapsed >= DWELL_SECONDS.get(raw, 20.0):
            previous = self.state
            self.state = raw
            self.state_since = now
            self._clear_transition_pending()
            self._clear_trip_direction_pending()
            self.last_motion_at = now if raw in TRIP_STATES else None
            return {"previous": previous, "operation": raw, "at": now, "result": result}
        return None


def _quality_good(quality_code: Any) -> bool:
    if quality_code is None:
        return True
    try:
        return (int(quality_code) & 2147483648) == 0
    except (TypeError, ValueError):
        return True


def _json(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def _decode_json(value: Any) -> Any:
    if value is None:
        return {}
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return {}
    return value


def _interval_payload(row: Any, now: datetime) -> dict[str, Any]:
    started = row["started_at"]
    ended = row["ended_at"]
    effective_end = ended or now
    return {
        "id": row["id"],
        "rig_id": row["rig_id"],
        "session_id": row["session_id"],
        "well_id": row["well_id"],
        "operation": row["operation"],
        "started_at": started.isoformat(),
        "ended_at": ended.isoformat() if ended else None,
        "duration_seconds": round(max(0.0, (effective_end - started).total_seconds()), 2),
        "confidence": round(float(row["confidence"] or 0), 2),
        "evidence": _decode_json(row["evidence"]),
        "source": row["source"],
        "rule_version": row["rule_version"],
    }


async def get_current_operation(pool: Any) -> Optional[dict[str, Any]]:
    now = datetime.now(timezone.utc)
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT * FROM rig_operation_intervals
            WHERE rig_id = $1 AND ended_at IS NULL
            ORDER BY started_at DESC LIMIT 1
            """,
            RIG_ID,
        )
        if row is not None:
            result = _interval_payload(row, now)
            evidence = result.get("evidence") or {}
            result["reason"] = evidence.get("reason")
            result["signals"] = evidence.get("signals") or {}
            result["is_current"] = True
            return result
        sample = await conn.fetchrow(
            """
            SELECT * FROM rig_operation_samples
            WHERE rig_id = $1 ORDER BY bucket DESC LIMIT 1
            """,
            RIG_ID,
        )
        if sample is None:
            return None
        evidence = _decode_json(sample["features"])
        return {
            "id": None,
            "rig_id": sample["rig_id"],
            "session_id": sample["session_id"],
            "well_id": sample["well_id"],
            "operation": sample["operation"],
            "started_at": sample["bucket"].isoformat(),
            "ended_at": None,
            "duration_seconds": 0.0,
            "confidence": round(float(sample["confidence"] or 0), 2),
            "evidence": _decode_json(sample["features"]),
            "source": "AUTO",
            "rule_version": sample["rule_version"],
            "reason": (evidence or {}).get("reason"),
            "signals": (evidence or {}).get("signals") or {},
            "is_current": False,
        }


async def get_operation_history(pool: Any, start_time: Optional[datetime] = None, end_time: Optional[datetime] = None, limit: int = 200) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    end = _utc(end_time) if end_time is not None else now
    start = _utc(start_time) if start_time is not None else end - timedelta(hours=24)
    if end <= start:
        raise ValueError("end_time must be after start_time")
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT * FROM rig_operation_intervals
            WHERE rig_id = $1
              AND started_at < $3
              AND COALESCE(ended_at, $3) > $2
            ORDER BY started_at DESC
            LIMIT $4
            """,
            RIG_ID, start, end, max(1, min(int(limit), 1000)),
        )
        depth_bounds = await conn.fetchrow(
            """
            SELECT
                (SELECT (features->>'bit_depth_m')::double precision
                 FROM rig_operation_samples
                 WHERE rig_id = $1 AND bucket >= $2 AND bucket <= $3
                   AND features->>'bit_depth_m' IS NOT NULL
                 ORDER BY bucket ASC LIMIT 1) AS first_depth,
                (SELECT (features->>'bit_depth_m')::double precision
                 FROM rig_operation_samples
                 WHERE rig_id = $1 AND bucket >= $2 AND bucket <= $3
                   AND features->>'bit_depth_m' IS NOT NULL
                 ORDER BY bucket DESC LIMIT 1) AS last_depth
            """,
            RIG_ID, start, end,
        )
    intervals = []
    summary: dict[str, float] = defaultdict(float)
    for row in rows:
        clipped_start = max(row["started_at"], start)
        clipped_end = min(row["ended_at"] or end, end)
        seconds = max(0.0, (clipped_end - clipped_start).total_seconds())
        if seconds <= 0:
            continue
        report_operation = IDLE if row["operation"] == TRANSITION else row["operation"]
        summary[report_operation] += seconds
        item = _interval_payload(row, now)
        item["clipped_started_at"] = clipped_start.isoformat()
        item["clipped_ended_at"] = clipped_end.isoformat()
        item["duration_seconds"] = round(seconds, 2)
        intervals.append(item)
    meterage = None
    if depth_bounds and depth_bounds["first_depth"] is not None and depth_bounds["last_depth"] is not None:
        meterage = round(max(0.0, float(depth_bounds["last_depth"]) - float(depth_bounds["first_depth"])), 2)
    return {
        "start_time": start.isoformat(),
        "end_time": end.isoformat(),
        "interval_count": len(intervals),
        "meterage_drilled_m": meterage,
        "intervals": intervals,
        "summary": [
            {"operation": operation, "seconds": round(seconds, 2), "hours": round(seconds / 3600.0, 2)}
            for operation, seconds in sorted(summary.items(), key=lambda item: item[1], reverse=True)
        ],
    }


async def operation_monitor_cycle(pool: Any, tracker: OperationFeatureTracker, machine: OperationStateMachine) -> Optional[dict[str, Any]]:
    now = datetime.now(timezone.utc)
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT tag_name, value, time, quality_code
            FROM tag_current
            WHERE tag_name = ANY($1::text[])
            """,
            list(CLASSIFIER_TAG_NAMES),
        )
        for row in rows:
            if row["value"] is not None and _quality_good(row["quality_code"]):
                tracker.add(row["tag_name"], row["value"], row["time"])
        session = await conn.fetchrow(
            """
            SELECT id, well_id FROM ingestion_sessions
            WHERE status = 'running' ORDER BY started_at DESC LIMIT 1
            """
        )
        session_id = session["id"] if session else None
        well_id = session["well_id"] if session else None

        open_row = await conn.fetchrow(
            """
            SELECT * FROM rig_operation_intervals
            WHERE rig_id = $1 AND ended_at IS NULL
            ORDER BY started_at DESC LIMIT 1
            """,
            RIG_ID,
        )
        if open_row is not None and machine.state != open_row["operation"]:
            machine.adopt(open_row["operation"], open_row["started_at"])

        features = tracker.features(now)
        result = classify_operation(features, machine.state)
        evidence = _json({**result["features"], "reason": result["reason"]})

        if open_row is None:
            machine.adopt(result["operation"], now)
            inserted = await conn.fetchrow(
                """
                INSERT INTO rig_operation_intervals
                    (rig_id, session_id, well_id, operation, started_at, confidence, evidence, source, rule_version)
                VALUES ($1, $2, $3, $4, $5, $6, $7, 'AUTO', $8)
                RETURNING id
                """,
                RIG_ID, session_id, well_id, result["operation"], now, result["confidence"], evidence, RULE_VERSION,
            )
            open_id = inserted["id"]
        else:
            open_id = open_row["id"]
            transition = machine.evaluate(result, now)
            if transition is not None:
                async with conn.transaction():
                    await conn.execute(
                        """
                        UPDATE rig_operation_intervals
                        SET ended_at = $2,
                            duration_seconds = GREATEST(0, EXTRACT(EPOCH FROM ($2 - started_at))),
                            updated_at = NOW()
                        WHERE id = $1 AND ended_at IS NULL
                        """,
                        open_id, transition["at"],
                    )
                    inserted = await conn.fetchrow(
                        """
                        INSERT INTO rig_operation_intervals
                            (rig_id, session_id, well_id, operation, started_at, confidence, evidence, source, rule_version)
                        VALUES ($1, $2, $3, $4, $5, $6, $7, 'AUTO', $8)
                        RETURNING id
                        """,
                        RIG_ID, session_id, well_id, result["operation"], transition["at"],
                        result["confidence"], evidence, RULE_VERSION,
                    )
                    open_id = inserted["id"]

        confirmed = result["operation"] == machine.state
        if confirmed:
            interval_confidence = result["confidence"]
            interval_evidence = evidence
            interval_reason = result["reason"]
        else:
            # A raw candidate is pending dwell; keep the open interval's confirmed evidence.
            interval_confidence = float(open_row["confidence"]) if open_row is not None else result["confidence"]
            interval_evidence = open_row["evidence"] if open_row is not None else evidence
            interval_reason = (_decode_json(interval_evidence) or {}).get("reason")
        await conn.execute(
            "UPDATE rig_operation_intervals SET confidence = $2, evidence = $3, updated_at = NOW() WHERE id = $1 AND ended_at IS NULL",
            open_id, interval_confidence, interval_evidence,
        )
        bucket = now.replace(second=0, microsecond=0)
        await conn.execute(
            """
            INSERT INTO rig_operation_samples
                (rig_id, session_id, well_id, bucket, operation, confidence, features, reason, rule_version)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            ON CONFLICT (rig_id, bucket) DO UPDATE SET
                session_id = EXCLUDED.session_id,
                well_id = EXCLUDED.well_id,
                operation = EXCLUDED.operation,
                confidence = EXCLUDED.confidence,
                features = EXCLUDED.features,
                reason = EXCLUDED.reason,
                rule_version = EXCLUDED.rule_version,
                updated_at = NOW()
            """,
            RIG_ID, session_id, well_id, bucket, machine.state, interval_confidence, interval_evidence, interval_reason, RULE_VERSION,
        )
        return result


async def run_operation_monitor(pool: Any) -> None:
    tracker = OperationFeatureTracker()
    machine = OperationStateMachine()
    try:
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT operation, started_at FROM rig_operation_intervals WHERE rig_id = $1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1",
                RIG_ID,
            )
            if row is not None:
                machine.adopt(row["operation"], row["started_at"])
    except Exception:
        logger.exception("Could not restore operation state; starting fresh")
    logger.info("Rig operation monitor started (rule %s)", RULE_VERSION)
    while True:
        try:
            await operation_monitor_cycle(pool, tracker, machine)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Rig operation monitor cycle failed")
        await asyncio.sleep(POLL_INTERVAL_SECONDS)


async def backfill_operations(pool: Any, days: float = 7.0, rig_id: str = RIG_ID) -> dict[str, Any]:
    """Rebuild minute samples and intervals from telemetry_1m for recent days."""
    now = datetime.now(timezone.utc)
    requested_start = now - timedelta(days=max(0.05, float(days)))
    tags = list(CLASSIFIER_TAG_NAMES)
    async with pool.acquire() as conn:
        earliest = await conn.fetchval(
            "SELECT MIN(bucket) FROM telemetry_1m WHERE tag_name = ANY($1::text[]) AND bucket >= $2",
            tags, requested_start,
        )
        if earliest is None:
            return {"samples": 0, "intervals": 0, "message": "No telemetry in requested window"}
        start = earliest.replace(second=0, microsecond=0)
        end_bucket = now.replace(second=0, microsecond=0)
        rows = await conn.fetch(
            """
            SELECT bucket, tag_name,
                   CASE WHEN tag_name = $4 THEN last_value ELSE avg_value END AS value,
                   good_count
            FROM telemetry_1m
            WHERE tag_name = ANY($1::text[])
              AND bucket >= $2 AND bucket <= $3
            ORDER BY bucket ASC, tag_name ASC
            """,
            tags, start, end_bucket, TAG_OP_MODE,
        )
        sessions = await conn.fetch(
            """
            SELECT id, well_id, started_at, COALESCE(ended_at, $2) AS ended_at
            FROM ingestion_sessions
            WHERE started_at < $2 AND COALESCE(ended_at, $2) > $1
            ORDER BY started_at ASC
            """,
            start, now,
        )

        def session_at(stamp: datetime):
            for session in sessions:
                if session["started_at"] <= stamp <= session["ended_at"]:
                    return session["id"], session["well_id"]
            return None, None

        by_bucket = defaultdict(list)
        for row in rows:
            by_bucket[row["bucket"]].append(row)

        tracker = OperationFeatureTracker()
        machine = OperationStateMachine()
        sample_rows = []
        interval_rows = []
        current_operation = None
        interval_start = None
        current_confidence = 0.0
        current_evidence = "{}"
        current_reason = None
        current_session_id = None
        current_well_id = None

        cursor = start
        while cursor <= end_bucket:
            for row in by_bucket.get(cursor, ()):
                if row["value"] is not None and (row["good_count"] is None or row["good_count"] > 0):
                    tracker.add(row["tag_name"], row["value"], cursor)
            features = tracker.features(cursor)
            result = classify_operation(features, machine.state)
            machine.evaluate(result, cursor)
            session_id, well_id = session_at(cursor)
            if current_operation is None:
                current_operation = machine.state
                interval_start = cursor
                current_session_id, current_well_id = session_id, well_id
            elif machine.state != current_operation:
                interval_rows.append((
                    rig_id, current_session_id, current_well_id, current_operation,
                    interval_start, cursor, max(0.0, (cursor - interval_start).total_seconds()),
                    current_confidence, current_evidence, RULE_VERSION,
                ))
                current_operation = machine.state
                interval_start = cursor
                current_session_id, current_well_id = session_id, well_id
            if result["operation"] == machine.state:
                current_confidence = result["confidence"]
                current_evidence = _json({**result["features"], "reason": result["reason"]})
                current_reason = result["reason"]
            sample_rows.append((
                rig_id, session_id, well_id, cursor, machine.state,
                current_confidence, current_evidence, current_reason, RULE_VERSION,
            ))
            cursor += timedelta(minutes=1)

        async with conn.transaction():
            await conn.execute(
                "DELETE FROM rig_operation_samples WHERE rig_id = $1 AND bucket >= $2 AND bucket <= $3",
                rig_id, start, end_bucket,
            )
            await conn.execute(
                "DELETE FROM rig_operation_intervals WHERE rig_id = $1 AND (ended_at IS NULL OR (ended_at > $2 AND started_at <= $3))",
                rig_id, start, end_bucket + timedelta(minutes=1),
            )
            if sample_rows:
                await conn.executemany(
                    """
                    INSERT INTO rig_operation_samples
                        (rig_id, session_id, well_id, bucket, operation, confidence, features, reason, rule_version)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                    ON CONFLICT (rig_id, bucket) DO UPDATE SET
                        session_id = EXCLUDED.session_id,
                        well_id = EXCLUDED.well_id,
                        operation = EXCLUDED.operation,
                        confidence = EXCLUDED.confidence,
                        features = EXCLUDED.features,
                        reason = EXCLUDED.reason,
                        rule_version = EXCLUDED.rule_version,
                        updated_at = NOW()
                    """,
                    sample_rows,
                )
            if interval_rows:
                await conn.executemany(
                    """
                    INSERT INTO rig_operation_intervals
                        (rig_id, session_id, well_id, operation, started_at, ended_at, duration_seconds,
                         confidence, evidence, source, rule_version)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'AUTO', $10)
                    """,
                    interval_rows,
                )
            if current_operation is not None:
                await conn.execute(
                    """
                    INSERT INTO rig_operation_intervals
                        (rig_id, session_id, well_id, operation, started_at, confidence, evidence, source, rule_version)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, 'AUTO', $8)
                    """,
                    rig_id, current_session_id, current_well_id, current_operation,
                    interval_start, current_confidence, current_evidence, RULE_VERSION,
                )
        return {"samples": len(sample_rows), "intervals": len(interval_rows) + (1 if current_operation else 0), "start": start.isoformat(), "end": end_bucket.isoformat()}


async def _backfill_main() -> None:
    import argparse
    import asyncpg
    from .config import Settings

    parser = argparse.ArgumentParser(description="Rig-operation monitor / historical backfill")
    parser.add_argument("--monitor", action="store_true", help="Run the live minute-cadence monitor")
    parser.add_argument("--interval", type=float, default=None, help="Monitor interval in seconds (minimum 15)")
    parser.add_argument("--days", type=float, default=7.0)
    parser.add_argument("--database-url", default=None)
    args = parser.parse_args()
    settings = Settings.from_env()
    if args.database_url:
        pool = await asyncpg.create_pool(args.database_url, min_size=1, max_size=2)
    else:
        pool = await asyncpg.create_pool(
            host=settings.pg_host, port=settings.pg_port, user=settings.pg_user,
            password=settings.pg_password, database=settings.pg_database,
            min_size=1, max_size=2,
        )
    try:
        if args.monitor:
            global POLL_INTERVAL_SECONDS
            if args.interval is not None:
                POLL_INTERVAL_SECONDS = max(15.0, float(args.interval))
            await run_operation_monitor(pool)
        else:
            result = await backfill_operations(pool, days=args.days)
            print(json.dumps(result))
    finally:
        await pool.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(_backfill_main())
