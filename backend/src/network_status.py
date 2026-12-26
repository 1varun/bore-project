"""HMI Network Status: aggregate Uptime Kuma status and SmokePing metadata.

Uptime Kuma is read through its public status page API. Reading the public API
keeps this integration independent of Kuma's private database schema and needs
no Kuma admin credentials in the dashboard backend.

SmokePing contributes its 60-second ICMP history. Its RRD files stay private to
SmokePing; the HMI embeds SmokePing's cached graphs through the /smokeping/
nginx proxy and links to the native SmokePing pages.

The inventory CSV is shared with the network-monitor stack and mounted
read-only into this backend.
"""

from __future__ import annotations

import asyncio
import copy
import csv
import json
import logging
import math
import os
import re
import statistics
import time
from collections import OrderedDict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote
from urllib.request import Request, urlopen

logger = logging.getLogger("bore-api.network_status")

GROUP_KEYS: "OrderedDict[str, str]" = OrderedDict(
    [
        ("DCC HMI", "DCCHMI"),
        ("Talkback System", "TalkbackSystem"),
        ("Camera System", "CameraSystem"),
        ("Server System", "ServerSystem"),
        ("Virtual Machines", "VirtualMachines"),
        ("NAS System", "NASSystem"),
        ("UPS System", "UPSSystem"),
    ]
)

# Kuma public heartbeat data does not expose a monitor's hostname. Ping monitor
# names and the three web checks let the backend map every check to its asset.
CHECK_IP_OVERRIDES = {
    "Ignition Gateway 1 (.212) - web": "192.168.1.212",
    "Ignition Gateway 2 (.222) - web": "192.168.1.222",
    "Synology NAS - DSM": "192.168.1.241",
}
CHECK_LABELS = {
    "Ignition Gateway 1 (.212) - web": "Ignition web",
    "Ignition Gateway 2 (.222) - web": "Ignition web",
    "Synology NAS - DSM": "NAS DSM",
    "SmokePing - web": "SmokePing web",
}
SMOKE_RANGES = (
    ("3h", "3 hours", "_last_10800"),
    ("30h", "30 hours", "_last_108000"),
    ("10d", "10 days", "_last_864000"),
    ("1y", "1 year", "_last_31104000"),
)
IPV4_RE = re.compile(r"\d{1,3}(?:\.\d{1,3}){3}")
NAME_IP_RE = re.compile(r"\((\d{1,3}(?:\.\d{1,3}){3})\)\s*$")

KUMA_URL = os.getenv("KUMA_STATUS_BASE_URL", "http://192.168.1.100:3001").rstrip("/")
KUMA_STATUS_SLUG = os.getenv("KUMA_STATUS_SLUG", "hmi-network-status")
KUMA_PUBLIC_URL = os.getenv("KUMA_STATUS_PUBLIC_URL", "http://192.168.1.100:3001").rstrip("/")
SMOKEPING_URL = os.getenv("SMOKEPING_URL", "http://192.168.1.100:8081/smokeping/smokeping.cgi")
INVENTORY_PATH = Path(os.getenv("NETWORK_INVENTORY_PATH", "/var/lib/network-monitor/inventory.csv"))
CACHE_TTL_SECONDS = float(os.getenv("NETWORK_STATUS_CACHE_SECONDS", "20"))
UPSTREAM_TIMEOUT_SECONDS = float(os.getenv("NETWORK_STATUS_TIMEOUT_SECONDS", "6"))


class NetworkStatusUnavailable(RuntimeError):
    """Raised when no current or cached snapshot can be produced."""


_cache: Dict[str, Any] = {"data": None, "expires": 0.0}
_cache_lock = asyncio.Lock()


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _iso_from_kuma(value: Any) -> Optional[str]:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).strip().replace(" ", "T"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return _iso(dt)
    except ValueError:
        return None


def _number(value: Any) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _smoke_target_key(name: str, ip: str, used: set) -> str:
    """Mirror render-smokeping-targets.py so graph URLs match RRD/menu keys."""
    if IPV4_RE.fullmatch(name):
        key = "Host_" + ip.rsplit(".", 1)[1]
    else:
        key = re.sub(r"[^A-Za-z0-9]", "", name) or ("Host_" + ip.rsplit(".", 1)[1])
        if key[0].isdigit():
            key = "Host_" + key
    if key in used:
        key = f"{key}_{ip.rsplit('.', 1)[1]}"
    if key in used:
        raise ValueError(f"Could not derive unique SmokePing key for {name} ({ip})")
    used.add(key)
    return key


def _smoke_asset_urls(group_key: str, target_key: str) -> Dict[str, Any]:
    target = quote(f"{group_key}.{target_key}", safe="._")
    base = f"/smokeping/cache/{group_key}/{target_key}"
    return {
        "smoke_url": f"/smokeping/smokeping.cgi?target={target}",
        "smoke_mini_url": f"{base}_mini.png",
        "smoke_graph_urls": {label: f"{base}{suffix}.png" for label, _name, suffix in SMOKE_RANGES},
    }


def _load_inventory() -> Tuple[List[Dict[str, Any]], Dict[str, Dict[str, Any]]]:
    with INVENTORY_PATH.open(newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    if not rows:
        raise NetworkStatusUnavailable("Network inventory is empty")

    grouped: "OrderedDict[str, List[Dict[str, str]]]" = OrderedDict()
    seen_ips = set()
    for row in rows:
        row = {key: (value or "").strip() for key, value in row.items() if key}
        group, name, ip = row.get("group", ""), row.get("name", ""), row.get("ip", "")
        if not group or not name or not ip:
            raise NetworkStatusUnavailable("Network inventory has a row with a missing group, name, or IP")
        if group not in GROUP_KEYS:
            raise NetworkStatusUnavailable(f"Unknown inventory group: {group}")
        if not IPV4_RE.fullmatch(ip):
            raise NetworkStatusUnavailable(f"Invalid inventory IP: {ip}")
        if ip in seen_ips:
            raise NetworkStatusUnavailable(f"Duplicate inventory IP: {ip}")
        seen_ips.add(ip)
        grouped.setdefault(group, []).append(row)

    groups: List[Dict[str, Any]] = []
    assets_by_ip: Dict[str, Dict[str, Any]] = {}
    for group, items in grouped.items():
        group_key = GROUP_KEYS[group]
        used_keys: set = set()
        assets: List[Dict[str, Any]] = []
        for row in items:
            target_key = _smoke_target_key(row["name"], row["ip"], used_keys)
            asset = {
                "id": row["ip"],
                "name": row["name"],
                "ip": row["ip"],
                "group": group,
                "group_key": group_key,
                "smoke_target_key": target_key,
                "listed_status": row.get("listed_status", ""),
                "checks": [],
            }
            asset.update(_smoke_asset_urls(group_key, target_key))
            assets.append(asset)
            assets_by_ip[asset["ip"]] = asset
        groups.append(
            {
                "name": group,
                "key": group_key,
                "smoke_url": f"/smokeping/smokeping.cgi?target={quote(group_key)}",
                "assets": assets,
            }
        )
    return groups, assets_by_ip


def _get_json(url: str) -> Any:
    request = Request(
        url,
        headers={"Accept": "application/json", "User-Agent": "bore-network-status/1.0"},
    )
    with urlopen(request, timeout=UPSTREAM_TIMEOUT_SECONDS) as response:
        body = response.read()
        if getattr(response, "status", 200) != 200:
            raise RuntimeError(f"Uptime Kuma returned HTTP {response.status}")
        return json.loads(body.decode("utf-8"))


def _probe_smokeping() -> bool:
    request = Request(SMOKEPING_URL, headers={"User-Agent": "bore-network-status/1.0"})
    try:
        with urlopen(request, timeout=UPSTREAM_TIMEOUT_SECONDS) as response:
            response.read(512)
            return getattr(response, "status", 200) == 200
    except Exception as exc:  # SmokePing failure is reported non-fatally in the snapshot
        logger.warning("SmokePing probe failed: %s", exc)
        return False


def _check_target_ip(name: str) -> Optional[str]:
    if name in CHECK_IP_OVERRIDES:
        return CHECK_IP_OVERRIDES[name]
    match = NAME_IP_RE.search(name)
    if match:
        return match.group(1)
    match = IPV4_RE.search(name)
    return match.group(0) if match else None


def _normalise_check(monitor: Dict[str, Any], group_name: str, beats: List[Dict[str, Any]], uptime: Any) -> Dict[str, Any]:
    latest = beats[-1] if beats else None
    raw_status = latest.get("status") if latest else None
    status = "up" if raw_status == 1 else ("down" if raw_status == 0 else "unknown")
    uptime_pct = None
    numeric_uptime = _number(uptime)
    if numeric_uptime is not None:
        uptime_pct = round(max(0.0, min(100.0, numeric_uptime * 100.0 if numeric_uptime <= 1.0 else numeric_uptime)), 2)

    down_since = None
    if status == "down":
        candidate = latest.get("time") if latest else None
        for beat in reversed(beats):
            if beat.get("status") == 0:
                candidate = beat.get("time")
            else:
                break
        down_since = _iso_from_kuma(candidate)

    name = monitor.get("name") or "Unnamed check"
    monitor_type = monitor.get("type") or "unknown"
    return {
        "id": monitor.get("id"),
        "name": name,
        "type": monitor_type,
        "kind": "ping" if monitor_type == "ping" else "web",
        "label": CHECK_LABELS.get(name) or ("Ping" if monitor_type == "ping" else "Web check"),
        "group": group_name,
        "target_ip": _check_target_ip(name) if monitor_type == "ping" or name in CHECK_IP_OVERRIDES else None,
        "status": status,
        "ping_ms": round(_number(latest.get("ping")), 2) if latest and _number(latest.get("ping")) is not None else None,
        "uptime_24h_pct": uptime_pct,
        "last_check": _iso_from_kuma(latest.get("time")) if latest else None,
        "since": down_since,
        "message": " ".join(str(latest.get("msg") or "").split())[:200] if latest else "",
    }


def _build_snapshot(status_page: Dict[str, Any], heartbeats: Dict[str, Any], smoke_ok: bool) -> Dict[str, Any]:
    groups, assets_by_ip = _load_inventory()
    heartbeat_list = heartbeats.get("heartbeatList") or {}
    uptime_list = heartbeats.get("uptimeList") or {}
    checks: List[Dict[str, Any]] = []

    for kuma_group in status_page.get("publicGroupList") or []:
        group_name = kuma_group.get("name") or "Ungrouped"
        for monitor in kuma_group.get("monitorList") or []:
            monitor_id = monitor.get("id")
            beats = heartbeat_list.get(str(monitor_id)) or heartbeat_list.get(monitor_id) or []
            uptime = uptime_list.get(f"{monitor_id}_24", uptime_list.get(str(monitor_id) + "_24"))
            checks.append(_normalise_check(monitor, group_name, beats, uptime))

    checks_by_ip: Dict[str, List[Dict[str, Any]]] = {}
    extra_checks: List[Dict[str, Any]] = []
    for check in checks:
        target_ip = check.get("target_ip")
        if target_ip and target_ip in assets_by_ip:
            checks_by_ip.setdefault(target_ip, []).append(check)
        else:
            extra_checks.append(check)

    def asset_status(asset_checks: List[Dict[str, Any]]) -> str:
        ping = next((check for check in asset_checks if check["type"] == "ping"), None)
        others = [check for check in asset_checks if check is not ping]
        if ping:
            if ping["status"] == "down":
                return "down"
            if ping["status"] != "up":
                return "unknown"
            if any(check["status"] == "down" for check in others):
                return "degraded"
            if any(check["status"] == "unknown" for check in others):
                return "degraded"
            return "up"
        if not asset_checks:
            return "unknown"
        if any(check["status"] == "down" for check in asset_checks):
            return "down" if all(check["status"] == "down" for check in asset_checks) else "degraded"
        if any(check["status"] == "unknown" for check in asset_checks):
            return "unknown"
        return "up"

    for group in groups:
        for asset in group["assets"]:
            asset_checks = sorted(
                checks_by_ip.get(asset["ip"], []),
                key=lambda item: (0 if item["type"] == "ping" else 1, item["id"] or 0),
            )
            asset["checks"] = asset_checks
            asset["status"] = asset_status(asset_checks)
            primary_ping = next((check for check in asset_checks if check["type"] == "ping"), None)
            asset["ping_ms"] = primary_ping.get("ping_ms") if primary_ping else None
            asset["uptime_24h_pct"] = primary_ping.get("uptime_24h_pct") if primary_ping else None
            asset["last_check"] = max(
                (check["last_check"] for check in asset_checks if check.get("last_check")),
                default=None,
            )
            asset["message"] = next(
                (check["message"] for check in asset_checks if check["status"] == "down" and check["message"]),
                "",
            )

    for group in groups:
        group_assets = group["assets"]
        counts = {key: sum(1 for asset in group_assets if asset["status"] == key) for key in ("up", "degraded", "down", "unknown")}
        group.update(
            {
                "total": len(group_assets),
                "up": counts["up"],
                "degraded": counts["degraded"],
                "down": counts["down"],
                "unknown": counts["unknown"],
                "online": counts["up"] + counts["degraded"],
            }
        )
        if counts["down"]:
            group["status"] = "down"
        elif counts["degraded"]:
            group["status"] = "degraded"
        elif counts["unknown"]:
            group["status"] = "unknown"
        else:
            group["status"] = "up"

    all_assets = [asset for group in groups for asset in group["assets"]]
    all_group_counts = {key: sum(1 for group in groups if group["status"] == key) for key in ("up", "degraded", "down", "unknown")}
    check_counts = {key: sum(1 for check in checks if check["status"] == key) for key in ("up", "down", "unknown")}
    uptime_values = [check["uptime_24h_pct"] for check in checks if check["uptime_24h_pct"] is not None]
    ping_values = [check["ping_ms"] for check in checks if check["type"] == "ping" and check["status"] == "up" and check["ping_ms"] is not None]

    summary = {
        "assets_total": len(all_assets),
        "assets_online": sum(1 for asset in all_assets if asset["status"] in ("up", "degraded")),
        "assets_up": sum(1 for asset in all_assets if asset["status"] == "up"),
        "assets_degraded": sum(1 for asset in all_assets if asset["status"] == "degraded"),
        "assets_down": sum(1 for asset in all_assets if asset["status"] == "down"),
        "assets_unknown": sum(1 for asset in all_assets if asset["status"] == "unknown"),
        "groups_total": len(groups),
        "groups_up": all_group_counts["up"],
        "groups_degraded": all_group_counts["degraded"],
        "groups_down": all_group_counts["down"],
        "groups_unknown": all_group_counts["unknown"],
        "checks_total": len(checks),
        "checks_up": check_counts["up"],
        "checks_down": check_counts["down"],
        "checks_unknown": check_counts["unknown"],
        "checks_pass_pct": round(check_counts["up"] / len(checks) * 100.0, 1) if checks else None,
        "avg_uptime_24h_pct": round(statistics.fmean(uptime_values), 2) if uptime_values else None,
        "median_ping_ms": round(statistics.median(ping_values), 2) if ping_values else None,
    }

    attention: List[Dict[str, Any]] = []
    assets_by_check_name = {}
    for group in groups:
        for asset in group["assets"]:
            for check in asset["checks"]:
                assets_by_check_name[check["id"]] = asset
    for check in checks:
        if check["status"] == "up":
            continue
        asset = assets_by_check_name.get(check["id"])
        message = check["message"]
        if not message:
            message = "No ICMP reply from the monitoring host" if check["type"] == "ping" and check["status"] == "down" else (
                "Waiting for the first heartbeat" if check["status"] == "unknown" else "Check is failing"
            )
        attention.append(
            {
                "id": check["id"],
                "name": check["name"],
                "asset_name": asset["name"] if asset else check["name"],
                "ip": asset["ip"] if asset else check.get("target_ip"),
                "group": asset["group"] if asset else check["group"],
                "type": check["type"],
                "kind": check["kind"],
                "label": check["label"],
                "status": check["status"],
                "message": message,
                "since": check.get("since") or check.get("last_check"),
                "last_check": check.get("last_check"),
                "uptime_24h_pct": check.get("uptime_24h_pct"),
                "smoke_url": asset.get("smoke_url") if asset else None,
            }
        )
    status_rank = {"down": 0, "unknown": 1}
    group_rank = {name: index for index, name in enumerate([group["name"] for group in groups] + ["Monitoring"])}
    attention.sort(key=lambda item: (status_rank.get(item["status"], 2), group_rank.get(item["group"], 99), item["asset_name"]))

    now = _utc_now()
    warnings: List[str] = []
    if not smoke_ok:
        warnings.append("SmokePing could not be reached; latency graphs and native pages may be unavailable.")
    if any(check["status"] == "unknown" for check in checks):
        warnings.append("Some checks are still awaiting their first heartbeat.")

    return {
        "generated_at": _iso(now),
        "stale": False,
        "warnings": warnings,
        "summary": summary,
        "groups": groups,
        "extra_checks": extra_checks,
        "attention": attention,
        "sources": {
            "kuma": {
                "ok": True,
                "status_page_url": f"{KUMA_PUBLIC_URL}/status/{KUMA_STATUS_SLUG}",
            },
            "smokeping": {
                "ok": smoke_ok,
                "url": "/smokeping/smokeping.cgi",
                "vantage_point": "INServer-NG7 · 192.168.1.100",
                "probe": "ICMP (FPing)",
                "interval_seconds": 60,
            },
        },
    }


async def _build_snapshot_async() -> Dict[str, Any]:
    status_url = f"{KUMA_URL}/api/status-page/{KUMA_STATUS_SLUG}"
    heartbeat_url = f"{KUMA_URL}/api/status-page/heartbeat/{KUMA_STATUS_SLUG}"
    status_result, heartbeat_result, smoke_result = await asyncio.gather(
        asyncio.to_thread(_get_json, status_url),
        asyncio.to_thread(_get_json, heartbeat_url),
        asyncio.to_thread(_probe_smokeping),
        return_exceptions=True,
    )
    if isinstance(status_result, Exception):
        raise NetworkStatusUnavailable(f"Uptime Kuma status-page request failed: {status_result}")
    if isinstance(heartbeat_result, Exception):
        raise NetworkStatusUnavailable(f"Uptime Kuma heartbeat request failed: {heartbeat_result}")
    smoke_ok = (not isinstance(smoke_result, Exception)) and smoke_result is True
    snapshot = _build_snapshot(status_result, heartbeat_result, smoke_ok)
    snapshot["generated_at"] = _iso(_utc_now())
    return snapshot


async def get_network_status(force: bool = False) -> Dict[str, Any]:
    """Return a compact dashboard snapshot, cached briefly to protect upstreams."""
    now = time.monotonic()
    if not force and _cache["data"] is not None and now < _cache["expires"]:
        return _cache["data"]

    async with _cache_lock:
        now = time.monotonic()
        if not force and _cache["data"] is not None and now < _cache["expires"]:
            return _cache["data"]
        try:
            snapshot = await _build_snapshot_async()
        except Exception as exc:
            logger.warning("Network status refresh failed: %s", exc)
            if _cache["data"] is None:
                if isinstance(exc, NetworkStatusUnavailable):
                    raise
                raise NetworkStatusUnavailable(str(exc)) from exc
            stale = copy.deepcopy(_cache["data"])
            stale["stale"] = True
            stale["sources"]["kuma"]["ok"] = False
            message = "Live Uptime Kuma refresh failed; showing the last successful snapshot."
            if message not in stale["warnings"]:
                stale["warnings"].append(message)
            stale["refresh_failed_at"] = _iso(_utc_now())
            return stale

        _cache["data"] = snapshot
        _cache["expires"] = time.monotonic() + CACHE_TTL_SECONDS
        return snapshot
