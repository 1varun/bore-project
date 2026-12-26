"""Authenticated camera snapshot relay for the internal rig camera network."""

from __future__ import annotations

import asyncio
import os
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import quote
from typing import Any, Dict, List, Optional

CAMERAS: List[Dict[str, str]] = [
    {"camera_id": "monkey-board", "name": "Monkey Board", "ip": "192.168.1.151", "vendor": "pelco"},
    {"camera_id": "top-dcc", "name": "Top DCC", "ip": "192.168.1.152", "vendor": "pelco"},
    {"camera_id": "catwalk", "name": "Catwalk", "ip": "192.168.1.153", "vendor": "pelco"},
    {"camera_id": "mud-pump", "name": "Mud Pump", "ip": "192.168.1.154", "vendor": "pelco"},
    {"camera_id": "shale-shaker", "name": "Shale Shaker", "ip": "192.168.1.155", "vendor": "pelco"},
    {"camera_id": "cellar-pit", "name": "Cellar Pit", "ip": "192.168.1.156", "vendor": "pelco"},
    {"camera_id": "vph", "name": "VPH", "ip": "192.168.1.157", "vendor": "axis"},
    {"camera_id": "mast-on-board", "name": "Mast On Board", "ip": "192.168.1.158", "vendor": "pelco"},
]
CAMERA_BY_ID = {camera["camera_id"]: camera for camera in CAMERAS}
SNAPSHOT_CACHE_SECONDS = 0.8
MAX_SNAPSHOT_BYTES = 6 * 1024 * 1024

_cache: Dict[str, Dict[str, Any]] = {}
_cache_lock = threading.Lock()
_camera_locks = {camera["camera_id"]: threading.Lock() for camera in CAMERAS}


def list_cameras() -> List[Dict[str, str]]:
    """Return public camera metadata (never credentials)."""
    return [dict(camera) for camera in CAMERAS]


def get_camera(camera_id: str) -> Optional[Dict[str, str]]:
    return CAMERA_BY_ID.get(camera_id)


def _credentials() -> tuple[str, str]:
    username = os.environ.get("CAMERA_USERNAME", "").strip()
    password = os.environ.get("CAMERA_PASSWORD", "")
    if not username or not password:
        raise RuntimeError("Camera credentials are not configured on the server.")
    return username, password


def _snapshot_url(camera: Dict[str, str]) -> str:
    ip = camera["ip"]
    if camera["vendor"] == "axis":
        return f"http://{ip}/axis-cgi/jpg/image.cgi?resolution=1280x720"
    return f"http://{ip}/media/cam0/still.jpg"


def _download_snapshot(camera: Dict[str, str]) -> bytes:
    username, password = _credentials()
    password_manager = urllib.request.HTTPPasswordMgrWithDefaultRealm()
    password_manager.add_password(None, f"http://{camera['ip']}/", username, password)
    opener = urllib.request.build_opener(
        urllib.request.HTTPBasicAuthHandler(password_manager),
        urllib.request.HTTPDigestAuthHandler(password_manager),
    )
    request = urllib.request.Request(
        _snapshot_url(camera),
        headers={
            "User-Agent": "BorelineCameraWall/1.0",
            "Accept": "image/jpeg",
            "Connection": "close",
        },
        method="GET",
    )
    with opener.open(request, timeout=6) as response:
        content_type = (response.headers.get("Content-Type") or "").lower()
        payload = response.read(MAX_SNAPSHOT_BYTES + 1)
    if len(payload) > MAX_SNAPSHOT_BYTES:
        raise ValueError("Camera snapshot is too large.")
    if not content_type.startswith("image/"):
        raise ValueError("Camera returned a non-image snapshot.")
    if not payload:
        raise ValueError("Camera returned an empty snapshot.")
    return payload


def _snapshot_sync(camera_id: str) -> bytes:
    camera = get_camera(camera_id)
    if not camera:
        raise KeyError(camera_id)
    with _camera_locks[camera_id]:
        now = time.monotonic()
        cached = _cache.get(camera_id)
        if cached and cached.get("data") and now - cached.get("at", 0) < SNAPSHOT_CACHE_SECONDS:
            return cached["data"]
        data = _download_snapshot(camera)
        with _cache_lock:
            _cache[camera_id] = {"data": data, "at": time.monotonic()}
        return data


async def fetch_snapshot(camera_id: str) -> bytes:
    """Fetch (or use the short-lived cache for) a camera JPEG without blocking the event loop."""
    return await asyncio.to_thread(_snapshot_sync, camera_id)


FFMPEG_BIN = os.environ.get("FFMPEG_BIN", "/usr/local/bin/ffmpeg")
PELCO_STREAM_PATHS = {
    "low": "/rtsp/defaultSecondary?streamType=u",
    "high": "/rtsp/defaultPrimary?streamType=u",
}
AXIS_STREAM_PATH = "/axis-cgi/mjpg/video.cgi"
PRIMARY_ONLY_CAMERAS = {"catwalk", "shale-shaker", "mast-on-board"}


def live_stream_args(camera_id: str, quality: str = "low") -> list[str]:
    """Build the ffmpeg command that transcodes a camera's RTSP stream to MJPEG."""
    camera = get_camera(camera_id)
    if not camera:
        raise KeyError(camera_id)
    if quality not in ("low", "high"):
        raise ValueError("Unknown camera stream quality.")
    if not os.path.isfile(FFMPEG_BIN):
        raise RuntimeError("ffmpeg is not available on the server for live camera streams.")
    username, password = _credentials()
    user = quote(username, safe="")
    secret = quote(password, safe="")
    fps = 2 if quality == "low" else 3
    width = 640 if quality == "low" else 1280
    jpeg_quality = 6 if quality == "low" else 5
    if camera["vendor"] == "axis":
        # Axis RTSP returns 503 on this camera; its native HTTP MJPEG endpoint is reliable.
        resolution = "640x480" if quality == "low" else "1280x720"
        url = f"http://{user}:{secret}@{camera['ip']}{AXIS_STREAM_PATH}?resolution={resolution}&fps={fps}"
        transport_args = []
    else:
        path = PELCO_STREAM_PATHS["high"] if camera["camera_id"] in PRIMARY_ONLY_CAMERAS else PELCO_STREAM_PATHS[quality]
        url = f"rtsp://{user}:{secret}@{camera['ip']}:554{path}"
        transport_args = ["-rtsp_transport", "tcp"]
    return [
        FFMPEG_BIN,
        "-nostdin", "-hide_banner", "-loglevel", "error",
        "-fflags", "nobuffer",
        "-flags", "low_delay",
        "-analyzeduration", "100000",
        "-probesize", "500000",
        *transport_args,
        "-i", url,
        "-an",
        "-vf", f"fps={fps},scale={width}:-2",
        "-c:v", "mjpeg", "-q:v", str(jpeg_quality),
        "-f", "mpjpeg", "pipe:1",
    ]
