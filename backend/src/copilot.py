"""Validated data-copilot planning and Timescale queries for the dashboard."""
from __future__ import annotations

import math
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

# The dashboard's timezone for "today". Timestamps in TimescaleDB stay UTC.
LOCAL_TZ = timezone(timedelta(hours=5, minutes=30))

# Only these metric definitions can be resolved by the data tool. User text is
# never used as a table, column, tag or SQL fragment.
METRICS: dict[str, dict[str, Any]] = {
    "BIT_DEPTH": {"label": "Bit Depth", "aliases": ["bit depth", "actual bit depth", "bit position"], "tag": "DRI_Tracking_ActualBitDepth", "unit": "m", "color": "#65C7EB"},
    "WELL_DEPTH": {"label": "Well Depth", "aliases": ["well depth", "total depth", "total bit depth", "hole depth"], "tag": "DRI_Tracking_TotalBitDepth", "unit": "m", "color": "#7AA2F7"},
    "SPP": {"label": "Standpipe Pressure", "aliases": ["spp", "standpipe pressure", "stand pipe pressure", "standpipe"], "tag": "DRI_SPP_ActPressure", "unit": "bar", "color": "#89D4A8"},
    "CASING_PRESSURE": {"label": "Casing Pressure", "aliases": ["casing pressure"], "tag": "DRI_Casing_ActPressure", "unit": "bar", "color": "#5EEAD4"},
    "TOP_DRIVE_TORQUE": {"label": "Top Drive Torque", "aliases": ["top drive torque", "topdrive torque", "tds torque"], "tag": "ETD_Rotation_TorqueAct", "unit": "daN·m", "color": "#F4A261"},
    "TOP_DRIVE_RPM": {"label": "Top Drive RPM", "aliases": ["top drive rpm", "topdrive rpm", "top drive speed", "tds rpm"], "tag": "ETD_Rotation_SpeedAct", "unit": "rpm", "color": "#A78BFA"},
    "TORQUE": {"label": "Rotary Torque", "aliases": ["torque", "rotary torque", "rotary table torque", "torque actual"], "tag": "HRT_Rotation_TorqueAct", "unit": "daN·m", "color": "#F4A261"},
    "ROTARY_RPM": {"label": "Rotary RPM", "aliases": ["rotary rpm", "rotary speed", "rotary table rpm", "rotary table speed"], "tag": "HRT_Rotation_SpeedAct", "unit": "%", "color": "#A78BFA"},
    "DRILL_STRING_TORQUE": {"label": "Drill String Torque", "aliases": ["drill string torque", "drillstring torque", "torque"], "priority": 10, "tag": "DRI_DRString_DRString_ActTorque", "unit": "daN·m", "color": "#F48993"},
    "DRILL_STRING_RPM": {"label": "Drill String RPM", "aliases": ["drill string rpm", "drill string speed", "drillstring rpm", "rpm"], "priority": 10, "tag": "DRI_DRString_DRString_ActSpeed", "unit": "rpm", "color": "#F2C45B"},
    "HOOKLOAD": {"label": "Hookload", "aliases": ["hookload", "hook load", "weight on hook"], "tag": "DRI_Weight_WeightOnHookSmooth", "unit": "t", "color": "#A78BFA"},
    "WOB": {"label": "Weight On Bit", "aliases": ["wob", "weight on bit"], "tag": "DRI_Weight_WeightOnBitSmooth", "unit": "t", "color": "#F48993"},
    "ROP": {"label": "Rate of Penetration", "aliases": ["rop", "rate of penetration", "drilling rate"], "tag": "DRI_ROP", "unit": "m/h", "color": "#F2C45B"},
    "BLOCK_HEIGHT": {"label": "Block Height", "aliases": ["block height", "block position", "dww height", "dww position", "drawworks height", "drawworks position", "drawworks block height"], "tag": "DWW_HookPos_ActTopDriveTipPos", "unit": "mm", "color": "#5EEAD4"},
    "BLOCK_SPEED": {"label": "Block Speed", "aliases": ["block speed", "block velocity", "top drive vertical speed", "dww speed", "drawworks speed", "drawworks block speed"], "tag": "DWW_HookPos_ActTopDriveVertSpeed", "unit": "mm/s", "color": "#2DD4BF"},
    "FLOW_IN": {"label": "Mud Flow In", "aliases": ["mud flow in", "mud pump inlet flow", "inlet flow", "flow in"], "tag": "MUD_FLOW_IN_TOTAL", "tags": ["MP1_General_InletFlow", "MP2_General_InletFlow", "MP3_General_InletFlow"], "unit": "L/min", "color": "#38BDF8"},
    "FLOW_RETURN": {"label": "Mud Return Flow", "aliases": ["mud return flow", "return flow", "flow return"], "tag": "DAS_ReturnFlow_1_RetFlowValue", "unit": "%", "color": "#60A5FA"},
    "PIT_VOLUME": {"label": "Active Pit Volume", "aliases": ["active pit volume", "pit volume", "active mud volume"], "tag": "DAS_GainLoss_MudTankGL_ActiveVolume", "unit": "m³", "color": "#34D399"},
    "PIT_GAIN_LOSS": {"label": "Pit Gain / Loss", "aliases": ["pit gain loss", "pit gain/loss", "gain loss", "pit gain", "pit loss"], "tag": "DAS_GainLoss_MudTankGL_GainLoss", "unit": "m³", "color": "#FBBF24"},
    "PUMP_1_SPEED": {"label": "Pump #1 SPM", "aliases": ["pump #1 speed", "pump 1 speed", "pump1 speed", "pump 1 spm", "mp1 spm"], "tag": "MP1_General_SpeedFdbk_SPM", "unit": "spm", "color": "#65C7EB", "integer": True},
    "PUMP_2_SPEED": {"label": "Pump #2 SPM", "aliases": ["pump #2 speed", "pump 2 speed", "pump2 speed", "pump 2 spm", "mp2 spm"], "tag": "MP2_General_SpeedFdbk_SPM", "unit": "spm", "color": "#38BDF8", "integer": True},
    "SPM": {"label": "Total Pump SPM", "aliases": ["spm", "mud pumps total spm", "total pump speed", "pump speed", "mud pump speed", "strokes per minute", "stroke per minute", "pump total"], "tag": "MPS_General_TotSpm", "unit": "spm", "color": "#65C7EB", "integer": True},
}

_MANUAL_CUE = re.compile(
    r"\b(?:manual|manuals|document|documents|pdf|procedure|instructions?|how\s+(?:do|to|should)|recommend(?:ed|ation)?|safety|specification|maintenance|troubleshoot(?:ing)?|page\s+\d+|p\.\s*\d+)\b",
    re.IGNORECASE,
)
_CHART_CUE = re.compile(r"\b(?:chart|charts|trend|trends|graph|plot|series|history|over\s+time|line)\b", re.IGNORECASE)
_DATA_CUE = re.compile(r"\b(?:chart|trend|graph|plot|average|avg|mean|minimum|maximum|min|max|latest|current|live|today|yesterday|last|past|previous)\b", re.IGNORECASE)
_RANGE_RE = re.compile(
    r"\b(?:(?:last|past|previous|for|over|in)\s+)?(\d+(?:\.\d+)?)\s*"
    r"(s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)\b",
    re.IGNORECASE,
)


def _alias_regex(alias: str) -> re.Pattern:
    return re.compile(r"(?<![a-z0-9])" + re.escape(alias) + r"(?![a-z0-9])", re.IGNORECASE)


def find_metric(question: str) -> Optional[str]:
    text = question.lower()
    matches = []
    for key, metric in METRICS.items():
        for alias in metric["aliases"]:
            if _alias_regex(alias).search(text):
                matches.append((len(alias), metric.get("priority", 0), key))
    if not matches:
        return None
    # Longest phrase wins; generic "torque"/"rpm" prefer drill-string metrics.
    return max(matches)[2]


def _bucket_minutes(span_seconds: float) -> int:
    minutes = span_seconds / 60.0
    if minutes <= 60: return 1
    if minutes <= 360: return 5
    if minutes <= 720: return 10
    if minutes <= 1440: return 15
    if minutes <= 4320: return 30
    if minutes <= 10080: return 60
    return 360


def _range_label(start: datetime, end: datetime, explicit: Optional[str]) -> str:
    if explicit:
        return explicit
    hours = (end - start).total_seconds() / 3600.0
    if hours <= 24 and abs(hours - 24) < 0.01:
        return "Last 24 Hours"
    if hours >= 1 and abs(hours - round(hours)) < 0.01:
        return f"Last {int(round(hours))} Hours"
    return f"{start.astimezone(LOCAL_TZ):%d %b %Y, %H:%M} – {end.astimezone(LOCAL_TZ):%H:%M}"


def parse_time_range(question: str, now: Optional[datetime] = None, default_hours: float = 24.0) -> dict[str, Any]:
    now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    text = question.lower()
    local_now = now.astimezone(LOCAL_TZ)
    explicit = False
    start = now - timedelta(hours=default_hours)
    label = None

    if re.search(r"\btoday(?:'s|s)?\b", text):
        start = local_now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        label = "Today"
        explicit = True
    elif re.search(r"\byesterday(?:'s|s)?\b", text):
        local_start = (local_now - timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        start = local_start.astimezone(timezone.utc)
        now = local_now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        label = "Yesterday"
        explicit = True
    else:
        match = _RANGE_RE.search(text)
        if match:
            amount = float(match.group(1))
            unit = match.group(2).lower()
            if unit.startswith("s"):
                seconds = amount
                unit_label = "Seconds"
            elif unit in ("m", "min", "mins", "minute", "minutes"):
                seconds = amount * 60
                unit_label = "Minutes"
            elif unit.startswith("h"):
                seconds = amount * 3600
                unit_label = "Hours"
            else:
                seconds = amount * 86400
                unit_label = "Days"
            start = now - timedelta(seconds=seconds)
            amount_text = f"{amount:g}"
            display_unit = unit_label[:-1] if amount == 1 and unit_label.endswith("s") else unit_label
            label = f"Last {amount_text} {display_unit}"
            explicit = True
    span = max((now - start).total_seconds(), 1.0)
    return {
        "start": start, "end": now, "label": label or f"Last {int(default_hours)} Hours",
        "explicit": explicit, "bucket_minutes": _bucket_minutes(span),
        "span_seconds": span,
    }


def parse_aggregation(question: str) -> str:
    text = question.lower()
    if re.search(r"\b(?:average|avg|mean)\b", text):
        return "avg"
    if re.search(r"\b(?:maximum|max)\b", text):
        return "max"
    if re.search(r"\b(?:minimum|min)\b", text):
        return "min"
    if re.search(r"\b(?:latest|current|live|right\s+now|now)\b", text):
        return "last"
    return "avg"


def plan_question(question: str, now: Optional[datetime] = None) -> dict[str, Any]:
    question = question.strip()
    metric_key = find_metric(question)
    if not metric_key:
        if _MANUAL_CUE.search(question) or not _DATA_CUE.search(question):
            return {"route": "manual", "question": question}
        return {"route": "unsupported_data", "question": question}

    range_plan = parse_time_range(question, now)
    aggregation = parse_aggregation(question)
    chart_cue = bool(_CHART_CUE.search(question))
    range_cue = bool(range_plan["explicit"])
    aggregation_cue = bool(re.search(r"\b(?:average|avg|mean|maximum|max|minimum|min|latest|current|live|right\s+now|now)\b", question, re.IGNORECASE))

    # A manual/procedure question can mention a metric without asking for data.
    if _MANUAL_CUE.search(question) and not (chart_cue or range_cue or aggregation_cue):
        return {"route": "manual", "question": question}

    if aggregation == "last" and not chart_cue and not range_cue:
        intent = "latest"
    elif chart_cue or (range_cue and not aggregation_cue):
        intent = "trend"
    else:
        intent = "aggregate"

    return {
        "route": "data", "question": question, "metric": metric_key, "intent": intent,
        "aggregation": aggregation, "range": range_plan,
        "options": {"bucket_minutes": range_plan["bucket_minutes"]},
    }


def metric_catalog() -> list[dict[str, Any]]:
    return [
        {"key": key, "label": METRICS[key]["label"], "unit": METRICS[key]["unit"],
         "tag": METRICS[key]["tag"], "tags": METRICS[key].get("tags", [METRICS[key]["tag"]]),
         "aliases": METRICS[key]["aliases"], "integer": bool(METRICS[key].get("integer", False))}
        for key in METRICS
    ]


def _fmt_number(value: Optional[float], digits: int = 2) -> str:
    if value is None or not math.isfinite(float(value)):
        return "—"
    numeric = float(value)
    if abs(numeric) < 0.5 * (10 ** -digits):
        numeric = 0.0
    text = f"{numeric:,.{digits}f}"
    return text.rstrip("0").rstrip(".") if digits > 0 else text


def _format_metric_value(metric: dict[str, Any], value: Optional[float], digits: int = 2) -> str:
    if metric.get("integer"):
        digits = 0
    return _fmt_number(value, digits)


def _round_metric_value(metric: dict[str, Any], value: float) -> float | int:
    numeric = float(value)
    if metric.get("integer"):
        return int(round(numeric))
    return round(numeric, 3)


def _iso_local(value: datetime) -> str:
    return value.astimezone(LOCAL_TZ).strftime("%d %b %Y, %H:%M")


def chart_series(rows: list[Any], metric: dict[str, Any]) -> list[dict[str, Any]]:
    series = []
    for row in rows:
        value = row["value"]
        if value is not None and math.isfinite(float(value)):
            series.append({"time": row["time"].astimezone(timezone.utc).isoformat().replace("+00:00", "Z"), "value": _round_metric_value(metric, float(value))})
    return series


async def query_metric(pool: Any, plan: dict[str, Any]) -> dict[str, Any]:
    """Execute a whitelisted metric query and return answer text plus chart spec."""
    metric_key = plan["metric"]
    metric = METRICS[metric_key]
    rng = plan["range"]
    start, end = rng["start"], rng["end"]
    intent = plan["intent"]
    aggregation = plan["aggregation"]
    tag_values = metric.get("tags") or [metric["tag"]]
    per_bucket = (
        "WITH per_bucket AS ("
        " SELECT bucket, SUM(avg_value)::double precision AS avg_value,"
        " SUM(max_value)::double precision AS max_value,"
        " SUM(min_value)::double precision AS min_value,"
        " SUM(last_value)::double precision AS last_value,"
        " SUM(COALESCE(sample_count, 1))::double precision AS sample_count"
        " FROM telemetry_1m"
        " WHERE tag_name = ANY($1::text[]) AND bucket >= $2 AND bucket < $3"
        "   AND avg_value IS NOT NULL"
        " GROUP BY bucket"
        ") "
    )

    async with pool.acquire() as connection:
        if intent == "latest":
            records = await connection.fetch(
                "SELECT tag_name, value, time FROM tag_current WHERE tag_name = ANY($1::text[])",
                tag_values,
            )
            numeric = [float(row["value"]) for row in records if row.get("value") is not None and isinstance(row["value"], (int, float))]
            value = sum(numeric) if numeric else None
            observed_times = [row["time"] for row in records if row.get("time") is not None]
            observed = max(observed_times) if observed_times else None
            if value is None:
                answer = f"No current {metric['label']} value is available."
                empty = True
            else:
                answer = f"Current {metric['label']}: {_format_metric_value(metric, value, 2)} {metric['unit']}" + (f" (observed {_iso_local(observed)})." if observed else ".")
                empty = False
            return {
                "metric": metric_key, "label": metric["label"], "unit": metric["unit"],
                "intent": intent, "aggregation": aggregation, "answer": answer, "empty": empty,
                "range": {"start": observed.isoformat() if observed else None, "end": observed.isoformat() if observed else None, "label": "Current"},
                "chart": {
                    "type": "number", "title": f"Current {metric['label']}",
                    "value": _round_metric_value(metric, value) if value is not None else None,
                    "display": _format_metric_value(metric, value, 2) if value is not None else "—",
                    "unit": metric["unit"], "color": metric.get("color", "#65C7EB"),
                    "integer": bool(metric.get("integer", False)),
                },
            }

        if intent == "trend":
            bucket = max(1, int(rng["bucket_minutes"]))
            rows = await connection.fetch(
                per_bucket
                + f"SELECT time_bucket(INTERVAL '{bucket} minutes', bucket) AS time,"
                " AVG(avg_value)::double precision AS value,"
                " AVG(sample_count)::double precision AS sample_count"
                " FROM per_bucket GROUP BY 1 ORDER BY 1 ASC",
                tag_values, start, end,
            )
            series = chart_series(rows, metric)
            values = [point["value"] for point in series]
            if values:
                average = sum(values) / len(values)
                answer = (
                    f"{metric['label']} — {rng['label']}. "
                    f"Latest {_format_metric_value(metric, values[-1], 1)} {metric['unit']}, "
                    f"average {_format_metric_value(metric, average, 1)} {metric['unit']}, "
                    f"range {_format_metric_value(metric, min(values), 1)}–{_format_metric_value(metric, max(values), 1)} {metric['unit']} "
                    f"across {len(values)} points."
                )
            else:
                answer = f"No {metric['label']} data was found for {rng['label']}."
            return {
                "metric": metric_key, "label": metric["label"], "unit": metric["unit"],
                "intent": intent, "aggregation": "avg", "answer": answer, "empty": not bool(series),
                "range": {"start": start.isoformat(), "end": end.isoformat(), "label": rng["label"]},
                "chart": {
                    "type": "line", "title": f"{metric['label']} · {rng['label']}",
                    "subtitle": f"Bucket average · {bucket} min buckets · {rng['label']}",
                    "unit": metric["unit"], "color": metric.get("color", "#65C7EB"),
                    "integer": bool(metric.get("integer", False)), "series": series, "bucket_seconds": bucket * 60,
                },
            }

        if aggregation == "avg":
            row = await connection.fetchrow(
                per_bucket
                + "SELECT SUM(avg_value * sample_count) / NULLIF(SUM(sample_count), 0) AS value,"
                " COUNT(*)::bigint AS rows FROM per_bucket",
                tag_values, start, end,
            )
            value = row["value"] if row else None
        elif aggregation == "max":
            row = await connection.fetchrow(
                per_bucket
                + "SELECT MAX(max_value)::double precision AS value, COUNT(*)::bigint AS rows FROM per_bucket",
                tag_values, start, end,
            )
            value = row["value"] if row else None
        elif aggregation == "min":
            row = await connection.fetchrow(
                per_bucket
                + "SELECT MIN(min_value)::double precision AS value, COUNT(*)::bigint AS rows FROM per_bucket",
                tag_values, start, end,
            )
            value = row["value"] if row else None
        else:
            row = await connection.fetchrow(
                per_bucket
                + "SELECT last_value::double precision AS value FROM per_bucket ORDER BY bucket DESC LIMIT 1",
                tag_values, start, end,
            )
            value = row["value"] if row else None

    word = {"avg": "Average", "max": "Maximum", "min": "Minimum", "last": "Latest"}.get(aggregation, "Value")
    if value is None:
        answer = f"No {metric['label']} data was found for {rng['label']}."
        empty = True
    else:
        answer = f"{word} {metric['label']} for {rng['label']} (through {_iso_local(end)}): {_format_metric_value(metric, value, 2)} {metric['unit']}."
        empty = False
    return {
        "metric": metric_key, "label": metric["label"], "unit": metric["unit"],
        "intent": intent, "aggregation": aggregation, "answer": answer, "empty": empty,
        "range": {"start": start.isoformat(), "end": end.isoformat(), "label": rng["label"]},
        "chart": {
            "type": "number", "title": f"{word} {metric['label']} · {rng['label']}",
            "value": _round_metric_value(metric, value) if value is not None else None,
            "display": _format_metric_value(metric, value, 2) if value is not None else "—",
            "unit": metric["unit"], "color": metric.get("color", "#65C7EB"),
            "integer": bool(metric.get("integer", False)),
        },
    }
