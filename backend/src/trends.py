"""Adaptive long-range trend querying, gated LOCF, and time-weighted statistics.

Conventions shared by every query in this module:

* All ``time_bucket`` calls use the Unix epoch as origin so SQL buckets line up
  exactly with the Python bucket grid (TimescaleDB's default origin is
  2000-01-03, which misaligns steps such as 7 s, 5 h or 2 days).
* "Gap" intervals come from ``ingestion_availability`` (OPC/ingestor outages),
  ``telemetry_gaps`` (messages the ingestor had to discard) and, for well
  filtered queries, the time outside the well's session windows. Values are
  never carried forward across a gap.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import time
from bisect import bisect_right
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

logger = logging.getLogger("bore.trends")

MUD_FLOW_IN_TOTAL_TAG = "MUD_FLOW_IN_TOTAL"
MUD_FLOW_IN_SOURCE_TAGS = (
    "MP1_General_InletFlow",
    "MP2_General_InletFlow",
    "MP3_General_InletFlow",
)

_OPC_BAD_SEVERITY_MASK = 0x80000000

_TIER_WINDOWS = (
    ("raw", 0, 3600.0),           # <= 1 hour
    ("1m", 60, 259200.0),         # <= 3 days
    ("1h", 3600, 7776000.0),      # <= 90 days
    ("1d", 86400, float("inf")),  # > 90 days
)

_ROLLUP_VIEWS = {
    "1m": ("telemetry_1m", 60),
    "1h": ("telemetry_1h", 3600),
    "1d": ("telemetry_1d", 86400),
}

_BUCKET_ORIGIN_SQL = "TIMESTAMPTZ 'epoch'"

# Raw trend queries above this row count fall back to bucketed raw data
# instead of silently truncating the newest part of the range.
RAW_ROW_LIMIT = 50000
# Statistics: numeric tags use raw rows up to this count (and <= 7 days);
# state tags (boolean/discrete/text) always use raw transitions up to the
# larger limit because rollups lose transition times.
STATS_RAW_NUMERIC_LIMIT = 200000
STATS_RAW_STATE_LIMIT = 2000000

# start_offset of each continuous aggregate refresh policy (migration 014).
# The periodic sweep refreshes everything older than this, so late data
# (spool replays, backfills) always reaches the rollups.
ROLLUP_POLICY_START_OFFSETS = (
    ("telemetry_1m", "7 days"),
    ("telemetry_1h", "30 days"),
    ("telemetry_1d", "90 days"),
)

# When gap intervals overlap, the most specific explanation wins.
_GAP_PRIORITY = {
    "outside_window": 4,
    "ingestor_offline": 3,
    "opc_disconnected": 2,
    "data_lost": 1,
}


def decode_json_value(value: Any) -> Any:
    if not isinstance(value, str):
        return value
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return value


def resolve_bucket_state_value(
    value_kind: str, last_value_json: Any, last_value: Optional[float]
) -> Any:
    """Resolve non-numeric state from CAGG rows, falling back to last_value when value_json is NULL."""
    if last_value_json is not None:
        decoded = decode_json_value(last_value_json)
        if decoded is not None:
            return decoded
    if last_value is None:
        return None
    if value_kind == "boolean":
        return bool(last_value)
    if value_kind == "discrete" and float(last_value).is_integer():
        return int(last_value)
    return last_value


def is_bad_quality(quality_code: Optional[int]) -> bool:
    return quality_code is not None and (quality_code & _OPC_BAD_SEVERITY_MASK) != 0


def gap_status(state: Optional[str]) -> str:
    """Point status used for a gap of the given kind."""
    return "outside_window" if state == "outside_window" else "unreachable"


def merge_offline_intervals(
    raw_intervals: list[tuple[datetime, datetime, str]],
) -> list[tuple[datetime, datetime, str]]:
    """Return sorted, non-overlapping gap intervals.

    Overlaps are split so every instant is labelled with the highest-priority
    gap covering it; adjacent pieces with the same label are coalesced.
    """
    if not raw_intervals:
        return []
    events: list[tuple[datetime, int, str]] = []
    for start, end, state in raw_intervals:
        if end > start:
            events.append((start, 1, state))
            events.append((end, -1, state))
    events.sort(key=lambda item: item[0])

    active: dict[str, int] = {}
    merged: list[tuple[datetime, datetime, str]] = []
    current_state: Optional[str] = None
    current_start: Optional[datetime] = None
    idx = 0
    while idx < len(events):
        ts = events[idx][0]
        while idx < len(events) and events[idx][0] == ts:
            _, delta, state = events[idx]
            active[state] = active.get(state, 0) + delta
            if active[state] <= 0:
                active.pop(state, None)
            idx += 1
        new_state = (
            max(active, key=lambda s: _GAP_PRIORITY.get(s, 0)) if active else None
        )
        if new_state != current_state:
            if current_state is not None and current_start is not None and ts > current_start:
                if merged and merged[-1][2] == current_state and merged[-1][1] == current_start:
                    merged[-1] = (merged[-1][0], ts, current_state)
                else:
                    merged.append((current_start, ts, current_state))
            current_state = new_state
            current_start = ts
    return merged


def offline_state_at(
    ts: datetime,
    offline_intervals: list[tuple[datetime, datetime, str]],
) -> Optional[str]:
    if not offline_intervals:
        return None
    starts = [iv[0] for iv in offline_intervals]
    idx = bisect_right(starts, ts) - 1
    if idx >= 0:
        start, end, state = offline_intervals[idx]
        if start <= ts < end:
            return state
    return None


def interval_overlaps_offline(
    seg_start: datetime,
    seg_end: datetime,
    offline_intervals: list[tuple[datetime, datetime, str]],
) -> list[tuple[datetime, datetime, str]]:
    overlaps: list[tuple[datetime, datetime, str]] = []
    for off_start, off_end, state in offline_intervals:
        if off_end <= seg_start:
            continue
        if off_start >= seg_end:
            break
        overlaps.append((max(seg_start, off_start), min(seg_end, off_end), state))
    return overlaps


def clip_windows(
    windows: list[tuple[datetime, Optional[datetime]]],
    start_time: datetime,
    end_time: datetime,
) -> list[tuple[datetime, datetime]]:
    """Clip session windows to [start_time, end_time) and merge overlaps."""
    clipped = sorted(
        (max(w_start, start_time), min(w_end or end_time, end_time))
        for w_start, w_end in windows
        if w_start < end_time and (w_end is None or w_end > start_time)
    )
    merged: list[tuple[datetime, datetime]] = []
    for w_start, w_end in clipped:
        if w_end <= w_start:
            continue
        if merged and w_start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], w_end))
        else:
            merged.append((w_start, w_end))
    return merged


def window_exclusions(
    windows: list[tuple[datetime, Optional[datetime]]],
    start_time: datetime,
    end_time: datetime,
) -> list[tuple[datetime, datetime, str]]:
    """Intervals of [start_time, end_time) that fall outside every session window."""
    gaps: list[tuple[datetime, datetime, str]] = []
    cursor = start_time
    for w_start, w_end in clip_windows(windows, start_time, end_time):
        if w_start > cursor:
            gaps.append((cursor, w_start, "outside_window"))
        cursor = max(cursor, w_end)
    if cursor < end_time:
        gaps.append((cursor, end_time, "outside_window"))
    return gaps


def choose_resolution(
    start_time: datetime,
    end_time: datetime,
    max_points: int,
    mode: str = "auto",
) -> tuple[str, int]:
    """Select the optimal source tier ('raw', '1m', '1h', '1d') and bucket seconds."""
    span = max((end_time - start_time).total_seconds(), 1.0)
    if mode == "raw" or span <= 3600.0:
        if span <= max_points:
            return "raw", 0
        step = max(1, int(math.ceil(span / max(max_points // 4, 1))))
        return "raw", step

    selected_tier = "1d"
    base_seconds = 86400
    for tier_name, tier_secs, upper_span in _TIER_WINDOWS[1:]:
        if span <= upper_span:
            selected_tier = tier_name
            base_seconds = tier_secs
            break

    target_buckets = max(max_points // 4, 1) if mode in ("auto", "m4") else max_points
    estimated_buckets = span / base_seconds
    if estimated_buckets <= target_buckets:
        return selected_tier, base_seconds
    step = int(math.ceil(span / target_buckets))
    aligned_step = max(
        base_seconds, ((step + base_seconds - 1) // base_seconds) * base_seconds
    )
    return selected_tier, aligned_step


def m4_points(
    b_ts: datetime,
    step: timedelta,
    *,
    first_val: Optional[float],
    min_val: Optional[float],
    max_val: Optional[float],
    last_val: Optional[float],
    avg_val: Optional[float] = None,
    min_time: Optional[datetime] = None,
    max_time: Optional[datetime] = None,
) -> list[tuple[datetime, float]]:
    """Return a bucket's first/min/max/last points in drawing order.

    When the times of the min and max are known (raw buckets, re-bucketed
    rollups) they are placed at those times. Otherwise the min/max order is
    chosen so the drawn path is shortest, which matches the real order for
    the common spike-and-recover / dip-and-recover shapes.
    """
    if first_val is None and min_val is None and max_val is None and last_val is None:
        return [(b_ts, avg_val)] if avg_val is not None else []

    if min_time is not None and max_time is not None:
        lo, hi = b_ts, b_ts + step * 0.98

        def clamp(ts: datetime) -> datetime:
            return min(max(ts, lo), hi)

        ranked: list[tuple[datetime, int, float]] = []
        if first_val is not None:
            ranked.append((b_ts, 0, first_val))
        if min_val is not None:
            ranked.append((clamp(min_time), 1, min_val))
        if max_val is not None:
            ranked.append((clamp(max_time), 1, max_val))
        if last_val is not None:
            ranked.append((b_ts + step * 0.99, 2, last_val))
        ranked.sort(key=lambda item: (item[0], item[1]))
        candidates = [(ts, val) for ts, _, val in ranked]
    else:
        min_first = True
        if None not in (first_val, min_val, max_val, last_val):
            min_first = (
                abs(first_val - min_val) + abs(max_val - last_val)
                <= abs(first_val - max_val) + abs(min_val - last_val)
            )
        middle = [min_val, max_val] if min_first else [max_val, min_val]
        candidates = []
        if first_val is not None:
            candidates.append((b_ts, first_val))
        for fraction, val in zip((0.25, 0.5), middle):
            if val is not None:
                candidates.append((b_ts + step * fraction, val))
        if last_val is not None:
            candidates.append((b_ts + step * 0.75, last_val))

    deduped: list[tuple[datetime, float]] = []
    for ts, val in candidates:
        if not deduped or deduped[-1][1] != val:
            deduped.append((ts, val))
    return deduped


def _gap_point(ts: datetime, tag_name: str, value_kind: str, state: str) -> dict:
    return {
        "time": ts,
        "tag_name": tag_name,
        "value_kind": value_kind,
        "value": None,
        "status": gap_status(state),
        "availability_state": state,
    }


def _break_point(
    ts: datetime, tag_name: str, value_kind: str, held_bad: bool, gap_state: Optional[str]
) -> dict:
    if held_bad:
        return {
            "time": ts,
            "tag_name": tag_name,
            "value_kind": value_kind,
            "value": None,
            "status": "bad_quality",
        }
    return _gap_point(ts, tag_name, value_kind, gap_state)


def apply_gated_locf_to_buckets(
    *,
    tag_name: str,
    value_kind: str,
    bucket_rows_by_ts: dict[datetime, dict],
    start_time: datetime,
    end_time: datetime,
    bucket_seconds: int,
    anchor: Optional[dict],
    offline_intervals: list[tuple[datetime, datetime, str]],
    mode: str = "auto",
    fill_gaps: bool = True,
) -> list[dict]:
    """Expand one tag's buckets into availability-gated LOCF / M4 points."""
    bucket_seconds = max(bucket_seconds, 1)
    step = timedelta(seconds=bucket_seconds)
    output: list[dict] = []

    held_val: Any = None
    held_bad = False

    if anchor is not None:
        if is_bad_quality(anchor.get("quality_code")):
            held_bad = True
        else:
            held_val = anchor.get("value")

    # Emit start_time anchor if the system wasn't offline and we have prior state.
    start_offline = offline_state_at(start_time, offline_intervals)
    if start_offline is not None:
        held_val = None
        output.append(_gap_point(start_time, tag_name, value_kind, start_offline))
    elif held_bad:
        output.append(
            {
                "time": start_time,
                "tag_name": tag_name,
                "value_kind": value_kind,
                "value": None,
                "status": "bad_quality",
            }
        )
    elif held_val is not None and fill_gaps:
        output.append(
            {
                "time": start_time,
                "tag_name": tag_name,
                "value_kind": value_kind,
                "value": held_val,
                "status": "held",
            }
        )

    if not bucket_rows_by_ts and not fill_gaps:
        return output

    # Grid aligned to the epoch, identical to time_bucket(..., origin => epoch).
    aligned_sec = math.floor(start_time.timestamp() / bucket_seconds) * bucket_seconds
    grid_times: set[datetime] = set(bucket_rows_by_ts.keys())
    if fill_gaps:
        t_iter = datetime.fromtimestamp(aligned_sec, tz=timezone.utc)
        while t_iter < end_time:
            if t_iter >= start_time:
                grid_times.add(t_iter)
            t_iter += step
    ordered_times = sorted(t for t in grid_times if start_time <= t < end_time)

    last_emitted_non_numeric: Any = held_val if (start_offline is None and not held_bad) else None
    last_emitted_status: Optional[str] = output[-1]["status"] if output else None

    for b_ts in ordered_times:
        b_end = min(b_ts + step, end_time)
        row = bucket_rows_by_ts.get(b_ts)
        overlaps = interval_overlaps_offline(b_ts, b_end, offline_intervals)
        fully_offline = bool(
            overlaps and overlaps[0][0] <= b_ts and overlaps[0][1] >= b_end
        )

        if row is None:
            if overlaps:
                # Gap covers, starts or ends inside an empty bucket: break carry-forward.
                gap_state = overlaps[0][2]
                status = gap_status(gap_state)
                held_val = None
                if fully_offline:
                    held_bad = False
                last_emitted_non_numeric = None
                if last_emitted_status != status:
                    output.append(_gap_point(overlaps[0][0], tag_name, value_kind, gap_state))
                    last_emitted_status = status
                continue

            if fill_gaps and held_bad and last_emitted_status != "bad_quality":
                output.append(
                    {
                        "time": b_ts,
                        "tag_name": tag_name,
                        "value_kind": value_kind,
                        "value": None,
                        "status": "bad_quality",
                    }
                )
                last_emitted_status = "bad_quality"
            elif fill_gaps and held_val is not None and not held_bad:
                if value_kind == "numeric" or last_emitted_status != "held":
                    output.append(
                        {
                            "time": b_ts,
                            "tag_name": tag_name,
                            "value_kind": value_kind,
                            "value": held_val,
                            "status": "held",
                        }
                    )
                    last_emitted_status = "held"
            continue

        good_count = int(row.get("good_count") or 0)
        bad_count = int(row.get("bad_count") or 0)
        last_q = row.get("last_quality_code")

        if good_count == 0 and bad_count > 0:
            held_val = None
            held_bad = True
            last_emitted_non_numeric = None
            if last_emitted_status != "bad_quality":
                output.append(
                    {
                        "time": b_ts,
                        "tag_name": tag_name,
                        "value_kind": value_kind,
                        "value": None,
                        "status": "bad_quality",
                        "bad_count": bad_count,
                        "quality_code": last_q,
                    }
                )
                last_emitted_status = "bad_quality"
            continue

        if good_count > 0:
            if value_kind != "numeric":
                val = row.get("value")
                held_val = val
                held_bad = is_bad_quality(last_q)
                if fill_gaps or val != last_emitted_non_numeric or last_emitted_status != "good":
                    output.append(
                        {
                            "time": b_ts,
                            "tag_name": tag_name,
                            "value_kind": value_kind,
                            "value": val,
                            "status": "good",
                            "good_count": good_count,
                            "bad_count": bad_count,
                            "sample_count": row.get("sample_count", good_count + bad_count),
                        }
                    )
                    last_emitted_non_numeric = val
                    last_emitted_status = "good"
                if held_bad or overlaps:
                    held_val = None
                    last_emitted_non_numeric = None
                    point = _break_point(
                        b_end, tag_name, value_kind, held_bad, overlaps[0][2] if overlaps else None
                    )
                    output.append(point)
                    last_emitted_status = point["status"]
                continue

            # Numeric tag
            if mode in ("auto", "m4"):
                min_val = row.get("min_value")
                max_val = row.get("max_value")
                avg_val = row.get("avg_value")
                last_val = row.get("last_value")
                for ts, val in m4_points(
                    b_ts,
                    step,
                    first_val=row.get("first_value"),
                    min_val=min_val,
                    max_val=max_val,
                    last_val=last_val,
                    avg_val=avg_val,
                    min_time=row.get("min_time"),
                    max_time=row.get("max_time"),
                ):
                    output.append(
                        {
                            "time": ts,
                            "tag_name": tag_name,
                            "value_kind": value_kind,
                            "value": val,
                            "min_value": min_val,
                            "max_value": max_val,
                            "avg_value": avg_val,
                            "good_count": good_count,
                            "bad_count": bad_count,
                            "sample_count": row.get("sample_count", good_count + bad_count),
                            "status": "good",
                        }
                    )
                held_val = last_val if last_val is not None else avg_val
            else:
                avg_val = row.get("avg_value")
                output.append(
                    {
                        "time": b_ts,
                        "tag_name": tag_name,
                        "value_kind": value_kind,
                        "value": avg_val,
                        "min_value": row.get("min_value"),
                        "max_value": row.get("max_value"),
                        "avg_value": avg_val,
                        "good_count": good_count,
                        "bad_count": bad_count,
                        "sample_count": row.get("sample_count", good_count + bad_count),
                        "status": "good",
                    }
                )
                held_val = row.get("last_value") if row.get("last_value") is not None else avg_val

            held_bad = is_bad_quality(last_q)
            last_emitted_status = "good"
            if held_bad or overlaps:
                held_val = None
                point = _break_point(
                    b_end, tag_name, value_kind, held_bad, overlaps[0][2] if overlaps else None
                )
                output.append(point)
                last_emitted_status = point["status"]

    return output


def compute_gated_locf_stats(
    *,
    tag_name: str,
    value_kind: str,
    events: list[dict],
    anchor: Optional[dict],
    offline_intervals: list[tuple[datetime, datetime, str]],
    start_time: datetime,
    end_time: datetime,
    excluded_intervals: Optional[list[tuple[datetime, datetime, str]]] = None,
) -> dict[str, Any]:
    """Compute time-weighted numeric or state-duration analytics via gated LOCF.

    Events may carry ``min_value``/``max_value``/``first_value`` (from rollup
    buckets) which refine min/max/first beyond the held value. Time inside
    ``excluded_intervals`` (e.g. outside a well's sessions) is not counted at
    all, but events there still update the carried value.
    """
    span_seconds = max((end_time - start_time).total_seconds(), 0.0)
    excluded = merge_offline_intervals(list(excluded_intervals or []))
    events_sorted = sorted(events, key=lambda e: e["time"])
    sample_count = sum(int(e.get("count", 1)) for e in events_sorted)
    if span_seconds == 0.0:
        return {
            "tag_name": tag_name,
            "value_kind": value_kind,
            "total_seconds": 0.0,
            "good_seconds": 0.0,
            "bad_quality_seconds": 0.0,
            "unreachable_seconds": 0.0,
            "unknown_seconds": 0.0,
            "excluded_seconds": 0.0,
            "coverage_pct": 0.0,
            "sample_count": sample_count,
        }

    # Build timeline breakpoints: start_time, end_time, event times, gap boundaries.
    event_map: dict[datetime, dict] = {e["time"]: e for e in events_sorted}
    points: set[datetime] = {start_time, end_time}
    for e in events_sorted:
        if start_time <= e["time"] < end_time:
            points.add(e["time"])
    for intervals in (offline_intervals, excluded):
        for iv_start, iv_end, _ in intervals:
            if start_time < iv_start < end_time:
                points.add(iv_start)
            if start_time < iv_end < end_time:
                points.add(iv_end)
    timeline = sorted(points)

    current_val: Any = None
    current_bad = False
    if anchor is not None:
        if is_bad_quality(anchor.get("quality_code")):
            current_bad = True
        else:
            current_val = anchor.get("value")

    good_seconds = 0.0
    bad_quality_seconds = 0.0
    unreachable_seconds = 0.0
    unknown_seconds = 0.0
    excluded_seconds = 0.0

    # Numeric accumulators
    weighted_sum = 0.0
    min_val: Optional[float] = None
    max_val: Optional[float] = None
    first_val: Optional[float] = None
    last_val: Optional[float] = None

    # State accumulators
    state_durations: dict[str, dict[str, Any]] = {}
    transition_count = 0
    prev_good_state: Any = current_val if (not current_bad and current_val is not None) else None

    for idx in range(len(timeline) - 1):
        seg_start = timeline[idx]
        seg_end = timeline[idx + 1]
        dt = (seg_end - seg_start).total_seconds()
        if dt <= 0:
            continue

        ev = event_map.get(seg_start)
        if ev is not None:
            if is_bad_quality(ev.get("quality_code")):
                current_val = None
                current_bad = True
            else:
                new_val = ev.get("value")
                current_bad = False
                if value_kind != "numeric" and new_val is not None and new_val != prev_good_state:
                    if prev_good_state is not None:
                        transition_count += 1
                    prev_good_state = new_val
                current_val = new_val

        if offline_state_at(seg_start, excluded) is not None:
            excluded_seconds += dt
            continue

        if offline_state_at(seg_start, offline_intervals) is not None:
            unreachable_seconds += dt
            # Outage breaks carry-forward until a fresh sample arrives.
            current_val = None
            current_bad = False
            continue

        if current_bad:
            bad_quality_seconds += dt
            continue

        if current_val is None:
            unknown_seconds += dt
            continue

        good_seconds += dt
        if value_kind == "numeric":
            try:
                num = float(current_val)
            except (TypeError, ValueError):
                continue
            weighted_sum += num * dt
            if first_val is None:
                bucket_first = ev.get("first_value") if ev is not None else None
                first_val = float(bucket_first) if bucket_first is not None else num
            last_val = num
            candidates = [num]
            if ev is not None:
                candidates.extend(
                    float(ev[key])
                    for key in ("min_value", "max_value")
                    if ev.get(key) is not None
                )
            low, high = min(candidates), max(candidates)
            min_val = low if min_val is None else min(min_val, low)
            max_val = high if max_val is None else max(max_val, high)
        else:
            key = json.dumps(current_val, separators=(",", ":"))
            entry = state_durations.get(key)
            if entry is None:
                state_durations[key] = {"value": current_val, "seconds": dt}
            else:
                entry["seconds"] += dt

    # A rollup bucket-end event exactly at end_time carries the true last value
    # of the range (the held value inside the final bucket is its average).
    end_event = event_map.get(end_time)
    if (
        value_kind == "numeric"
        and last_val is not None
        and end_event is not None
        and not is_bad_quality(end_event.get("quality_code"))
        and end_event.get("value") is not None
        and offline_state_at(end_time - timedelta(microseconds=1), offline_intervals) is None
        and offline_state_at(end_time - timedelta(microseconds=1), excluded) is None
    ):
        try:
            last_val = float(end_event["value"])
        except (TypeError, ValueError):
            pass

    total_seconds = max(span_seconds - excluded_seconds, 0.0)
    coverage_pct = round((good_seconds / total_seconds) * 100.0, 2) if total_seconds > 0 else 0.0
    result: dict[str, Any] = {
        "tag_name": tag_name,
        "value_kind": value_kind,
        "total_seconds": round(total_seconds, 3),
        "good_seconds": round(good_seconds, 3),
        "bad_quality_seconds": round(bad_quality_seconds, 3),
        "unreachable_seconds": round(unreachable_seconds, 3),
        "unknown_seconds": round(unknown_seconds, 3),
        "excluded_seconds": round(excluded_seconds, 3),
        "coverage_pct": coverage_pct,
        "sample_count": sample_count,
    }

    if value_kind == "numeric":
        result.update(
            {
                "time_weighted_avg": (weighted_sum / good_seconds) if good_seconds > 0 else None,
                "min": min_val,
                "max": max_val,
                "first": first_val,
                "last": last_val,
                # Change over the range; for counters (e.g. run-hours) this is
                # the amount accumulated.
                "delta": (last_val - first_val)
                if first_val is not None and last_val is not None
                else None,
            }
        )
    else:
        formatted_states = []
        for entry in sorted(state_durations.values(), key=lambda x: x["seconds"], reverse=True):
            secs = entry["seconds"]
            formatted_states.append(
                {
                    "value": entry["value"],
                    "seconds": round(secs, 3),
                    "hours": round(secs / 3600.0, 4),
                    "pct_of_good": round((secs / good_seconds) * 100.0, 2) if good_seconds > 0 else 0.0,
                    "pct_of_total": round((secs / total_seconds) * 100.0, 2) if total_seconds > 0 else 0.0,
                }
            )
        result.update(
            {
                "last_value": prev_good_state,
                "transition_count": transition_count,
                "state_durations": formatted_states,
            }
        )
    return result


async def fetch_availability_offline_intervals(
    conn,
    start_time: datetime,
    end_time: datetime,
) -> list[tuple[datetime, datetime, str]]:
    """Outage and data-loss intervals overlapping [start_time, end_time).

    Errors propagate: silently returning no gaps would make charts carry
    values straight through outages.
    """
    rows = await conn.fetch(
        """
        SELECT state, started_at, COALESCE(ended_at, NOW()) AS ended_at
        FROM ingestion_availability
        WHERE state IN ('opc_disconnected', 'ingestor_offline')
          AND started_at < $2::timestamptz
          AND COALESCE(ended_at, NOW()) > $1::timestamptz
        UNION ALL
        SELECT 'data_lost' AS state, started_at, ended_at
        FROM telemetry_gaps
        WHERE started_at < $2::timestamptz
          AND ended_at > $1::timestamptz
        ORDER BY started_at ASC
        """,
        start_time,
        end_time,
    )
    clipped = [
        (max(r["started_at"], start_time), min(r["ended_at"], end_time), r["state"])
        for r in rows
        if r["ended_at"] > r["started_at"]
    ]
    return merge_offline_intervals(clipped)


async def fetch_pre_window_anchors(
    conn,
    tag_list: list[str],
    start_time: datetime,
    lookback: Optional[timedelta] = None,
) -> dict[str, dict]:
    """Latest sample before start_time per tag.

    ``lookback`` bounds the search so tags with no recent data do not scan
    back through every compressed chunk. Tier 1/2 tags are re-logged by the
    heartbeat at least every few minutes while collection runs, so a bound of
    several heartbeat periods never misses a valid anchor.
    """
    bound_sql = "AND time >= $3::timestamptz" if lookback is not None else ""
    params: list[Any] = [tag_list, start_time]
    if lookback is not None:
        params.append(start_time - lookback)
    rows = await conn.fetch(
        f"""
        SELECT a.tag_name,
               a.time,
               COALESCE(a.value_json, to_jsonb(a.value)) AS value,
               a.quality_code
        FROM unnest($1::text[]) AS req(tag_name)
        CROSS JOIN LATERAL (
            SELECT tag_name, time, value, value_json, quality_code
            FROM tag_data
            WHERE tag_name = req.tag_name
              AND time < $2::timestamptz
              {bound_sql}
            ORDER BY time DESC
            LIMIT 1
        ) a
        """,
        *params,
    )
    return {
        r["tag_name"]: {
            "time": r["time"],
            "value": decode_json_value(r["value"]),
            "quality_code": r["quality_code"],
        }
        for r in rows
    }


async def _fetch_tag_kinds(conn, tag_list: list[str]) -> dict[str, str]:
    rows = await conn.fetch(
        "SELECT tag_name, COALESCE(value_kind, 'numeric') AS value_kind FROM opc_tags WHERE tag_name = ANY($1::text[])",
        tag_list,
    )
    kinds = {r["tag_name"]: r["value_kind"] for r in rows}
    for tag in tag_list:
        kinds.setdefault(tag, "numeric")
    return kinds


def _raw_points_for_tag(
    *,
    tag: str,
    kind: str,
    tag_events: list[dict],
    anchor: Optional[dict],
    offline_intervals: list[tuple[datetime, datetime, str]],
    start_time: datetime,
    end_time: datetime,
    include_quality_bad: bool,
) -> list[dict]:
    data: list[dict] = []
    start_off = offline_state_at(start_time, offline_intervals)
    held_val = None
    held_bad = False
    if anchor is not None:
        if is_bad_quality(anchor.get("quality_code")):
            held_bad = True
        else:
            held_val = anchor.get("value")

    if start_off is not None:
        data.append(_gap_point(start_time, tag, kind, start_off))
    elif held_bad:
        data.append(
            {
                "time": start_time,
                "tag_name": tag,
                "value_kind": kind,
                "value": None,
                "status": "bad_quality",
            }
        )
    elif held_val is not None:
        data.append(
            {
                "time": start_time,
                "tag_name": tag,
                "value_kind": kind,
                "value": held_val,
                "status": "held",
            }
        )

    prev_ts = start_time
    last_had_good = held_val is not None and not held_bad and start_off is None
    for ev in tag_events:
        ev_ts = ev["time"]
        for off_start, _, off_state in interval_overlaps_offline(
            prev_ts, ev_ts, offline_intervals
        ):
            if last_had_good:
                data.append(_gap_point(off_start, tag, kind, off_state))
                last_had_good = False
        q_code = ev["quality_code"]
        if is_bad_quality(q_code):
            if include_quality_bad or last_had_good:
                data.append(
                    {
                        "time": ev_ts,
                        "tag_name": tag,
                        "value_kind": kind,
                        "value": None,
                        "quality_code": q_code,
                        "status": "bad_quality",
                    }
                )
            last_had_good = False
        else:
            data.append(
                {
                    "time": ev_ts,
                    "tag_name": tag,
                    "value_kind": kind,
                    "value": ev["value"],
                    "quality_code": q_code,
                    "status": "good",
                }
            )
            last_had_good = True
        prev_ts = ev_ts

    for off_start, _, off_state in interval_overlaps_offline(
        prev_ts, end_time, offline_intervals
    ):
        if last_had_good:
            data.append(_gap_point(off_start, tag, kind, off_state))
            last_had_good = False
    return data


_GOOD_FILTER = "(d.quality_code IS NULL OR (d.quality_code & 2147483648) = 0)"


async def _query_trend_range(
    conn,
    *,
    tag_list: list[str],
    tag_kinds: dict[str, str],
    start_time: datetime,
    end_time: datetime,
    tier: str,
    step_seconds: int,
    anchors: dict[str, dict],
    offline_intervals: list[tuple[datetime, datetime, str]],
    max_points: int,
    mode: str,
    fill_gaps: bool,
    include_quality_bad: bool,
) -> tuple[list[dict], str, int, bool]:
    """Trend points for one contiguous range. Returns (points, tier, step, fell_back)."""
    fell_back = False
    if tier == "raw" and step_seconds == 0:
        rows = await conn.fetch(
            f"""
            SELECT d.time, d.tag_name,
                   COALESCE(d.value_json, to_jsonb(d.value)) AS value,
                   d.quality_code
            FROM tag_data d
            WHERE d.tag_name = ANY($1::text[])
              AND d.time >= $2::timestamptz
              AND d.time < $3::timestamptz
            ORDER BY d.time ASC, d.tag_name ASC
            LIMIT {RAW_ROW_LIMIT + 1}
            """,
            tag_list,
            start_time,
            end_time,
        )
        if len(rows) <= RAW_ROW_LIMIT:
            rows_by_tag: dict[str, list[dict]] = {tag: [] for tag in tag_list}
            for r in rows:
                rows_by_tag.setdefault(r["tag_name"], []).append(
                    {
                        "time": r["time"],
                        "value": decode_json_value(r["value"]),
                        "quality_code": r["quality_code"],
                    }
                )
            data: list[dict] = []
            for tag in tag_list:
                data.extend(
                    _raw_points_for_tag(
                        tag=tag,
                        kind=tag_kinds.get(tag, "numeric"),
                        tag_events=rows_by_tag.get(tag, []),
                        anchor=anchors.get(tag),
                        offline_intervals=offline_intervals,
                        start_time=start_time,
                        end_time=end_time,
                        include_quality_bad=include_quality_bad,
                    )
                )
            return data, "raw", 0, False
        # Too many raw rows for one response: bucket instead of truncating.
        span = max((end_time - start_time).total_seconds(), 1.0)
        step_seconds = max(1, int(math.ceil(span / max(max_points // 4, 1))))
        fell_back = True

    params: list[Any] = [tag_list, start_time, end_time]
    if tier == "raw":
        params.append(int(step_seconds))
        rows = await conn.fetch(
            f"""
            SELECT time_bucket(make_interval(secs => $4), d.time, {_BUCKET_ORIGIN_SQL}) AS time,
                   d.tag_name,
                   avg(d.value) FILTER (WHERE {_GOOD_FILTER}) AS avg_value,
                   min(d.value) FILTER (WHERE {_GOOD_FILTER}) AS min_value,
                   max(d.value) FILTER (WHERE {_GOOD_FILTER}) AS max_value,
                   first(d.value, d.time) FILTER (WHERE {_GOOD_FILTER}) AS first_value,
                   last(d.value, d.time) FILTER (WHERE {_GOOD_FILTER}) AS last_value,
                   first(d.time, d.value) FILTER (WHERE {_GOOD_FILTER} AND d.value IS NOT NULL) AS min_time,
                   last(d.time, d.value) FILTER (WHERE {_GOOD_FILTER} AND d.value IS NOT NULL) AS max_time,
                   last(COALESCE(d.value_json, to_jsonb(d.value)), d.time) FILTER (WHERE {_GOOD_FILTER}) AS last_value_json,
                   last(d.quality_code, d.time) AS last_quality_code,
                   count(*) FILTER (WHERE {_GOOD_FILTER})::bigint AS good_count,
                   count(*) FILTER (WHERE NOT {_GOOD_FILTER})::bigint AS bad_count,
                   count(*)::bigint AS sample_count
            FROM tag_data d
            WHERE d.tag_name = ANY($1::text[])
              AND d.time >= $2::timestamptz
              AND d.time < $3::timestamptz
            GROUP BY 1, d.tag_name
            ORDER BY 1 ASC, d.tag_name ASC
            """,
            *params,
        )
    else:
        view, base_seconds = _ROLLUP_VIEWS[tier]
        if step_seconds <= base_seconds:
            rows = await conn.fetch(
                f"""
                SELECT a.bucket AS time,
                       a.tag_name,
                       a.avg_value,
                       a.min_value,
                       a.max_value,
                       a.first_value,
                       a.last_value,
                       a.last_value_json,
                       a.last_quality_code,
                       a.good_count,
                       a.bad_count,
                       a.sample_count
                FROM {view} a
                WHERE a.tag_name = ANY($1::text[])
                  AND a.bucket >= $2::timestamptz
                  AND a.bucket < $3::timestamptz
                ORDER BY a.bucket ASC, a.tag_name ASC
                """,
                *params,
            )
        else:
            params.append(int(step_seconds))
            rows = await conn.fetch(
                f"""
                SELECT time_bucket(make_interval(secs => $4), a.bucket, {_BUCKET_ORIGIN_SQL}) AS time,
                       a.tag_name,
                       SUM(a.avg_value * a.good_count) / NULLIF(SUM(a.good_count), 0) AS avg_value,
                       min(a.min_value) AS min_value,
                       max(a.max_value) AS max_value,
                       first(a.first_value, a.bucket) FILTER (WHERE a.good_count > 0) AS first_value,
                       last(a.last_value, a.bucket) FILTER (WHERE a.good_count > 0) AS last_value,
                       first(a.bucket, a.min_value) FILTER (WHERE a.min_value IS NOT NULL) AS min_time,
                       last(a.bucket, a.max_value) FILTER (WHERE a.max_value IS NOT NULL) AS max_time,
                       last(a.last_value_json, a.bucket) FILTER (WHERE a.good_count > 0) AS last_value_json,
                       last(a.last_quality_code, a.bucket) AS last_quality_code,
                       SUM(a.good_count)::bigint AS good_count,
                       SUM(a.bad_count)::bigint AS bad_count,
                       SUM(a.sample_count)::bigint AS sample_count
                FROM {view} a
                WHERE a.tag_name = ANY($1::text[])
                  AND a.bucket >= $2::timestamptz
                  AND a.bucket < $3::timestamptz
                GROUP BY 1, a.tag_name
                ORDER BY 1 ASC, a.tag_name ASC
                """,
                *params,
            )

    buckets_by_tag: dict[str, dict[datetime, dict]] = {tag: {} for tag in tag_list}
    for r in rows:
        item = dict(r)
        kind = tag_kinds.get(item["tag_name"], "numeric")
        if kind == "numeric":
            item["value"] = item["avg_value"]
        else:
            item["value"] = resolve_bucket_state_value(
                kind,
                item.get("last_value_json"),
                item.get("last_value"),
            )
        buckets_by_tag.setdefault(item["tag_name"], {})[item["time"]] = item

    points: list[dict] = []
    for tag in tag_list:
        points.extend(
            apply_gated_locf_to_buckets(
                tag_name=tag,
                value_kind=tag_kinds.get(tag, "numeric"),
                bucket_rows_by_ts=buckets_by_tag.get(tag, {}),
                start_time=start_time,
                end_time=end_time,
                bucket_seconds=max(step_seconds, 1),
                anchor=anchors.get(tag),
                offline_intervals=offline_intervals,
                mode=mode,
                fill_gaps=fill_gaps,
            )
        )
    return points, tier, step_seconds, fell_back


def _serialize_intervals(intervals: list[tuple[datetime, datetime, str]]) -> list[dict]:
    return [{"start": s.isoformat(), "end": e.isoformat(), "state": st} for s, e, st in intervals]


def _sum_mud_flow_points(points_by_source: dict[str, list[dict]]) -> list[dict]:
    """Sum asynchronous pump-flow points into one derived series.

    Each source keeps its latest numeric value forward until its next sample,
    so MP1/MP2/MP3 recorded at different timestamps still combine correctly.
    A pump without a sample contributes zero.
    """
    state: dict[str, Optional[float]] = {}
    events: list[tuple[datetime, int, dict]] = []
    for order, source_tag in enumerate(MUD_FLOW_IN_SOURCE_TAGS):
        for point in points_by_source.get(source_tag, []):
            events.append((point["time"], order, point))
    events.sort(key=lambda event: (event[0], event[1]))
    output: list[dict] = []
    index = 0
    while index < len(events):
        timestamp = events[index][0]
        while index < len(events) and events[index][0] == timestamp:
            _, _, point = events[index]
            value = point.get("value")
            try:
                numeric = float(value) if value is not None and point.get("value_kind", "numeric") == "numeric" else None
            except (TypeError, ValueError):
                numeric = None
            if numeric is not None and math.isfinite(numeric):
                state[point["tag_name"]] = numeric
            else:
                state[point["tag_name"]] = None
            index += 1
        active_values = [value for value in state.values() if value is not None]
        if active_values:
            output.append({
                "time": timestamp,
                "tag_name": MUD_FLOW_IN_TOTAL_TAG,
                "value_kind": "numeric",
                "value": sum(active_values),
                "status": "good",
            })
    return output


async def query_adaptive_trends(
    conn,
    *,
    tag_list: list[str],
    start_time: datetime,
    end_time: datetime,
    max_points: int = 1200,
    mode: str = "auto",
    fill_gaps: bool = True,
    include_quality_bad: bool = False,
    window_clauses: Optional[list[tuple[datetime, Optional[datetime]]]] = None,
    anchor_lookback: Optional[timedelta] = None,
) -> dict[str, Any]:
    """Query adaptive historical trends with availability gating and pre-window anchors.

    With ``window_clauses`` (well/session filters) each window is queried
    separately with its own anchor, using one resolution for the whole range,
    and the time between windows is reported as ``outside_window``.
    """
    requested_tags = list(dict.fromkeys(tag_list))
    derived_mud_flow = MUD_FLOW_IN_TOTAL_TAG in requested_tags
    query_tags = [tag for tag in requested_tags if tag != MUD_FLOW_IN_TOTAL_TAG]
    if derived_mud_flow:
        for source_tag in MUD_FLOW_IN_SOURCE_TAGS:
            if source_tag not in query_tags:
                query_tags.append(source_tag)
    tag_list = query_tags
    tier, step_seconds = choose_resolution(start_time, end_time, max_points, mode=mode)
    offline_intervals = await fetch_availability_offline_intervals(conn, start_time, end_time)
    tag_kinds = await _fetch_tag_kinds(conn, tag_list)

    if window_clauses:
        ranges = clip_windows(window_clauses, start_time, end_time)
        exclusions = window_exclusions(window_clauses, start_time, end_time)
    else:
        ranges = [(start_time, end_time)]
        exclusions = []

    points: list[dict] = []
    used_tier, used_step, fell_back = tier, step_seconds, False
    for r_start, r_end in ranges:
        anchors = await fetch_pre_window_anchors(conn, tag_list, r_start, anchor_lookback)
        part, part_tier, part_step, part_fell_back = await _query_trend_range(
            conn,
            tag_list=tag_list,
            tag_kinds=tag_kinds,
            start_time=r_start,
            end_time=r_end,
            tier=tier,
            step_seconds=step_seconds,
            anchors=anchors,
            offline_intervals=offline_intervals,
            max_points=max_points,
            mode=mode,
            fill_gaps=fill_gaps,
            include_quality_bad=include_quality_bad,
        )
        points.extend(part)
        if part_fell_back:
            used_tier, used_step, fell_back = part_tier, part_step, True

    for ex_start, _ex_end, state in exclusions:
        for tag in tag_list:
            points.append(_gap_point(ex_start, tag, tag_kinds.get(tag, "numeric"), state))

    if derived_mud_flow:
        requested_set = set(requested_tags)
        points_by_source = {
            source_tag: [point for point in points if point.get("tag_name") == source_tag]
            for source_tag in MUD_FLOW_IN_SOURCE_TAGS
        }
        points = [point for point in points if point.get("tag_name") in requested_set]
        points.extend(_sum_mud_flow_points(points_by_source))
    points.sort(key=lambda item: (item["time"], item["tag_name"]))
    result = {
        "resolution": used_tier,
        "bucket_seconds": used_step,
        "mode": mode,
        "offline_intervals": _serialize_intervals(
            merge_offline_intervals(offline_intervals + exclusions)
        ),
        "count": len(points),
        "data": points,
    }
    if fell_back:
        result["fallback"] = "raw_row_limit"
    return result


async def _fetch_raw_events(
    conn, tags: list[str], start_time: datetime, end_time: datetime
) -> dict[str, list[dict]]:
    rows = await conn.fetch(
        """
        SELECT time, tag_name,
               COALESCE(value_json, to_jsonb(value)) AS value,
               quality_code
        FROM tag_data
        WHERE tag_name = ANY($1::text[])
          AND time >= $2::timestamptz
          AND time < $3::timestamptz
        ORDER BY time ASC
        """,
        tags,
        start_time,
        end_time,
    )
    events: dict[str, list[dict]] = {tag: [] for tag in tags}
    for r in rows:
        events.setdefault(r["tag_name"], []).append(
            {
                "time": r["time"],
                "value": decode_json_value(r["value"]),
                "quality_code": r["quality_code"],
            }
        )
    return events


async def _count_raw(conn, tags: list[str], start_time: datetime, end_time: datetime) -> int:
    return await conn.fetchval(
        """
        SELECT COUNT(*)
        FROM tag_data
        WHERE tag_name = ANY($1::text[])
          AND time >= $2::timestamptz
          AND time < $3::timestamptz
        """,
        tags,
        start_time,
        end_time,
    )


def rollup_rows_to_events(
    rows, tags: list[str], tag_kinds: dict[str, str], bucket_seconds: int
) -> dict[str, list[dict]]:
    """Events reconstructed from rollup buckets for statistics.

    Numeric: the bucket average holds inside the bucket (approximation), the
    bucket's last value holds after it until the next bucket (exact under
    LOCF), and the bucket min/max/first feed the extremes exactly. Rows must
    be ordered by tag, then bucket.
    """
    width = timedelta(seconds=bucket_seconds)
    events: dict[str, list[dict]] = {tag: [] for tag in tags}
    for r in rows:
        tag = r["tag_name"]
        kind = tag_kinds.get(tag, "numeric")
        good = int(r["good_count"] or 0)
        bad = int(r["bad_count"] or 0)
        if good == 0:
            events.setdefault(tag, []).append(
                {
                    "time": r["time"],
                    "value": None,
                    "quality_code": r["last_quality_code"] or _OPC_BAD_SEVERITY_MASK,
                    "count": bad,
                }
            )
            continue
        ends_bad = is_bad_quality(r["last_quality_code"])
        if kind == "numeric":
            events.setdefault(tag, []).append(
                {
                    "time": r["time"],
                    "value": r["avg_value"],
                    "quality_code": 0,
                    "min_value": r["min_value"],
                    "max_value": r["max_value"],
                    "first_value": r["first_value"],
                    "count": good + bad,
                }
            )
            # Appended before the next bucket's start event, so when buckets
            # are adjacent the next bucket's event (same timestamp) wins.
            events[tag].append(
                {
                    "time": r["time"] + width,
                    "value": None if ends_bad else r["last_value"],
                    "quality_code": r["last_quality_code"] if ends_bad else 0,
                    "count": 0,
                }
            )
        else:
            events.setdefault(tag, []).append(
                {
                    "time": r["time"],
                    "value": None
                    if ends_bad
                    else resolve_bucket_state_value(kind, r["last_value_json"], r["last_value"]),
                    "quality_code": r["last_quality_code"] if ends_bad else 0,
                    "count": good + bad,
                }
            )
    return events


async def _fetch_rollup_events(
    conn,
    tags: list[str],
    tag_kinds: dict[str, str],
    start_time: datetime,
    end_time: datetime,
    view: str,
    bucket_seconds: int,
) -> dict[str, list[dict]]:
    rows = await conn.fetch(
        f"""
        SELECT a.bucket AS time, a.tag_name,
               a.avg_value, a.min_value, a.max_value, a.first_value,
               a.last_value, a.last_value_json, a.last_quality_code,
               a.good_count, a.bad_count
        FROM {view} a
        WHERE a.tag_name = ANY($1::text[])
          AND a.bucket >= $2::timestamptz
          AND a.bucket < $3::timestamptz
        ORDER BY a.tag_name ASC, a.bucket ASC
        """,
        tags,
        start_time,
        end_time,
    )
    return rollup_rows_to_events(rows, tags, tag_kinds, bucket_seconds)


async def query_history_stats(
    conn,
    *,
    tag_list: list[str],
    start_time: datetime,
    end_time: datetime,
    window_clauses: Optional[list[tuple[datetime, Optional[datetime]]]] = None,
    anchor_lookback: Optional[timedelta] = None,
) -> dict[str, Any]:
    """Compute time-weighted numeric and state-duration statistics over [start_time, end_time]."""
    offline_intervals = await fetch_availability_offline_intervals(conn, start_time, end_time)
    excluded = (
        window_exclusions(window_clauses, start_time, end_time) if window_clauses else []
    )
    anchors = await fetch_pre_window_anchors(conn, tag_list, start_time, anchor_lookback)
    tag_kinds = await _fetch_tag_kinds(conn, tag_list)

    span_seconds = (end_time - start_time).total_seconds()
    rollup_view, rollup_seconds = (
        ("telemetry_1m", 60) if span_seconds <= 30 * 86400 else ("telemetry_1h", 3600)
    )
    numeric_tags = [t for t in tag_list if tag_kinds.get(t) == "numeric"]
    state_tags = [t for t in tag_list if tag_kinds.get(t) != "numeric"]

    events_by_tag: dict[str, list[dict]] = {tag: [] for tag in tag_list}
    source_by_tag: dict[str, str] = {}

    if state_tags:
        # Rollups keep only the last state per bucket, which shifts every
        # transition by up to a bucket. State tags store only transitions plus
        # heartbeats, so raw rows stay small even for long ranges.
        if await _count_raw(conn, state_tags, start_time, end_time) <= STATS_RAW_STATE_LIMIT:
            events_by_tag.update(await _fetch_raw_events(conn, state_tags, start_time, end_time))
            source_by_tag.update({t: "raw" for t in state_tags})
        else:
            events_by_tag.update(
                await _fetch_rollup_events(
                    conn, state_tags, tag_kinds, start_time, end_time, rollup_view, rollup_seconds
                )
            )
            source_by_tag.update({t: rollup_view for t in state_tags})

    if numeric_tags:
        use_raw = span_seconds <= 7 * 86400 and (
            await _count_raw(conn, numeric_tags, start_time, end_time) <= STATS_RAW_NUMERIC_LIMIT
        )
        if use_raw:
            events_by_tag.update(await _fetch_raw_events(conn, numeric_tags, start_time, end_time))
            source_by_tag.update({t: "raw" for t in numeric_tags})
        else:
            events_by_tag.update(
                await _fetch_rollup_events(
                    conn, numeric_tags, tag_kinds, start_time, end_time, rollup_view, rollup_seconds
                )
            )
            source_by_tag.update({t: rollup_view for t in numeric_tags})

    stats = []
    for tag in tag_list:
        item = compute_gated_locf_stats(
            tag_name=tag,
            value_kind=tag_kinds.get(tag, "numeric"),
            events=events_by_tag.get(tag, []),
            anchor=anchors.get(tag),
            offline_intervals=offline_intervals,
            start_time=start_time,
            end_time=end_time,
            excluded_intervals=excluded,
        )
        item["source"] = source_by_tag.get(tag, "raw")
        item["approximate"] = item["source"] != "raw"
        stats.append(item)

    sources = set(source_by_tag.values()) or {"raw"}
    return {
        "source": sources.pop() if len(sources) == 1 else "mixed",
        "offline_intervals": _serialize_intervals(
            merge_offline_intervals(offline_intervals + excluded)
        ),
        "data": stats,
    }


async def sweep_rollups(pool) -> None:
    """Refresh the retained rollup history older than each policy window.

    Continuous aggregate policies only process invalidations inside their own
    window, so rows that arrive late (spool replay after a long outage,
    backfills) or history that predates a view's creation would otherwise
    never be materialized. Refreshing a range with no invalidations is cheap.

    Never refresh before the oldest retained raw chunk. TimescaleDB drops raw
    chunks by retention while rollups are kept for longer; refreshing a window
    whose raw source is gone would delete those older materialized rollup rows.
    """
    for view, policy_offset in ROLLUP_POLICY_START_OFFSETS:
        started = time.monotonic()
        try:
            async with pool.acquire() as conn:
                raw_start = await conn.fetchval(
                    "SELECT MIN(range_start) FROM timescaledb_information.chunks "
                    "WHERE hypertable_name = 'tag_data'"
                )
                if raw_start is None:
                    logger.info("Rollup sweep skipped %s: no retained raw chunks", view)
                    continue
                # Refreshes can legitimately exceed the API statement timeout.
                await conn.execute("SET statement_timeout = 0")
                try:
                    boundary = await conn.fetchval(
                        f"SELECT NOW() - INTERVAL '{policy_offset}'"
                    )
                    if boundary is None or raw_start >= boundary:
                        logger.debug(
                            "Rollup sweep skipped %s: oldest raw chunk is already within policy window",
                            view,
                        )
                        continue
                    await conn.execute(
                        "CALL refresh_continuous_aggregate($1::regclass, $2::timestamptz, $3::timestamptz)",
                        view,
                        raw_start,
                        boundary,
                    )
                finally:
                    await conn.execute("RESET statement_timeout")
            elapsed = time.monotonic() - started
            log = logger.info if elapsed > 5 else logger.debug
            log("Rollup sweep refreshed %s history in %.1fs", view, elapsed)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Rollup sweep failed for %s", view)
