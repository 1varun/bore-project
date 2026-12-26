"""Host and process metrics for the Project Server Status page."""

from __future__ import annotations

import os
import platform
import shutil
import socket
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

PROCESS_STARTED_AT = time.time()


def _read_cpu_times() -> tuple[int, int]:
    with open("/proc/stat", "r", encoding="utf-8") as handle:
        fields = handle.readline().split()[1:]
    values = [int(value) for value in fields]
    idle = values[3] + (values[4] if len(values) > 4 else 0)
    return idle, sum(values)


def _read_network() -> tuple[int, int, List[str]]:
    received = sent = 0
    interfaces: List[str] = []
    try:
        with open("/proc/net/dev", "r", encoding="utf-8") as handle:
            for line in handle:
                if ":" not in line:
                    continue
                name, values = line.split(":", 1)
                name = name.strip()
                if name == "lo":
                    continue
                fields = values.split()
                if len(fields) < 16:
                    continue
                rx, tx = int(fields[0]), int(fields[8])
                received += rx
                sent += tx
                interfaces.append(name)
    except OSError:
        pass
    return received, sent, interfaces


def _read_meminfo() -> Dict[str, int]:
    info: Dict[str, int] = {}
    with open("/proc/meminfo", "r", encoding="utf-8") as handle:
        for line in handle:
            if ":" not in line:
                continue
            key, value = line.split(":", 1)
            parts = value.strip().split()
            if parts and parts[0].isdigit():
                info[key] = int(parts[0]) * 1024
    return info


def _read_cpu_model() -> str:
    try:
        with open("/proc/cpuinfo", "r", encoding="utf-8") as handle:
            for line in handle:
                if line.lower().startswith("model name"):
                    return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or "Unknown CPU"


def _read_process_memory() -> Dict[str, int]:
    result: Dict[str, int] = {}
    try:
        with open("/proc/self/status", "r", encoding="utf-8") as handle:
            for line in handle:
                if line.startswith(("VmRSS:", "VmSize:", "Threads:")):
                    key, value = line.split(":", 1)
                    parts = value.split()
                    if parts and parts[0].isdigit():
                        multiplier = 1024 if key in ("VmRSS", "VmSize") else 1
                        result[key] = int(parts[0]) * multiplier
    except OSError:
        pass
    return result


def _read_uptime() -> float:
    try:
        with open("/proc/uptime", "r", encoding="utf-8") as handle:
            return float(handle.read().split()[0])
    except (OSError, ValueError):
        return 0.0


def collect_server_status() -> Dict[str, Any]:
    """Read host-visible Linux metrics. The endpoint runs this in a worker thread."""
    cpu_before = _read_cpu_times()
    net_before = _read_network()
    sampled_at = time.monotonic()
    time.sleep(0.2)
    elapsed = max(time.monotonic() - sampled_at, 0.001)
    cpu_after = _read_cpu_times()
    net_after = _read_network()

    idle_delta = max(cpu_after[0] - cpu_before[0], 0)
    total_delta = max(cpu_after[1] - cpu_before[1], 1)
    cpu_usage = max(0.0, min(100.0, (1.0 - idle_delta / total_delta) * 100.0))
    rx_rate = max(net_after[0] - net_before[0], 0) / elapsed
    tx_rate = max(net_after[1] - net_before[1], 0) / elapsed

    memory = _read_meminfo()
    mem_total = memory.get("MemTotal", 0)
    mem_available = memory.get("MemAvailable", memory.get("MemFree", 0) + memory.get("Buffers", 0) + memory.get("Cached", 0))
    mem_used = max(mem_total - mem_available, 0)
    disk = shutil.disk_usage("/")
    stat = os.statvfs("/")
    inode_used = max(stat.f_files - stat.f_ffree, 0)
    uptime = _read_uptime()
    process_memory = _read_process_memory()
    try:
        load = list(os.getloadavg())
    except OSError:
        load = [0.0, 0.0, 0.0]

    try:
        addresses = sorted({
            address[4][0]
            for address in socket.getaddrinfo(socket.gethostname(), None)
            if address[4] and ":" not in address[4][0]
        })
    except OSError:
        addresses = []

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "server": {
            "hostname": socket.gethostname(),
            "platform": platform.system(),
            "kernel": platform.release(),
            "architecture": platform.machine(),
            "python_version": platform.python_version(),
            "cpu_model": _read_cpu_model(),
            "cpu_count": os.cpu_count() or 1,
            "uptime_seconds": uptime,
            "boot_time": datetime.fromtimestamp(time.time() - uptime, tz=timezone.utc).isoformat() if uptime else None,
            "timezone": time.tzname[0] if time.tzname else "UTC",
            "addresses": addresses,
            "containerized": Path("/.dockerenv").exists(),
        },
        "cpu": {
            "usage_percent": round(cpu_usage, 1),
            "sample_seconds": round(elapsed, 3),
            "load_average": [round(float(value), 2) for value in load],
        },
        "memory": {
            "total_bytes": mem_total,
            "available_bytes": mem_available,
            "used_bytes": mem_used,
            "used_percent": round((mem_used / mem_total) * 100, 1) if mem_total else 0.0,
            "cached_bytes": memory.get("Cached", 0),
            "buffers_bytes": memory.get("Buffers", 0),
        },
        "disk": {
            "path": "/",
            "total_bytes": disk.total,
            "used_bytes": disk.used,
            "free_bytes": disk.free,
            "used_percent": round((disk.used / disk.total) * 100, 1) if disk.total else 0.0,
            "inodes_total": stat.f_files,
            "inodes_used": inode_used,
            "inodes_used_percent": round((inode_used / stat.f_files) * 100, 1) if stat.f_files else 0.0,
        },
        "network": {
            "interfaces": net_after[2],
            "rx_bytes_total": net_after[0],
            "tx_bytes_total": net_after[1],
            "rx_bytes_per_second": round(rx_rate, 1),
            "tx_bytes_per_second": round(tx_rate, 1),
            "sample_seconds": round(elapsed, 3),
        },
        "process": {
            "pid": os.getpid(),
            "rss_bytes": process_memory.get("VmRSS", 0),
            "virtual_bytes": process_memory.get("VmSize", 0),
            "threads": process_memory.get("Threads", 0),
            "uptime_seconds": round(time.time() - PROCESS_STARTED_AT, 1),
            "started_at": datetime.fromtimestamp(PROCESS_STARTED_AT, tz=timezone.utc).isoformat(),
        },
    }
