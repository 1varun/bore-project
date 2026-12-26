"""Conversion helpers shared by ingestion, persistence, and API streaming."""
from __future__ import annotations

import json
import math
from datetime import datetime
from typing import Any, Optional

# Maximum integer exactly representable as IEEE-754 double precision.
_MAX_EXACT_FLOAT_INT = 9007199254740991


def _sanitize_text(text: str) -> str:
    # PostgreSQL TEXT/JSONB rejects NUL bytes (\x00) frequently padded in PLC strings.
    return text.replace("\x00", "") if "\x00" in text else text


def jsonable(value: Any) -> Any:
    """Return a value that can be serialized to strict JSON without NUL bytes.

    OPC UA values may contain datetimes, bytes, numpy scalars/arrays, NUL-padded
    strings, or non-finite floats. Non-finite floats become null.
    """
    if value is None or isinstance(value, (bool, int)):
        return value
    if isinstance(value, str):
        return _sanitize_text(value)
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, (bytes, bytearray, memoryview)):
        return bytes(value).hex()
    if isinstance(value, dict):
        return {_sanitize_text(str(key)): jsonable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [jsonable(item) for item in value]

    # numpy-like scalar
    item = getattr(value, "item", None)
    if callable(item):
        try:
            converted = item()
        except Exception:
            converted = value
        if converted is not value:
            return jsonable(converted)

    # numpy-like array
    tolist = getattr(value, "tolist", None)
    if callable(tolist):
        try:
            return jsonable(tolist())
        except Exception:
            pass
    return _sanitize_text(str(value))


def numeric_projection(value: Any) -> Optional[float]:
    """Numeric projection stored in tag_data.value / tag_current.value."""
    if isinstance(value, bool):
        return 1.0 if value else 0.0
    if isinstance(value, (int, float)):
        try:
            number = float(value)
        except (TypeError, ValueError, OverflowError):
            return None
        return number if math.isfinite(number) else None
    if isinstance(value, str):
        try:
            number = float(value.strip())
        except ValueError:
            return None
        return number if math.isfinite(number) else None
    return None


def encode_telemetry_columns(value: Any) -> tuple[Optional[float], Optional[str]]:
    """Return (numeric_value, compact_value_json) for tag_data/tag_current.

    Pure numeric values that fit losslessly in DOUBLE PRECISION store NULL in
    value_json so numeric time-series rows avoid redundant JSONB storage.
    Reads reconstruct JSON via COALESCE(value_json, to_jsonb(value)).
    """
    clean = jsonable(value)
    if clean is None:
        return None, None
    if isinstance(clean, bool):
        return (1.0 if clean else 0.0), ("true" if clean else "false")
    if isinstance(clean, (int, float)):
        num = numeric_projection(clean)
        if num is not None and (
            isinstance(clean, float) or abs(clean) <= _MAX_EXACT_FLOAT_INT
        ):
            return num, None
    try:
        encoded = json.dumps(clean, allow_nan=False, separators=(",", ":"))
    except (TypeError, ValueError):
        encoded = json.dumps(_sanitize_text(str(clean)), separators=(",", ":"))
    return numeric_projection(clean), encoded
