"""Energy dashboard analytics from live telemetry history."""

from __future__ import annotations

import math
from bisect import bisect_right
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

# Diesel lower heating value used to convert litres to energy-dense input.
DIESEL_KWH_PER_LITRE = 10.0
# A running engine is considered on above this active-power output.
GENERATOR_RUN_THRESHOLD_KW = 10.0
MAX_SERIES_POINTS = 700

TOTAL_LOAD_TAG = "GST_General_TotActPowerInUse"
TOTAL_LOAD_FALLBACK_TAG = "PWR_General_ActPowerInUse"
TOTAL_LOAD_PERCENT_TAG = "GST_General_TotActPowerInUsePerc"
GENERATOR_FUEL_UNIT = "L"

RANGES = {
    "1h": timedelta(hours=1),
    "6h": timedelta(hours=6),
    "24h": timedelta(hours=24),
    "3d": timedelta(days=3),
    "all": None,
    "custom": None,
}

GENERATORS = [
    {
        "id": "GS1", "number": 1, "label": "Power Pack 1", "model": "Caterpillar 3512B",
        "power_tag": "GS1_TotActPower", "fuel_tag": "GS1_FuelConsuption",
        "reactive_tag": "GS1_TotReactPower", "current_tag": "GS1_AverageCurrent",
        "status_tag": "GS1_General_StatusCode", "run_hours_tag": "GS1_Engine_RunHours",
        "capacity_tag": "GS1_ActPowerAvailable",
    },
    {
        "id": "GS2", "number": 2, "label": "Power Pack 2", "model": "Caterpillar 3512B",
        "power_tag": "GS2_TotActPower", "fuel_tag": "GS2_FuelConsuption",
        "reactive_tag": "GS2_TotReactPower", "current_tag": "GS2_AverageCurrent",
        "status_tag": "GS2_General_StatusCode", "run_hours_tag": "GS2_Engine_RunHours",
        "capacity_tag": "GS2_ActPowerAvailable",
    },
    {
        "id": "GS3", "number": 3, "label": "Power Pack 3", "model": "Caterpillar 3512B",
        "power_tag": "GS3_TotActPower", "fuel_tag": "GS3_FuelConsuption",
        "reactive_tag": "GS3_TotReactPower", "current_tag": "GS3_AverageCurrent",
        "status_tag": "GS3_General_StatusCode", "run_hours_tag": "GS3_Engine_RunHours",
        "capacity_tag": "GS3_ActPowerAvailable",
    },
    {
        "id": "GS4", "number": 4, "label": "Power Pack 4", "model": "Caterpillar 3512B",
        "power_tag": "GS4_TotActPower", "fuel_tag": "GS4_FuelConsuption",
        "reactive_tag": "GS4_TotReactPower", "current_tag": "GS4_AverageCurrent",
        "status_tag": "GS4_General_StatusCode", "run_hours_tag": "GS4_Engine_RunHours",
        "capacity_tag": "GS4_ActPowerAvailable",
    },
]

OPERATION_MODE_TAG = "DRI_OpMode_StatusCode"
OPERATION_MODES = [
    ("drilling", "Drilling", 1),
    ("trip_in", "Trip In", 2),
    ("trip_out", "Trip Out", 3),
    ("casing", "Casing", 4),
    ("other", "Other", None),
]
POWERPACK_STATUS = {
    0: ("Unknown", False),
    1: ("Running", True),
    2: ("Running + fault", True),
    3: ("Online", True),
    4: ("Online + fault", True),
    5: ("Fault", False),
    6: ("Stopped", False),
    7: ("Emergency stop", False),
}

# Energy consumers are grouped from available electrical measurements.
# Drawworks uses the DSU drive input power (electrical energy drawn from the bus)
# rather than the motor mechanical-power values. DPCR auxiliaries use the brake
# blower drive power; MPCR auxiliaries use the 400V service active power.
CONSUMER_GROUPS = [
    {
        "key": "drawworks", "label": "Drawworks", "icon": "construction",
        "detail": "DWW Motor A + Motor B power",
        "tags": ["DWW_MainMotorA_Motor_Power_Kw", "DWW_MainMotorB_Motor_Power_Kw"],
    },
    {
        "key": "etd", "label": "ETD", "icon": "sync_alt",
        "detail": "Top drive main motor power",
        "tags": ["ETD_MainMotor_Motor_Power_Kw"],
    },
    {
        "key": "mud_pumps", "label": "Mud pumps", "icon": "water_drop",
        "detail": "MP1 + MP2 + MP3 main motor power",
        "tags": ["MP1_MainMotorA_Motor_Power_Kw", "MP2_MainMotorA_Motor_Power_Kw", "MP3_MainMotorA_Motor_Power_Kw"],
    },
]


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.astimezone(timezone.utc).isoformat()


def resolve_window(
    range_key: str,
    earliest: datetime,
    latest: datetime,
    custom_start: datetime | None = None,
    custom_end: datetime | None = None,
) -> tuple[datetime, datetime]:
    """Resolve a named or custom range to [start, end], clipped to telemetry."""
    if range_key not in RANGES:
        raise ValueError("Unknown energy time range.")
    if earliest is None or latest is None or latest <= earliest:
        raise ValueError("No energy telemetry is available yet.")
    if range_key == "custom":
        if custom_start is None or custom_end is None:
            raise ValueError("Custom range requires start_time and end_time.")
        if custom_end <= custom_start:
            raise ValueError("End time must be after start time.")
        start = max(custom_start, earliest)
        end = min(custom_end, latest)
        if start >= end:
            raise ValueError("No energy telemetry is available in the selected custom range.")
        return start, end
    span = RANGES[range_key]
    start = earliest if span is None else max(earliest, latest - span)
    if start >= latest:
        start = earliest
    return start, latest


def parse_custom_time(value, name: str) -> datetime:
    """Parse an ISO-8601 query value as a timezone-aware UTC datetime."""
    if not value:
        raise ValueError(f"{name} is required for a custom range.")
    text = str(value).strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as error:
        raise ValueError(f"Invalid {name} for the custom range.") from error
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def minute_rows_energy(rows: list[dict]) -> float:
    """kWh from minute-averaged kW rows; one row represents one minute."""
    total = 0.0
    for row in rows:
        value = row.get("avg_value")
        if value is None:
            continue
        numeric = float(value)
        if math.isfinite(numeric) and numeric > 0:
            total += numeric / 60.0
    return total


def minute_rows_run_hours(rows: list[dict], threshold_kw: float = GENERATOR_RUN_THRESHOLD_KW) -> float:
    return sum(
        1.0 / 60.0 for row in rows
        if row.get("avg_value") is not None
        and math.isfinite(float(row["avg_value"]))
        and float(row["avg_value"]) > threshold_kw
    )


def build_engine_mode_distribution(
    power_rows: list[dict],
    mode_points: list[tuple[datetime, float]],
    threshold_kw: float = GENERATOR_RUN_THRESHOLD_KW,
) -> tuple[list[dict], float]:
    """Split engine-on minutes by the latest rig operation mode at each minute."""
    points = sorted(mode_points, key=lambda item: item[0])
    counts = {key: 0 for key, _label, _code in OPERATION_MODES}
    index = -1
    for row in power_rows:
        value = row.get("avg_value")
        if value is None or not math.isfinite(float(value)) or float(value) <= threshold_kw:
            continue
        bucket = row.get("bucket")
        while index + 1 < len(points) and points[index + 1][0] <= bucket:
            index += 1
        code = int(round(points[index][1])) if index >= 0 else None
        key = next((key for key, _label, mode_code in OPERATION_MODES if mode_code == code), "other")
        counts[key] += 1
    total_minutes = sum(counts.values())
    distribution = [
        {
            "key": key,
            "label": label,
            "minutes": counts[key],
            "hours": round(counts[key] / 60.0, 2),
            "percent": round(counts[key] / total_minutes * 100.0, 2) if total_minutes else 0.0,
        }
        for key, label, _code in OPERATION_MODES
    ]
    return distribution, round(total_minutes / 60.0, 2)


ENGINE_OPERATION_DEFINITIONS = [
    ("drilling", "Drilling"),
    ("circulating", "Circulating"),
    ("reaming", "Reaming"),
    ("backreaming", "Backreaming"),
    ("tripping_in", "Tripping In"),
    ("tripping_out", "Tripping Out"),
    ("casing", "Casing"),
    ("idle", "InSlip"),
    ("unknown", "Unknown"),
]
_ENGINE_OPERATION_KEYS = {
    "DRILLING": "drilling",
    "CIRCULATING": "circulating",
    "REAMING": "reaming",
    "BACKREAMING": "backreaming",
    "TRIPPING_IN": "tripping_in",
    "TRIPPING_OUT": "tripping_out",
    "CASING": "casing",
    "IDLE": "idle",
    "TRANSITION": "idle",
    "UNKNOWN": "unknown",
}


def build_engine_operation_distribution(
    power_rows: list[dict],
    operation_points: list[tuple[datetime, str]],
    threshold_kw: float = GENERATOR_RUN_THRESHOLD_KW,
) -> tuple[list[dict], float]:
    """Split engine-on minutes using the same classified operation states as reporting."""
    points = sorted(operation_points, key=lambda item: item[0])
    counts = {key: 0 for key, _label in ENGINE_OPERATION_DEFINITIONS}
    index = -1
    for row in power_rows:
        value = row.get("avg_value")
        if value is None or not math.isfinite(float(value)) or float(value) <= threshold_kw:
            continue
        bucket = row.get("bucket")
        while index + 1 < len(points) and points[index + 1][0] <= bucket:
            index += 1
        operation = str(points[index][1]).upper() if index >= 0 else "UNKNOWN"
        key = _ENGINE_OPERATION_KEYS.get(operation, "unknown")
        counts[key] += 1
    total_minutes = sum(counts.values())
    distribution = [
        {
            "key": key,
            "label": label,
            "minutes": counts[key],
            "hours": round(counts[key] / 60.0, 2),
            "percent": round(counts[key] / total_minutes * 100.0, 2) if total_minutes else 0.0,
        }
        for key, label in ENGINE_OPERATION_DEFINITIONS
    ]
    return distribution, round(total_minutes / 60.0, 2)


def build_runtime_intervals(power_rows: list[dict], threshold_kw: float = GENERATOR_RUN_THRESHOLD_KW) -> list[dict]:
    """Return contiguous engine-on intervals from minute power rows."""
    intervals: list[dict] = []
    start = None
    previous = None
    for row in power_rows:
        bucket = row.get("bucket")
        if bucket is None:
            continue
        value = row.get("avg_value")
        is_on = value is not None and math.isfinite(float(value)) and float(value) > threshold_kw
        if start is not None and previous is not None and (bucket - previous).total_seconds() > 90:
            intervals.append({"start": _iso(start), "end": _iso(previous + timedelta(minutes=1))})
            start = bucket if is_on else None
        elif is_on:
            if start is None:
                start = bucket
        elif start is not None:
            intervals.append({"start": _iso(start), "end": _iso(previous + timedelta(minutes=1))})
            start = None
        previous = bucket
    if start is not None and previous is not None:
        intervals.append({"start": _iso(start), "end": _iso(previous + timedelta(minutes=1))})
    return intervals


def downsample_series(rows: list[dict], value_key: str = "avg_value", max_points: int = MAX_SERIES_POINTS) -> list[dict]:
    if len(rows) <= max_points:
        selected = rows
    else:
        chunk = max(1, math.ceil(len(rows) / max_points))
        selected = []
        for start in range(0, len(rows), chunk):
            block = rows[start:start + chunk]
            values = [float(row[value_key]) for row in block if row.get(value_key) is not None]
            if values:
                selected.append({"bucket": block[-1]["bucket"], "avg_value": sum(values) / len(values)})
    return [
        {"time": _iso(row["bucket"]), "value": round(float(row[value_key]), 4)}
        for row in selected if row.get(value_key) is not None
    ]


def _number(value) -> float:
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return 0.0
    return numeric if math.isfinite(numeric) else 0.0


def build_online_count_series(load_rows: list[dict], generator_series: dict[str, list[dict]], threshold_kw: float, hold_seconds: float = 1800.0) -> list[dict]:
    """Count power packs online at each demand bucket, holding the last sample briefly."""
    histories: list[tuple[list[datetime], list[float]]] = []
    for rows in generator_series.values():
        pairs = sorted(
            (row["bucket"], float(row["avg_value"]))
            for row in rows
            if row.get("bucket") is not None and row.get("avg_value") is not None
        )
        if pairs:
            histories.append(([item[0] for item in pairs], [item[1] for item in pairs]))
    output = []
    for load in load_rows:
        stamp = load.get("bucket")
        if stamp is None:
            continue
        count = 0
        for timestamps, values in histories:
            index = bisect_right(timestamps, stamp) - 1
            if index < 0:
                continue
            if (stamp - timestamps[index]).total_seconds() > hold_seconds:
                continue
            if values[index] > threshold_kw:
                count += 1
        output.append({"time": _iso(stamp), "value": count})
    return output


async def build_energy_dashboard(
    conn,
    range_key: str = "24h",
    powerpack: str | None = None,
    custom_start=None,
    custom_end=None,
) -> dict[str, Any]:
    if range_key not in RANGES:
        raise ValueError("Unknown energy time range.")
    if powerpack not in (None, "", *[generator["id"] for generator in GENERATORS]):
        raise ValueError("Unknown power pack.")
    chosen_generator = next((generator for generator in GENERATORS if generator["id"] == powerpack), None)

    bounds = await conn.fetchrow(
        """
        SELECT (SELECT min(time) FROM tag_data WHERE tag_name = $1) AS earliest,
               (SELECT max(time) FROM tag_data WHERE tag_name = $1) AS latest
        """,
        TOTAL_LOAD_TAG,
    )
    earliest, latest = (bounds["earliest"], bounds["latest"]) if bounds else (None, None)
    if earliest is None or latest is None:
        fallback = await conn.fetchrow(
            "SELECT min(time) AS earliest, max(time) AS latest FROM tag_data WHERE tag_name = $1",
            TOTAL_LOAD_FALLBACK_TAG,
        )
        if fallback:
            earliest, latest = fallback["earliest"], fallback["latest"]
    parsed_start = parse_custom_time(custom_start, "start_time") if range_key == "custom" else None
    parsed_end = parse_custom_time(custom_end, "end_time") if range_key == "custom" else None
    start, end = resolve_window(range_key, earliest, latest, parsed_start, parsed_end)
    percent_row = await conn.fetchrow(
        "SELECT value, time FROM tag_data WHERE tag_name = $1 AND time <= $2 ORDER BY time DESC LIMIT 1",
        TOTAL_LOAD_PERCENT_TAG, end,
    )

    generator_power_tags = [generator["power_tag"] for generator in GENERATORS]
    consumer_tags = [tag for group in CONSUMER_GROUPS for tag in group["tags"]]
    fuel_tags = [generator["fuel_tag"] for generator in GENERATORS]
    detail_trend_tags = (
        [chosen_generator["reactive_tag"], chosen_generator["current_tag"]]
        if chosen_generator else []
    )
    power_tags = sorted(set(generator_power_tags + consumer_tags + [TOTAL_LOAD_TAG, TOTAL_LOAD_FALLBACK_TAG] + detail_trend_tags))

    rows = await conn.fetch(
        """
        SELECT tag_name, bucket, avg_value
        FROM telemetry_1m
        WHERE tag_name = ANY($1::text[])
          AND bucket >= date_trunc('minute', $2::timestamptz)
          AND bucket <= $3::timestamptz
        ORDER BY tag_name, bucket
        """,
        power_tags, start, end,
    )
    by_tag: dict[str, list[dict]] = defaultdict(list)
    for row in rows:
        by_tag[row["tag_name"]].append(dict(row))

    fuel_rows = await conn.fetch(
        """
        SELECT t.tag_name,
               COALESCE(
                   (SELECT x.value FROM tag_data x WHERE x.tag_name = t.tag_name AND x.time <= $1 ORDER BY x.time DESC LIMIT 1),
                   (SELECT x.value FROM tag_data x WHERE x.tag_name = t.tag_name AND x.time >= $1 ORDER BY x.time ASC LIMIT 1)
               ) AS start_value,
               COALESCE(
                   (SELECT x.value FROM tag_data x WHERE x.tag_name = t.tag_name AND x.time <= $2 ORDER BY x.time DESC LIMIT 1),
                   (SELECT x.value FROM tag_data x WHERE x.tag_name = t.tag_name AND x.time >= $1 ORDER BY x.time ASC LIMIT 1)
               ) AS end_value
        FROM unnest($3::text[]) AS t(tag_name)
        """,
        start, end, fuel_tags,
    )
    fuel_by_tag = {
        row["tag_name"]: max(0.0, _number(row["end_value"]) - _number(row["start_value"]))
        for row in fuel_rows if row["start_value"] is not None and row["end_value"] is not None
    }

    total_consumed = minute_rows_energy(by_tag.get(TOTAL_LOAD_TAG, []))
    total_load_tag_used = TOTAL_LOAD_TAG
    if not by_tag.get(TOTAL_LOAD_TAG) and by_tag.get(TOTAL_LOAD_FALLBACK_TAG):
        total_consumed = minute_rows_energy(by_tag.get(TOTAL_LOAD_FALLBACK_TAG, []))
        total_load_tag_used = TOTAL_LOAD_FALLBACK_TAG

    load_rows = by_tag.get(total_load_tag_used, [])
    latest_load = load_rows[-1] if load_rows else None
    latest_active_power_kw = (
        round(float(latest_load["avg_value"]), 2)
        if latest_load and latest_load.get("avg_value") is not None
        else None
    )

    window_hours = max(0.0, (end - start).total_seconds() / 3600.0)
    generator_series: dict[str, list[dict]] = {}
    status_rows = await conn.fetch(
        "SELECT tag_name, value FROM tag_current WHERE tag_name = ANY($1::text[])",
        [generator["status_tag"] for generator in GENERATORS],
    )
    status_by_tag = {row["tag_name"]: row["value"] for row in status_rows}
    generators = []
    for generator in GENERATORS:
        power_rows = by_tag.get(generator["power_tag"], [])
        generated_kwh = minute_rows_energy(power_rows)
        running_hours = min(minute_rows_run_hours(power_rows), window_hours)
        values = [float(row["avg_value"]) for row in power_rows if row.get("avg_value") is not None]
        peak_kw = max([max(0.0, value) for value in values], default=0.0)
        fuel_litres = fuel_by_tag.get(generator["fuel_tag"], 0.0)
        efficiency = (generated_kwh / (fuel_litres * DIESEL_KWH_PER_LITRE) * 100.0) if fuel_litres > 0 else None
        generator_series[generator["id"]] = power_rows
        status_raw = status_by_tag.get(generator["status_tag"])
        try:
            status_code = int(round(float(status_raw))) if status_raw is not None else 0
        except (TypeError, ValueError):
            status_code = 0
        status_label, status_online = POWERPACK_STATUS.get(status_code, ("Unknown", False))
        generators.append({
            **generator,
            "status_code": status_code,
            "status_label": status_label,
            "status_online": status_online,
            "running_hours": round(running_hours, 2),
            "generated_kwh": round(generated_kwh, 2),
            "peak_power_kw": round(peak_kw, 2),
            "average_load_kw": round(generated_kwh / running_hours, 2) if running_hours > 0 else None,
            "fuel_litres": round(fuel_litres, 2),
            "efficiency_pct": round(efficiency, 2) if efficiency is not None else None,
            "share_pct": 0.0,
        })

    total_generated = sum(generator["generated_kwh"] for generator in generators)
    total_fuel = sum(generator["fuel_litres"] for generator in generators)
    overall_efficiency = (total_generated / (total_fuel * DIESEL_KWH_PER_LITRE) * 100.0) if total_fuel > 0 else None
    for generator in generators:
        generator["share_pct"] = round(generator["generated_kwh"] / total_generated * 100.0, 2) if total_generated > 0 else 0.0

    consumers = []
    known_sum = 0.0
    for group in CONSUMER_GROUPS:
        kwh = sum(minute_rows_energy(by_tag.get(tag, [])) for tag in group["tags"])
        known_sum += kwh
        consumers.append({
            "key": group["key"], "label": group["label"], "detail": group["detail"],
            "icon": group["icon"], "kwh": round(kwh, 2), "tags": group["tags"],
        })
    unaccounted = max(0.0, total_consumed - known_sum)
    pie_total = known_sum + unaccounted
    for consumer in consumers:
        consumer["pct"] = round(consumer["kwh"] / pie_total * 100.0, 2) if pie_total > 0 else 0.0
    consumers.append({
        "key": "others", "label": "Others", "detail": "Unaccounted / other rig consumers",
        "icon": "more_horiz", "kwh": round(unaccounted, 2), "tags": [],
        "pct": round(unaccounted / pie_total * 100.0, 2) if pie_total > 0 else 0.0,
    })

    duration_hours = window_hours
    data: dict[str, Any] = {
        "range": range_key,
        "start_time": _iso(start),
        "end_time": _iso(end),
        "earliest_available": _iso(earliest),
        "latest_available": _iso(latest),
        "duration_hours": round(duration_hours, 2),
        "total_consumed_kwh": round(total_consumed, 2),
        "total_generated_kwh": round(total_generated, 2),
        "total_diesel_litres": round(total_fuel, 2),
        "overall_efficiency_pct": round(overall_efficiency, 2) if overall_efficiency is not None else None,
        "kwh_per_litre": round(total_generated / total_fuel, 3) if total_fuel > 0 else None,
        "diesel_energy_kwh_per_litre": DIESEL_KWH_PER_LITRE,
        "generator_run_threshold_kw": GENERATOR_RUN_THRESHOLD_KW,
        "average_demand_kw": round(total_consumed / duration_hours, 2) if duration_hours > 0 else None,
        "total_active_power_kw": latest_active_power_kw,
        "total_active_power_kw_time": _iso(latest_load["bucket"]) if latest_load else None,
        "total_load_series": downsample_series(load_rows),
        "powerpacks_online_series": build_online_count_series(
            load_rows, generator_series, GENERATOR_RUN_THRESHOLD_KW
        ),
        "total_load_tag": total_load_tag_used,
        "total_active_power_percent": round(float(percent_row["value"]), 2) if percent_row and percent_row["value"] is not None else None,
        "total_active_power_percent_time": _iso(percent_row["time"]) if percent_row else None,
        "total_active_power_percent_tag": TOTAL_LOAD_PERCENT_TAG,
        "fuel_unit": GENERATOR_FUEL_UNIT,
        "generators": generators,
        "consumers": consumers,
        "pie_total_kwh": round(pie_total, 2),
        "notes": [
            f"Energy = time-weighted integral of 1-minute average active power (kW).",
            f"Diesel energy content assumed {DIESEL_KWH_PER_LITRE:g} kWh per litre.",
            f"A generator is counted as running when its active output exceeds {GENERATOR_RUN_THRESHOLD_KW:g} kW.",
            "Others is energy not accounted for by the measured consumer groups.",
        ],
    }

    if chosen_generator:
        chosen = chosen_generator
        data["powerpack"] = next(generator for generator in generators if generator["id"] == powerpack)
        active_series = downsample_series(generator_series.get(chosen["id"], []))
        data["series"] = active_series
        data["trend_series"] = {
            "active": active_series,
            "reactive": downsample_series(by_tag.get(chosen["reactive_tag"], [])),
            "current": downsample_series(by_tag.get(chosen["current_tag"], [])),
        }

        detail_tags = [
            chosen["power_tag"], chosen["reactive_tag"], chosen["current_tag"],
            chosen["status_tag"], chosen["run_hours_tag"], chosen["capacity_tag"],
        ]
        current_rows = await conn.fetch(
            "SELECT tag_name, value, time FROM tag_current WHERE tag_name = ANY($1::text[])",
            detail_tags,
        )
        current = {row["tag_name"]: row for row in current_rows}
        status_raw = current.get(chosen["status_tag"], {}).get("value")
        status_code = int(round(float(status_raw))) if status_raw is not None else 0
        status_label, status_online = POWERPACK_STATUS.get(status_code, ("Unknown", False))

        def live_value(tag_name):
            row = current.get(tag_name)
            if not row or row.get("value") is None:
                return None
            return round(float(row["value"]), 2)

        observed_times = [row["time"] for row in current_rows if row.get("time") is not None]
        data["live"] = {
            "status_code": status_code,
            "status_label": status_label,
            "status_online": status_online,
            "active_power_kw": live_value(chosen["power_tag"]),
            "reactive_power_kvar": live_value(chosen["reactive_tag"]),
            "current_a": live_value(chosen["current_tag"]),
            "run_hours": live_value(chosen["run_hours_tag"]),
            "capacity_kw": live_value(chosen["capacity_tag"]),
            "observed_at": _iso(max(observed_times)) if observed_times else None,
        }

        start_minute = start.replace(second=0, microsecond=0)
        operation_baseline = await conn.fetchrow(
            "SELECT bucket, operation FROM rig_operation_samples "
            "WHERE rig_id = 'default' AND bucket < $1 ORDER BY bucket DESC LIMIT 1",
            start_minute,
        )
        operation_rows = await conn.fetch(
            "SELECT bucket, operation FROM rig_operation_samples "
            "WHERE rig_id = 'default' AND bucket >= $1 AND bucket <= $2 ORDER BY bucket",
            start_minute, end,
        )
        operation_points = []
        if operation_baseline and operation_baseline["operation"]:
            operation_points.append((operation_baseline["bucket"], operation_baseline["operation"]))
        operation_points.extend((row["bucket"], row["operation"]) for row in operation_rows if row["operation"])
        if operation_points:
            mode_distribution, engine_on_hours = build_engine_operation_distribution(
                generator_series.get(chosen["id"], []), operation_points,
            )
        else:
            baseline = await conn.fetchrow(
                "SELECT time, value FROM tag_data WHERE tag_name = $1 AND time <= $2 ORDER BY time DESC LIMIT 1",
                OPERATION_MODE_TAG, start,
            )
            mode_events = await conn.fetch(
                "SELECT time, value FROM tag_data WHERE tag_name = $1 AND time > $2 AND time <= $3 ORDER BY time",
                OPERATION_MODE_TAG, start, end,
            )
            mode_points = []
            if baseline and baseline["value"] is not None:
                mode_points.append((baseline["time"], float(baseline["value"])))
            mode_points.extend((row["time"], float(row["value"])) for row in mode_events if row["value"] is not None)
            mode_distribution, engine_on_hours = build_engine_mode_distribution(
                generator_series.get(chosen["id"], []), mode_points,
            )
        data["engine_mode_distribution"] = mode_distribution
        data["engine_on_hours"] = engine_on_hours
        data["fleet_runtime"] = [
            {
                "id": generator["id"],
                "label": generator["label"],
                "running_hours": generator["running_hours"],
                "intervals": build_runtime_intervals(generator_series.get(generator["id"], [])),
            }
            for generator in generators
        ]

    return data
