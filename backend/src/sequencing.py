"""Classification helpers for equipment sequence-step tags."""

from __future__ import annotations

import re
from typing import Any, Optional

EXCLUDED_STEP_TAGS = {"EZT_General_ForceRefStepInc"}

# Role suffixes used by sequence step tags. Order matters: Step_New is ignored
# by the troubleshooting dashboard, while actual/error are displayed.
_ROLE_SUFFIX_RE = re.compile(
    r"(?i)(?:_?step_?(?:actual|act|new|err|error)"
    r"|_?step_?lastbeforeerr"
    r"|_?laststepbeforeerr)$"
)

_SEQUENCE_NAME_OVERRIDES = {
    "seqbrakeopcl": "Brake Open/Close",
    "seqonoff": "On/Off",
    "seqbacktorque": "Back Torque",
    "seqauto": "Auto Sequence",
    "general_seq": "General Sequence",
}



def step_tag_role(tag_name: str) -> Optional[str]:
    """Return actual/error/new for a step tag, or None if it is not a step role."""
    if not tag_name or tag_name in EXCLUDED_STEP_TAGS:
        return None
    lower = tag_name.lower()
    if not lower.endswith(("actual", "act", "new", "err", "error")) and not lower.endswith("lastbeforeerr"):
        return None
    if lower.endswith("_step_new") or lower.endswith("_stepnew"):
        return "new"
    if lower.endswith(("_step_err", "_steperr", "_step_lastbeforeerr", "_steplastbeforeerr", "_laststepbeforeerr")):
        return "error"
    if lower.endswith(("_step_actual", "_stepactual", "_step_act", "_stepact")):
        return "actual"
    return None


def _strip_role_suffix(tag_name: str) -> str:
    match = _ROLE_SUFFIX_RE.search(tag_name)
    return tag_name[: match.start()] if match else tag_name


def sequence_key_and_name(tag: dict[str, Any]) -> tuple[str, str]:
    """Derive the sequence grouping key and a human-friendly sequence label."""
    equipment = str(tag.get("equipment") or "").strip()
    tag_name = str(tag.get("tag_name") or "")
    base = _strip_role_suffix(tag_name)
    if equipment and base.upper().startswith(equipment.upper() + "_"):
        base = base[len(equipment) + 1 :]
    base = base.strip("_")
    # Some tags include a literal SEQ marker as their sequence identifier.
    base = base.replace("__", "_")
    display = _SEQUENCE_NAME_OVERRIDES.get(base.lower())
    if not display:
        # Conservative humanising for future sequences: SeqFooBar -> Foo Bar.
        human = base[3:] if base.lower().startswith("seq") and len(base) > 3 else base
        display = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", human).replace("_", " ").strip()
        display = re.sub(r"\s+", " ", display)
    return base or tag_name, display or base or tag_name


def _tag_payload(row: dict[str, Any], role: str, key: str, name: str) -> dict[str, Any]:
    return {
        "tag_name": row.get("tag_name"),
        "description": row.get("description"),
        "equipment": row.get("equipment"),
        "unit": row.get("unit"),
        "logging_tier": row.get("logging_tier"),
        "is_active": bool(row.get("is_active")),
        "value_kind": row.get("value_kind"),
        "value": row.get("current_value"),
        "observed_at": row.get("current_observed_at"),
        "quality_code": row.get("quality_code"),
        "role": role,
        "sequence_key": key,
        "sequence_name": name,
    }


def build_sequence_groups(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Group actual/error step tags by equipment and sequence, sorted by equipment."""
    grouped: dict[tuple[str, str], dict[str, Any]] = {}
    for row in rows:
        tag_name = row.get("tag_name") or ""
        equipment = str(row.get("equipment") or "").strip() or "Unassigned"
        role = step_tag_role(tag_name)
        if role not in ("actual", "error"):
            continue
        key, display_name = sequence_key_and_name({**row, "equipment": equipment})
        group_key = (equipment, key)
        group = grouped.setdefault(
            group_key,
            {
                "equipment": equipment,
                "sequence_key": key,
                "sequence_name": display_name,
                "actual": None,
                "error": None,
            },
        )
        # Keep the first tag for a role if the source ever duplicates it.
        if group[role] is None:
            group[role] = _tag_payload(row, role, key, display_name)

    groups = sorted(grouped.values(), key=lambda g: (g["equipment"].lower(), g["sequence_name"].lower()))
    for group in groups:
        group["is_active"] = any(
            bool(group.get(role) and group[role].get("is_active")) for role in ("actual", "error")
        )
        group["tags"] = [group[role] for role in ("actual", "error") if group.get(role)]
    return groups
