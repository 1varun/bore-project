import os
import json
import asyncio
import logging
import mimetypes
import csv
import io
import math
import base64
import gzip
import hashlib
import hmac
import re
import secrets
import time
from pathlib import Path
from urllib.parse import urlparse
from collections import deque
from contextlib import asynccontextmanager
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, Callable, List

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
import asyncpg

from .availability import AvailabilityTracker
from .cameras import fetch_snapshot, get_camera, list_cameras, live_stream_args
from .camera_streams import CameraStreamHub
from .server_status import collect_server_status
from .modbus_client import ModbusError, REGISTER_DATA_TYPES, REGISTER_TYPES, read_modbus_parameters, words_for_data_type
from .modbus_recorder import ModbusRecorder
from .sequencing import build_sequence_groups
from .sequence_photos import PHOTO_KINDS, scan_sequence_photos
from .sensor_locator import GlbOptimizationError, optimize_glb_for_web
from .config import Settings
from . import network_status as network_status_service
from .egress import EgressManager
from .energy import build_energy_dashboard
from .operations import get_current_operation, get_operation_history, run_operation_monitor
from . import assistant as assistant_service
from . import copilot as copilot_service
from .gto_parser import parse_gto_pdf, save_gto_pdf
from .opc_poller import IngestionManager
from .ipc import LIVE_CHANNEL, PostgresChannelListener, notify_ingestor_reload
from .live import LiveHub
from .tag_sync import (
    create_lazy_pool,
    create_pool_with_retry,
    excel_path as _excel_path,
    load_and_validate_excel as _load_and_validate_excel,
    reload_opc_tags_on_startup,
    upsert_opc_tags as _insert_opc_tags,
)
from .trends import (
    fetch_availability_offline_intervals,
    query_adaptive_trends,
    query_history_stats,
    resolve_bucket_state_value,
    sweep_rollups,
)
from .writer import UNREACHABLE_VALUE, WriterService

_log_level_name = os.getenv("LOG_LEVEL", "INFO").upper()
logging.basicConfig(
    level=getattr(logging, _log_level_name, logging.INFO),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logging.getLogger("asyncua").setLevel(logging.WARNING)
logger = logging.getLogger("bore-api")

# Runtime objects, populated by the lifespan handler.
settings: Optional[Settings] = None
db_pool: Optional[asyncpg.Pool] = None
# Separate pool for history/trend/stats queries so long analytics requests
# cannot exhaust the connections used by auth, health and WebSocket snapshots.
analytics_pool: Optional[asyncpg.Pool] = None
# Embedded (dev) ingestion only: pool without the API statement timeout.
ingest_pool: Optional[asyncpg.Pool] = None
live_hub: Optional[LiveHub] = None
modbus_recorder: Optional[ModbusRecorder] = None
egress_manager: Optional[EgressManager] = None
_camera_stream_tickets: Dict[str, Dict[str, Any]] = {}
camera_stream_hub: Optional[CameraStreamHub] = None
writer: Optional[WriterService] = None
ingestion_manager: Optional[IngestionManager] = None
availability_tracker: Optional[AvailabilityTracker] = None
live_listener: Optional[PostgresChannelListener] = None


LOGIN_MAX_FAILURES = 5
LOGIN_WINDOW_SECONDS = 300
DEFAULT_DASHBOARD_TITLE = "Bore.Project"
MAX_DASHBOARD_TITLE_LENGTH = 80
MAX_GLB_UPLOAD_BYTES = 160 * 1024 * 1024
_login_failures: Dict[str, deque] = {}


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-real-ip") or request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _login_key(request: Request, user_id: str) -> str:
    return f"{_client_ip(request)}|{user_id}"


def _prune_login_attempts(attempts: deque, now: float) -> None:
    while attempts and now - attempts[0] > LOGIN_WINDOW_SECONDS:
        attempts.popleft()


def _login_rate_limited(key: str) -> bool:
    attempts = _login_failures.get(key)
    if not attempts:
        return False
    now = time.monotonic()
    _prune_login_attempts(attempts, now)
    if not attempts:
        _login_failures.pop(key, None)
        return False
    return len(attempts) >= LOGIN_MAX_FAILURES


def _record_login_failure(key: str) -> None:
    now = time.monotonic()
    attempts = _login_failures.setdefault(key, deque())
    _prune_login_attempts(attempts, now)
    attempts.append(now)
    if len(_login_failures) > 10000:
        for old_key in list(_login_failures)[:1000]:
            old_attempts = _login_failures.get(old_key)
            if not old_attempts or now - old_attempts[-1] > LOGIN_WINDOW_SECONDS:
                _login_failures.pop(old_key, None)


def _clear_login_failures(key: str) -> None:
    _login_failures.pop(key, None)


async def _session_cleanup_loop() -> None:
    """Delete expired login sessions periodically."""
    while True:
        try:
            if db_pool is not None:
                async with db_pool.acquire() as conn:
                    await conn.execute("DELETE FROM auth_sessions WHERE expires_at <= NOW()")
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Expired auth session cleanup failed")
        await asyncio.sleep(3600)


async def _rollup_sweep_loop() -> None:
    """Periodically materialize late-arriving data into the continuous aggregates."""
    while True:
        try:
            if db_pool is not None:
                await sweep_rollups(db_pool)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Rollup sweep failed")
        interval = settings.rollup_sweep_interval_seconds if settings else 3600.0
        await asyncio.sleep(interval)


def _anchor_lookback() -> timedelta:
    hours = settings.trend_anchor_lookback_hours if settings else 24.0
    return timedelta(hours=hours)


def _internal_error(scope: str, error: Exception) -> JSONResponse:
    logger.exception("%s failed: %s", scope, error)
    return JSONResponse(
        status_code=500, content={"success": False, "error": "Internal server error."}
    )

def _modbus_error(status_code: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"success": False, "error": message})


def _validate_modbus_source(payload: "ModbusSourceReq") -> dict[str, Any]:
    name = (payload.name or "").strip()
    host = (payload.host or "").strip()
    if not name:
        raise ValueError("Give this Modbus source a name.")
    if len(name) > 120:
        raise ValueError("Source name must be 120 characters or fewer.")
    if not host:
        raise ValueError("Enter the Modbus device host/IP address.")
    if len(host) > 255 or any(character.isspace() for character in host):
        raise ValueError("The Modbus host must be a hostname or IP address without spaces.")
    if not 1 <= int(payload.port) <= 65535:
        raise ValueError("Port must be between 1 and 65535.")
    if not 0 <= int(payload.unit_id) <= 255:
        raise ValueError("Unit ID must be between 0 and 255.")
    if not 0.2 <= float(payload.poll_interval_seconds) <= 3600:
        raise ValueError("Poll interval must be between 0.2 and 3600 seconds.")
    if not 0.1 <= float(payload.timeout_seconds) <= 60:
        raise ValueError("Timeout must be between 0.1 and 60 seconds.")
    if not 1 <= len(payload.parameters) <= 64:
        raise ValueError("Add between 1 and 64 parameters to the register map.")
    seen_names = set()
    parameters = []
    for index, parameter in enumerate(payload.parameters, start=1):
        param_name = (parameter.name or "").strip()
        if not param_name:
            raise ValueError(f"Parameter {index} needs a name.")
        if len(param_name) > 80:
            raise ValueError(f"Parameter {index} name must be 80 characters or fewer.")
        if param_name.casefold() in seen_names:
            raise ValueError(f"Parameter names must be unique — “{param_name}” is duplicated.")
        seen_names.add(param_name.casefold())
        register_type = (parameter.register_type or "").strip().lower()
        if register_type not in REGISTER_TYPES:
            raise ValueError(f"{param_name}: choose a valid register type.")
        data_type = (parameter.data_type or "").strip().lower()
        if register_type in ("coil", "discrete"):
            if data_type != "bool":
                raise ValueError(f"{param_name}: coil/discrete parameters must use the bool data type.")
        elif data_type == "bool" or data_type not in REGISTER_DATA_TYPES:
            raise ValueError(f"{param_name}: choose a valid numeric data type.")
        address = int(parameter.address)
        if not 0 <= address <= 65535:
            raise ValueError(f"{param_name}: address must be between 0 and 65535.")
        if register_type in ("holding", "input"):
            words = words_for_data_type(data_type)
            if address + words - 1 > 65535:
                raise ValueError(f"{param_name}: address plus data-type width exceeds 65535.")
        if not math.isfinite(float(parameter.scale)) or not math.isfinite(float(parameter.offset)):
            raise ValueError(f"{param_name}: scale and offset must be finite numbers.")
        if len(str(parameter.unit or "")) > 40:
            raise ValueError(f"{param_name}: unit must be 40 characters or fewer.")
        parameters.append({
            "name": param_name,
            "unit": str(parameter.unit or "").strip(),
            "register_type": register_type,
            "address": address,
            "data_type": data_type,
            "scale": float(parameter.scale),
            "offset": float(parameter.offset),
        })
    return {
        "name": name,
        "host": host,
        "port": int(payload.port),
        "unit_id": int(payload.unit_id),
        "poll_interval_seconds": float(payload.poll_interval_seconds),
        "timeout_seconds": float(payload.timeout_seconds),
        "parameters": parameters,
    }


async def _modbus_status_data(conn) -> dict[str, Any]:
    source_row = await conn.fetchrow("SELECT * FROM modbus_sources WHERE id = 1")
    if not source_row:
        return {"source": None, "parameters": [], "history": []}
    parameter_rows = await conn.fetch(
        """
        SELECT p.*, latest.value AS latest_value, latest.time AS latest_time,
               COALESCE(sample_counts.sample_count, 0) AS sample_count
        FROM modbus_parameters p
        LEFT JOIN LATERAL (
            SELECT value, time FROM modbus_samples
            WHERE parameter_id = p.id ORDER BY time DESC LIMIT 1
        ) latest ON TRUE
        LEFT JOIN LATERAL (
            SELECT count(*)::bigint AS sample_count FROM modbus_samples WHERE parameter_id = p.id
        ) sample_counts ON TRUE
        WHERE p.source_id = 1
        ORDER BY p.sort_order, p.id
        """
    )
    history_rows = await conn.fetch(
        """
        WITH ranked AS (
            SELECT s.parameter_id, s.time, s.value,
                   row_number() OVER (PARTITION BY s.parameter_id ORDER BY s.time DESC) AS rn
            FROM modbus_samples s
            JOIN modbus_parameters p ON p.id = s.parameter_id
            WHERE p.source_id = 1
        )
        SELECT parameter_id, time, value FROM ranked
        WHERE rn <= 600
        ORDER BY parameter_id, time
        """
    )
    return {
        "source": dict(source_row),
        "parameters": [dict(row) for row in parameter_rows],
        "history": [dict(row) for row in history_rows],
    }




@asynccontextmanager
async def lifespan(app: FastAPI):
    global settings, db_pool, analytics_pool, ingest_pool, live_hub, writer
    global ingestion_manager, availability_tracker, live_listener, modbus_recorder, egress_manager, camera_stream_hub
    settings = Settings.from_env()
    settings.validate()
    db_pool = await create_pool_with_retry(
        settings,
        max_size=settings.api_pool_size,
        statement_timeout_ms=settings.api_statement_timeout_ms,
    )
    analytics_pool = await create_pool_with_retry(
        settings,
        max_size=settings.api_analytics_pool_size,
        statement_timeout_ms=settings.api_statement_timeout_ms,
    )
    # Dedicated single-connection pool keeps the low-frequency operation monitor
    # isolated from the API's main request/analytics pools.
    operation_pool = await create_pool_with_retry(
        settings,
        max_size=1,
        statement_timeout_ms=settings.api_statement_timeout_ms,
    )
    live_hub = LiveHub(db_pool, settings.websocket_queue_size)

    if settings.embedded_ingestion:
        ingest_pool = await create_lazy_pool(
            settings, max_size=10, command_timeout=settings.ingestor_command_timeout
        )
        writer = WriterService(settings, ingest_pool)
        availability_tracker = AvailabilityTracker(
            ingest_pool, lease_seconds=settings.availability_lease_seconds
        )
        ingestion_manager = IngestionManager(
            settings,
            ingest_pool,
            writer,
            live_hub,
            availability_tracker=availability_tracker,
        )
        await writer.start()
        await reload_opc_tags_on_startup(db_pool)
        await _refresh_live_tag_equipment_map()
        await availability_tracker.start()
        await ingestion_manager.start()
        logger.info("Backend started with embedded OPC ingestion")
    else:
        await reload_opc_tags_on_startup(db_pool)
        await _refresh_live_tag_equipment_map()
        live_listener = PostgresChannelListener(
            settings,
            LIVE_CHANNEL,
            live_hub.broadcast,
            name="bore-api-live-listener",
        )
        await live_listener.start()
        logger.info("API backend started (decoupled ingestor mode)")

    cleanup_task = asyncio.create_task(
        _session_cleanup_loop(), name="bore-session-cleanup"
    )
    rollup_task = asyncio.create_task(
        _rollup_sweep_loop(), name="bore-rollup-sweep"
    )
    modbus_recorder = ModbusRecorder(db_pool)
    await modbus_recorder.start()
    egress_manager = EgressManager(db_pool, settings.modbus_egress_port)
    await egress_manager.restore()
    camera_stream_hub = CameraStreamHub()
    await camera_stream_hub.start()
    operation_monitor_task = asyncio.create_task(
        run_operation_monitor(operation_pool), name="bore-rig-operation-monitor"
    )
    try:
        yield
    finally:
        logger.info("API backend stopping...")
        for bg_task in (cleanup_task, rollup_task, operation_monitor_task):
            bg_task.cancel()
        await asyncio.gather(cleanup_task, rollup_task, operation_monitor_task, return_exceptions=True)
        try:
            await modbus_recorder.stop()
        except Exception:
            logger.exception("Error while stopping Modbus recorder")
        try:
            await egress_manager.stop_runtime()
        except Exception:
            logger.exception("Error while stopping egress runtime")
        try:
            if camera_stream_hub is not None:
                await camera_stream_hub.stop()
        except Exception:
            logger.exception("Error while stopping shared camera streams")
        if live_listener is not None:
            try:
                await live_listener.stop()
            except Exception:
                logger.exception("Error while stopping live IPC listener")
        if ingestion_manager is not None:
            try:
                await ingestion_manager.stop()
            except Exception:
                logger.exception("Error while stopping ingestion")
        if availability_tracker is not None:
            try:
                await availability_tracker.stop()
            except Exception:
                logger.exception("Error while stopping availability tracker")
        if writer is not None:
            try:
                await writer.stop()
            except Exception:
                logger.exception("Error while stopping writer")
        try:
            await live_hub.close()
        except Exception:
            logger.exception("Error while closing live connections")
        for pool in (operation_pool, ingest_pool, analytics_pool, db_pool):
            if pool is not None:
                await pool.close()
        logger.info("API backend stopped")


app = FastAPI(title="Bore Project API", lifespan=lifespan)

# The bundled frontend is served same-origin through nginx and needs no CORS.
# Cross-origin access is only enabled for explicitly configured origins.
_cors_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ALLOW_ORIGINS", "").split(",")
    if origin.strip()
]
if _cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

# ------------------------------------------------------------------------------
# Pydantic Models for Validation
# ------------------------------------------------------------------------------
class WellStartReq(BaseModel):
    well_name: str
    existing_well_id: Optional[int] = Field(None, ge=1)
    location: Optional[str] = None
    metadata: Dict[str, Any] = {}
    started_at: Optional[datetime] = None
    populate_from_excel: Optional[bool] = None


class WellEndReq(BaseModel):
    session_id: Optional[int] = None
    ended_at: Optional[datetime] = None


class WellAssociateReq(BaseModel):
    existing_well_id: Optional[int] = Field(None, ge=1)
    well_name: Optional[str] = None
    location: Optional[str] = None
    metadata: Dict[str, Any] = {}
    started_at: datetime
    ended_at: datetime


class SessionUpdateReq(BaseModel):
    well_id: Optional[int] = Field(None, ge=1)
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    metadata: Optional[Dict[str, Any]] = None


class LoginReq(BaseModel):
    user_id: str
    password: str


class BootstrapReq(BaseModel):
    user_id: str
    password: str
    full_name: str


class UserCreateReq(BaseModel):
    user_id: str
    password: str
    full_name: str
    role: str = "viewer"


class UserProfileUpdateReq(BaseModel):
    full_name: Optional[str] = None
    user_id: Optional[str] = None
    password: Optional[str] = None


class UserAdminUpdateReq(BaseModel):
    role: Optional[str] = None
    is_active: Optional[bool] = None
    full_name: Optional[str] = None
    user_id: Optional[str] = None


class BugReportCreateReq(BaseModel):
    reporter_name: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=5000)


class EnergySettingsReq(BaseModel):
    diesel_rate_per_litre: Optional[float] = Field(None, ge=0)
    last_service_run_hours: Dict[str, Optional[float]] = Field(default_factory=dict)


class DashboardTitleReq(BaseModel):
    dashboard_title: str


class AssistantQueryReq(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    categories: List[str] = Field(default_factory=list)
    doc_ids: List[str] = Field(default_factory=list)
    top_k: int = Field(6, ge=2, le=12)


class AssistantIndexReq(BaseModel):
    force: bool = False


class CopilotMessage(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str = Field(min_length=1, max_length=4000)


class CopilotReq(BaseModel):
    messages: List[CopilotMessage] = Field(min_length=1, max_length=20)
    categories: List[str] = Field(default_factory=list)
    doc_ids: List[str] = Field(default_factory=list)
    top_k: int = Field(6, ge=2, le=12)


class TrendPresetUpdateReq(BaseModel):
    tracks: List[List[str]]


class GtoCreateReq(BaseModel):
    well_id: int
    name: Optional[str] = None
    data: Dict[str, Any] = Field(default_factory=dict)


class GtoUpdateReq(BaseModel):
    name: Optional[str] = None
    data: Optional[Dict[str, Any]] = None


class ModbusParameterReq(BaseModel):
    name: str
    unit: Optional[str] = ""
    register_type: str
    address: int
    data_type: str
    scale: float = 1.0
    offset: float = 0.0


class ModbusSourceReq(BaseModel):
    name: str
    host: str
    port: int = 502
    unit_id: int = 1
    poll_interval_seconds: float = 2.0
    timeout_seconds: float = 2.0
    parameters: List[ModbusParameterReq] = Field(default_factory=list)


class EgressStartReq(BaseModel):
    protocol: str
    parameters: List[str] = Field(default_factory=list)
    config: Dict[str, Any] = Field(default_factory=dict)


class SensorLocatorModelUpdateReq(BaseModel):
    name: str
    description: Optional[str] = ""


class SensorLocationCreateReq(BaseModel):
    sensor_tag: str
    name: str
    description: Optional[str] = ""
    x: float
    y: float
    z: float


class SensorLocationUpdateReq(BaseModel):
    sensor_tag: Optional[str] = None
    name: Optional[str] = None
    description: Optional[str] = None
    x: Optional[float] = None
    y: Optional[float] = None
    z: Optional[float] = None
    place: Optional[bool] = None


security = HTTPBearer(auto_error=False)
PASSWORD_ITERATIONS = 310_000
SESSION_HOURS = 24
VALID_ROLES = {"admin", "operator", "viewer"}


def _normalise_user_id(user_id: str) -> str:
    return user_id.strip().lower()


def _validate_user_id(user_id: str) -> str:
    normalized = _normalise_user_id(user_id)
    if not re.fullmatch(r"[a-z0-9._-]{3,64}", normalized):
        raise HTTPException(
            status_code=400,
            detail="User ID must be 3 to 64 characters using letters, numbers, dots, underscores, or hyphens.",
        )
    return normalized


def _hash_password(password: str) -> str:
    if len(password) < 4:
        raise HTTPException(status_code=400, detail="Password must be at least 4 characters.")
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PASSWORD_ITERATIONS
    )
    return "pbkdf2_sha256${}${}${}".format(
        PASSWORD_ITERATIONS,
        base64.urlsafe_b64encode(salt).decode("ascii"),
        base64.urlsafe_b64encode(digest).decode("ascii"),
    )


def _verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, iterations, salt, expected = encoded.split("$")
        if algorithm != "pbkdf2_sha256":
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            base64.urlsafe_b64decode(salt.encode("ascii")),
            int(iterations),
        )
        return hmac.compare_digest(
            base64.urlsafe_b64encode(digest).decode("ascii"), expected
        )
    except (ValueError, TypeError):
        return False


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _public_user(row) -> dict:
    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "full_name": row["full_name"],
        "role": row["role"],
        "is_active": row["is_active"],
        "created_at": row["created_at"],
        "last_login_at": row["last_login_at"],
    }


async def current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Authentication required.")
    async with db_pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT u.*, s.last_seen_at AS session_last_seen_at
            FROM auth_sessions s
            JOIN app_users u ON u.id = s.user_id
            WHERE s.token_hash = $1
              AND s.expires_at > NOW()
              AND u.is_active = TRUE
            """,
            _token_hash(credentials.credentials),
        )
        if row and (
            row["session_last_seen_at"] is None
            or (datetime.now(timezone.utc) - row["session_last_seen_at"]).total_seconds() >= 300
        ):
            await conn.execute(
                "UPDATE auth_sessions SET last_seen_at = NOW() WHERE token_hash = $1",
                _token_hash(credentials.credentials),
            )
    if not row:
        raise HTTPException(status_code=401, detail="Session is invalid or expired.")
    return row


def require_roles(*roles: str) -> Callable:
    async def dependency(user=Depends(current_user)):
        if user["role"] not in roles:
            raise HTTPException(
                status_code=403,
                detail=f"This action requires one of these roles: {', '.join(roles)}.",
            )
        return user

    return dependency


PRIVILEGED_ADMIN_USER_IDS = {"varun", "aboveall"}


async def require_varun_admin(user=Depends(require_roles("admin"))):
    """Only the privileged administrator accounts (varun and aboveall) may change these areas."""
    if str(user["user_id"]).strip().lower() not in PRIVILEGED_ADMIN_USER_IDS:
        raise HTTPException(
            status_code=403,
            detail="Only the varun or aboveall administrator accounts can make these changes.",
        )
    return user


async def _create_session(conn, user_id: int) -> tuple[str, datetime]:
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=SESSION_HOURS)
    await conn.execute(
        """
        INSERT INTO auth_sessions (token_hash, user_id, expires_at)
        VALUES ($1, $2, $3)
        """,
        _token_hash(token),
        user_id,
        expires_at,
    )
    return token, expires_at

# ------------------------------------------------------------------------------
# REST Routes
# ------------------------------------------------------------------------------
@app.get("/api/auth/bootstrap-status")
async def auth_bootstrap_status():
    async with db_pool.acquire() as conn:
        user_count = await conn.fetchval("SELECT COUNT(*) FROM app_users")
    return {"success": True, "data": {"needs_bootstrap": user_count == 0}}


@app.post("/api/auth/bootstrap")
async def auth_bootstrap(req: BootstrapReq):
    user_id = _validate_user_id(req.user_id)
    if not req.full_name.strip():
        raise HTTPException(status_code=400, detail="User ID and full name are required.")
    password_hash = _hash_password(req.password)
    async with db_pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute("SELECT pg_advisory_xact_lock(7221902)")
            if await conn.fetchval("SELECT COUNT(*) FROM app_users") > 0:
                raise HTTPException(status_code=409, detail="Initial admin already exists.")
            user = await conn.fetchrow(
                """
                INSERT INTO app_users (user_id, password_hash, full_name, role)
                VALUES ($1, $2, $3, 'admin')
                RETURNING *
                """,
                user_id,
                password_hash,
                req.full_name.strip(),
            )
            token, expires_at = await _create_session(conn, user["id"])
    return {"success": True, "data": {"token": token, "expires_at": expires_at, "user": _public_user(user)}}


@app.post("/api/auth/login")
async def auth_login(req: LoginReq, request: Request):
    user_id = _normalise_user_id(req.user_id)
    key = _login_key(request, user_id)
    if _login_rate_limited(key):
        raise HTTPException(
            status_code=429,
            detail="Too many failed login attempts. Try again later.",
        )
    async with db_pool.acquire() as conn:
        user = await conn.fetchrow(
            "SELECT * FROM app_users WHERE LOWER(user_id) = $1", user_id
        )
        if not user or not user["is_active"] or not _verify_password(req.password, user["password_hash"]):
            _record_login_failure(key)
            raise HTTPException(status_code=401, detail="Invalid user ID or password.")
        _clear_login_failures(key)
        await conn.execute(
            "UPDATE app_users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1",
            user["id"],
        )
        token, expires_at = await _create_session(conn, user["id"])
    return {"success": True, "data": {"token": token, "expires_at": expires_at, "user": _public_user(user)}}


@app.post("/api/auth/logout")
async def auth_logout(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    user=Depends(current_user),
):
    async with db_pool.acquire() as conn:
        await conn.execute(
            "DELETE FROM auth_sessions WHERE token_hash = $1",
            _token_hash(credentials.credentials),
        )
    return {"success": True}


@app.get("/api/auth/me")
async def auth_me(user=Depends(current_user)):
    return {"success": True, "data": _public_user(user)}


@app.patch("/api/auth/me")
async def update_my_profile(
    req: UserProfileUpdateReq,
    user=Depends(current_user),
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    full_name = req.full_name.strip() if req.full_name is not None else user["full_name"]
    user_id = _validate_user_id(req.user_id) if req.user_id is not None else user["user_id"]
    if not full_name:
        raise HTTPException(status_code=400, detail="Full name cannot be empty.")
    password_hash = _hash_password(req.password) if req.password else user["password_hash"]
    try:
        async with db_pool.acquire() as conn:
            async with conn.transaction():
                updated = await conn.fetchrow(
                    """
                    UPDATE app_users
                    SET user_id = $1, full_name = $2, password_hash = $3, updated_at = NOW()
                    WHERE id = $4
                    RETURNING *
                    """,
                    user_id, full_name, password_hash, user["id"],
                )
                if req.password:
                    # Revoke every other session; keep the caller signed in.
                    await conn.execute(
                        "DELETE FROM auth_sessions WHERE user_id = $1 AND token_hash <> $2",
                        user["id"],
                        _token_hash(credentials.credentials),
                    )
    except asyncpg.exceptions.UniqueViolationError:
        raise HTTPException(status_code=409, detail="That user ID is already in use.")
    return {"success": True, "data": _public_user(updated)}


@app.get("/api/users")
async def list_users(user=Depends(require_roles("admin"))):
    async with db_pool.acquire() as conn:
        users = await conn.fetch("SELECT * FROM app_users ORDER BY created_at DESC")
    return {"success": True, "data": [_public_user(row) for row in users]}


@app.post("/api/users")
async def create_user(req: UserCreateReq, user=Depends(require_roles("admin"))):
    role = req.role.strip().lower()
    if role not in VALID_ROLES:
        raise HTTPException(status_code=400, detail="Role must be admin, operator, or viewer.")
    user_id = _validate_user_id(req.user_id)
    if not req.full_name.strip():
        raise HTTPException(status_code=400, detail="User ID and full name are required.")
    try:
        async with db_pool.acquire() as conn:
            created = await conn.fetchrow(
                """
                INSERT INTO app_users (user_id, password_hash, full_name, role)
                VALUES ($1, $2, $3, $4)
                RETURNING *
                """,
                user_id, _hash_password(req.password), req.full_name.strip(), role,
            )
    except asyncpg.exceptions.UniqueViolationError:
        raise HTTPException(status_code=409, detail="That user ID is already in use.")
    return {"success": True, "data": _public_user(created)}


@app.patch("/api/users/{user_id}")
async def update_user(
    user_id: int,
    req: UserAdminUpdateReq,
    user=Depends(require_roles("admin")),
):
    if req.role is not None and req.role not in VALID_ROLES:
        raise HTTPException(status_code=400, detail="Role must be admin, operator, or viewer.")
    updated_user_id = _validate_user_id(req.user_id) if req.user_id is not None else None
    try:
        async with db_pool.acquire() as conn:
            target = await conn.fetchrow(
                "SELECT user_id, role, is_active FROM app_users WHERE id = $1", user_id
            )
            if not target:
                raise HTTPException(status_code=404, detail="User not found.")
            target_user_id = str(target["user_id"]).strip().lower()
            actor_user_id = str(user["user_id"]).strip().lower()
            if req.is_active is False:
                if target_user_id == "aboveall":
                    raise HTTPException(status_code=403, detail="The aboveall account cannot be disabled.")
                if target_user_id == "varun" and actor_user_id != "aboveall":
                    raise HTTPException(status_code=403, detail="Only the aboveall account can disable the varun account.")
            if user_id == user["id"] and req.is_active is False:
                raise HTTPException(status_code=400, detail="You cannot disable your own account.")
            if (req.role is not None and req.role != "admin") or req.is_active is False:
                active_admins = await conn.fetchval(
                    "SELECT COUNT(*) FROM app_users WHERE role = 'admin' AND is_active = TRUE"
                )
                target_is_active_admin = await conn.fetchval(
                    "SELECT role = 'admin' AND is_active FROM app_users WHERE id = $1",
                    user_id,
                )
                if target_is_active_admin and active_admins <= 1:
                    raise HTTPException(status_code=400, detail="At least one active administrator is required.")
            updated = await conn.fetchrow(
                """
                UPDATE app_users
                SET role = COALESCE($1, role),
                    is_active = COALESCE($2, is_active),
                    full_name = COALESCE(NULLIF($3, ''), full_name),
                    user_id = COALESCE($4, user_id),
                    updated_at = NOW()
                WHERE id = $5
                RETURNING *
                """,
                req.role, req.is_active, req.full_name.strip() if req.full_name else "",
                updated_user_id, user_id,
            )
    except asyncpg.exceptions.UniqueViolationError:
        raise HTTPException(status_code=409, detail="That user ID is already in use.")
    if not updated:
        raise HTTPException(status_code=404, detail="User not found.")
    return {"success": True, "data": _public_user(updated)}


@app.delete("/api/users/{user_id}")
async def delete_user(user_id: int, user=Depends(require_roles("admin"))):
    if user_id == user["id"]:
        raise HTTPException(status_code=400, detail="You cannot delete your own account.")
    try:
        async with db_pool.acquire() as conn:
            async with conn.transaction():
                target = await conn.fetchrow(
                    "SELECT id, user_id, role, is_active FROM app_users WHERE id = $1 FOR UPDATE",
                    user_id,
                )
                if not target:
                    raise HTTPException(status_code=404, detail="User not found.")
                target_user_id = str(target["user_id"]).strip().lower()
                actor_user_id = str(user["user_id"]).strip().lower()
                if target_user_id == "aboveall":
                    raise HTTPException(status_code=403, detail="The aboveall account is protected and cannot be deleted.")
                if target_user_id == "varun" and actor_user_id != "aboveall":
                    raise HTTPException(status_code=403, detail="Only the aboveall account can delete the varun account.")
                if target["role"] == "admin" and target["is_active"]:
                    active_admins = await conn.fetchval(
                        "SELECT COUNT(*) FROM app_users WHERE role = 'admin' AND is_active = TRUE"
                    )
                    if active_admins <= 1:
                        raise HTTPException(status_code=400, detail="At least one active administrator is required.")
                await conn.execute("DELETE FROM app_users WHERE id = $1", user_id)
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("User delete", error)
    return {"success": True, "data": {"id": user_id}}


@app.get("/api/health")
async def health_check():
    def report_age(report):
        try:
            received_at = datetime.fromisoformat(report["received_at"].replace("Z", "+00:00"))
        except (KeyError, AttributeError, TypeError, ValueError):
            return None, None
        return received_at, max((now - received_at).total_seconds(), 0)

    now = datetime.now(timezone.utc)
    services = {
        "api": {"status": "ok"},
        "database": {"status": "unknown"},
        "ingestion": {"status": "unknown", "metrics": {}},
        "writer": {"status": "unknown"},
    }

    active_session = None
    configured_active_tags = 0
    database_available = False
    remote_ingestor_status = None
    remote_updated_at = None
    availability_state = None
    try:
        async with db_pool.acquire() as conn:
            await conn.fetchval("SELECT 1")
            active_session = await conn.fetchrow("""
                SELECT id, well_id FROM ingestion_sessions
                WHERE status = 'running'
                ORDER BY started_at DESC LIMIT 1
            """)
            configured_active_tags = await conn.fetchval(
                "SELECT COUNT(*) FROM opc_tags WHERE is_active = TRUE"
            )
            if ingestion_manager is None:
                rt_row = await conn.fetchrow(
                    "SELECT status, updated_at FROM ingestor_runtime_status WHERE service_name = 'ingestor'"
                )
                if rt_row:
                    remote_ingestor_status = _decode_json_value(rt_row["status"])
                    remote_updated_at = rt_row["updated_at"]
            avail_row = await conn.fetchrow(
                "SELECT state FROM ingestion_availability WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1"
            )
            if avail_row:
                availability_state = avail_row["state"]
        database_available = True
        services["database"] = {"status": "ok"}
    except Exception as error:
        logger.warning("Health database check failed: %s", error)
        services["database"] = {"status": "error"}

    if ingestion_manager is not None:
        ingestion_metrics = ingestion_manager.snapshot()
        writer_report = writer.snapshot() if writer is not None else {}
        ingestor_stale = False
    elif isinstance(remote_ingestor_status, dict):
        ingestion_metrics = remote_ingestor_status.get("ingestion") or {
            "opc": {},
            "tiers": {},
            "received_at": None,
        }
        writer_report = remote_ingestor_status.get("writer") or {}
        lease_limit = max(90.0, (settings.availability_lease_seconds if settings else 30.0) * 3.0)
        ingestor_stale = (
            remote_updated_at is None
            or (now - remote_updated_at).total_seconds() > lease_limit
            or not bool(remote_ingestor_status.get("running", True))
        )
    else:
        ingestion_metrics = {"opc": {}, "tiers": {}, "received_at": None}
        writer_report = {}
        ingestor_stale = False

    tier_reports = ingestion_metrics.get("tiers", {})
    opc_report = ingestion_metrics.get("opc", {})
    opc_connected = opc_report.get("opc_connected")
    if not database_available:
        services["ingestion"] = {
            "status": "unknown",
            "active_session": None,
            "tiers": tier_reports,
        }
    elif ingestor_stale:
        services["ingestion"] = {
            "status": "stale",
            "active_session": dict(active_session) if active_session else None,
            "tiers": tier_reports,
            "opc_connected": False,
            "availability_state": availability_state or "ingestor_offline",
            "last_reported_at": ingestion_metrics.get("received_at"),
        }
    elif tier_reports or opc_connected is not None:
        tiers = {}
        for tier in ("1", "2", "3"):
            report = tier_reports.get(tier)
            if report is None:
                continue
            received_at, age_seconds = report_age(report)
            if received_at is None:
                status = "unknown"
            else:
                report_interval = max(float(report.get("interval_seconds", 60)), 1)
                status = "ok" if age_seconds <= max(180, report_interval * 3) else "stale"
            tiers[tier] = {
                "status": status,
                "age_seconds": age_seconds,
                "metrics": report,
            }
        if tiers:
            tier_states = [tier["status"] for tier in tiers.values()]
            ingestion_state = (
                "stale" if "stale" in tier_states
                else "unknown" if "unknown" in tier_states
                else "ok"
            )
            if opc_connected is False:
                ingestion_state = "disconnected"
            elif opc_connected is None and ingestion_state == "ok":
                ingestion_state = "unknown"
        else:
            ingestion_state = (
                "disconnected"
                if opc_connected is False and configured_active_tags
                else "unknown"
            )
        services["ingestion"] = {
            "status": ingestion_state,
            "active_session": dict(active_session) if active_session else None,
            "tiers": tiers,
            "opc_connected": opc_connected,
            "availability_state": availability_state,
            "last_reported_at": ingestion_metrics.get("received_at"),
        }

    if writer_report:
        writer_state = writer_report.get("status", "unknown")
        if writer_state == "starting":
            writer_state = "unknown"
        age_seconds = None
        if writer_report.get("last_db_success_at"):
            try:
                last_success = datetime.fromisoformat(
                    writer_report["last_db_success_at"].replace("Z", "+00:00")
                )
                age_seconds = max((now - last_success).total_seconds(), 0)
            except (TypeError, ValueError):
                age_seconds = None
        safe_writer = dict(writer_report)
        if safe_writer.get("last_error"):
            safe_writer["last_error"] = "Database write error (see server logs)"
        services["writer"] = {
            **safe_writer,
            "status": writer_state,
            "age_seconds": age_seconds,
        }

    states = [service["status"] for service in services.values()]
    overall_status = (
        "error" if "error" in states
        else "degraded" if any(
            state in ("degraded", "disconnected", "stale", "unknown")
            for state in states
        )
        else "ok"
    )
    return {
        "status": overall_status,
        "time": now.isoformat(),
        "services": services,
    }


@app.get("/api/public/overview")
async def public_overview():
    async with db_pool.acquire() as conn:
        tags = await conn.fetch("""
            SELECT tag_name, category, equipment, description, unit, logging_tier,
                   data_type, value_kind
            FROM opc_tags
            WHERE COALESCE(is_active, TRUE)
            ORDER BY tag_name
        """)
        active_session = await conn.fetchrow("""
            SELECT w.well_name, s.started_at
            FROM ingestion_sessions s
            JOIN wells w ON w.id = s.well_id
            WHERE s.status = 'running'
            ORDER BY s.started_at DESC
            LIMIT 1
        """)
    return {
        "success": True,
        "data": {
            "tags": [dict(tag) for tag in tags],
            "active_session": dict(active_session) if active_session else None,
        },
    }


async def _read_dashboard_title(conn) -> str:
    value = await conn.fetchval(
        "SELECT value #>> '{}' FROM app_settings WHERE key = 'dashboard_title'"
    )
    return value if isinstance(value, str) and value.strip() else DEFAULT_DASHBOARD_TITLE


@app.get("/api/public/settings")
async def public_settings():
    try:
        async with db_pool.acquire() as conn:
            title = await _read_dashboard_title(conn)
        return {"success": True, "data": {"dashboard_title": title}}
    except Exception as error:
        return _internal_error("Public settings", error)


@app.put("/api/admin/settings/dashboard-title")
async def update_dashboard_title(
    req: DashboardTitleReq,
    _admin=Depends(require_roles("admin")),
):
    title = " ".join(req.dashboard_title.split()).strip()
    if not title:
        raise HTTPException(status_code=400, detail="Dashboard title cannot be empty.")
    if len(title) > MAX_DASHBOARD_TITLE_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"Dashboard title must be at most {MAX_DASHBOARD_TITLE_LENGTH} characters.",
        )
    try:
        async with db_pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO app_settings (key, value, updated_at)
                VALUES ('dashboard_title', to_jsonb($1::text), NOW())
                ON CONFLICT (key) DO UPDATE SET
                    value = EXCLUDED.value,
                    updated_at = NOW()
                """,
                title,
            )
        return {"success": True, "data": {"dashboard_title": title}}
    except Exception as error:
        return _internal_error("Update dashboard title", error)


ENERGY_SETTINGS_KEY = "energy_dashboard_settings"


def _normalise_energy_settings(req: EnergySettingsReq) -> Dict[str, Any]:
    rate = None
    if req.diesel_rate_per_litre is not None:
        if not math.isfinite(req.diesel_rate_per_litre) or req.diesel_rate_per_litre < 0:
            raise HTTPException(status_code=400, detail="Diesel rate must be a non-negative number.")
        rate = float(req.diesel_rate_per_litre)
    hours: Dict[str, float] = {}
    for pack_key, value in req.last_service_run_hours.items():
        pack_id = str(pack_key).strip()
        if not pack_id or len(pack_id) > 64:
            raise HTTPException(status_code=400, detail="Invalid power pack identifier for service hours.")
        if value is None:
            continue
        if not math.isfinite(value) or value < 0:
            raise HTTPException(status_code=400, detail="Last service run hours must be a non-negative number.")
        hours[pack_id] = float(value)
    return {"diesel_rate_per_litre": rate, "last_service_run_hours": hours}


def _read_energy_settings_value(raw_value: Any) -> Dict[str, Any]:
    data = raw_value
    if isinstance(data, str):
        try:
            data = json.loads(data)
        except (TypeError, ValueError):
            data = None
    if not isinstance(data, dict):
        return {"diesel_rate_per_litre": None, "last_service_run_hours": {}}
    rate = data.get("diesel_rate_per_litre")
    try:
        rate = float(rate) if rate is not None else None
    except (TypeError, ValueError):
        rate = None
    if rate is not None and (not math.isfinite(rate) or rate < 0):
        rate = None
    hours: Dict[str, float] = {}
    stored_hours = data.get("last_service_run_hours")
    if isinstance(stored_hours, dict):
        for pack_key, value in stored_hours.items():
            try:
                numeric = float(value)
            except (TypeError, ValueError):
                continue
            if numeric >= 0 and math.isfinite(numeric):
                hours[str(pack_key)] = numeric
    return {"diesel_rate_per_litre": rate, "last_service_run_hours": hours}


@app.get("/api/energy/settings", dependencies=[Depends(current_user)])
async def get_energy_settings():
    try:
        async with db_pool.acquire() as conn:
            raw = await conn.fetchval(
                "SELECT value::text FROM app_settings WHERE key = $1", ENERGY_SETTINGS_KEY
            )
        return {"success": True, "data": _read_energy_settings_value(raw)}
    except Exception as error:
        return _internal_error("Energy settings", error)


@app.put("/api/energy/settings")
async def update_energy_settings(req: EnergySettingsReq, _user=Depends(current_user)):
    value = _normalise_energy_settings(req)
    try:
        async with db_pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO app_settings (key, value, updated_at)
                VALUES ($1, $2::jsonb, NOW())
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
                """,
                ENERGY_SETTINGS_KEY, json.dumps(value),
            )
        return {"success": True, "data": value}
    except Exception as error:
        return _internal_error("Update energy settings", error)


def _decode_json_value(value):
    if not isinstance(value, str):
        return value
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return value


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


async def _resolve_session_windows(
    conn,
    *,
    well_id: Optional[int] = None,
    session_id: Optional[int] = None,
) -> list:
    if session_id is not None:
        if well_id is not None:
            return await conn.fetch(
                """
                SELECT id, well_id, started_at, ended_at
                FROM ingestion_sessions
                WHERE id = $1 AND well_id = $2 AND status IN ('running', 'ended')
                ORDER BY started_at ASC
                """,
                session_id,
                well_id,
            )
        return await conn.fetch(
            """
            SELECT id, well_id, started_at, ended_at
            FROM ingestion_sessions
            WHERE id = $1 AND status IN ('running', 'ended')
            ORDER BY started_at ASC
            """,
            session_id,
        )
    if well_id is not None:
        return await conn.fetch(
            """
            SELECT id, well_id, started_at, ended_at
            FROM ingestion_sessions
            WHERE well_id = $1 AND status IN ('running', 'ended')
            ORDER BY started_at ASC
            """,
            well_id,
        )
    return []


def _append_window_condition(
    windows: list,
    time_col: str,
    params: list,
    conditions: list,
    *,
    bucket_interval: Optional[str] = None,
) -> None:
    if not windows:
        conditions.append("FALSE")
        return
    clauses = []
    for window in windows:
        params.append(window["started_at"])
        start_idx = len(params)
        if bucket_interval:
            start_expr = f"{time_col} >= time_bucket(INTERVAL '{bucket_interval}', ${start_idx}::timestamptz)"
        else:
            start_expr = f"{time_col} >= ${start_idx}::timestamptz"
        if window["ended_at"] is not None:
            params.append(window["ended_at"])
            end_idx = len(params)
            clauses.append(f"({start_expr} AND {time_col} <= ${end_idx}::timestamptz)")
        else:
            clauses.append(f"({start_expr})")
    conditions.append("(" + " OR ".join(clauses) + ")")


async def _find_overlapping_session(
    conn,
    started_at: datetime,
    ended_at: Optional[datetime],
    *,
    exclude_session_id: Optional[int] = None,
):
    return await conn.fetchrow(
        """
        SELECT id, well_id, started_at, ended_at
        FROM ingestion_sessions
        WHERE status IN ('running', 'ended')
          AND ($1::integer IS NULL OR id <> $1)
          AND started_at < COALESCE($3::timestamptz, 'infinity'::timestamptz)
          AND COALESCE(ended_at, 'infinity'::timestamptz) > $2::timestamptz
        ORDER BY started_at ASC
        LIMIT 1
        """,
        exclude_session_id,
        started_at,
        ended_at,
    )


@app.get("/api/history", dependencies=[Depends(current_user)])
async def get_history(
    limit: int = Query(1000, ge=1, le=10000),
    offset: int = Query(0, ge=0, le=1000000),
    minutes: int = Query(60, ge=1, le=43200),
    tags: Optional[str] = None,
    start_time: Optional[datetime] = None,
    end_time: Optional[datetime] = None,
    cursor_time: Optional[datetime] = None,
    cursor_tag: Optional[str] = None,
    session_id: Optional[int] = Query(None, ge=1),
    well_id: Optional[int] = Query(None, ge=1),
):
    start_time = _ensure_utc(start_time)
    end_time = _ensure_utc(end_time)
    cursor_time = _ensure_utc(cursor_time)
    if start_time is not None and end_time is not None and start_time > end_time:
        raise HTTPException(status_code=400, detail="start_time must not be after end_time.")
    try:
        async with analytics_pool.acquire() as conn:
            conditions = []
            params = []

            def add_condition(sql, value):
                params.append(value)
                conditions.append(sql.format(index=len(params)))

            if start_time is not None or end_time is not None:
                if start_time is not None:
                    add_condition("time >= ${index}::timestamptz", start_time)
                if end_time is not None:
                    add_condition("time <= ${index}::timestamptz", end_time)
            else:
                add_condition("time >= NOW() - (${index} * INTERVAL '1 minute')", minutes)
            if tags:
                tag_list = [tag.strip() for tag in tags.split(",") if tag.strip()]
                if tag_list:
                    add_condition("tag_name = ANY(${index}::text[])", tag_list)
            if cursor_time is not None:
                if cursor_tag is not None:
                    params.extend([cursor_time, cursor_tag])
                    t_idx, tag_idx = len(params) - 1, len(params)
                    conditions.append(
                        f"(time < ${t_idx}::timestamptz OR (time = ${t_idx}::timestamptz AND tag_name > ${tag_idx}))"
                    )
                else:
                    add_condition("time < ${index}::timestamptz", cursor_time)
            if session_id is not None or well_id is not None:
                windows = await _resolve_session_windows(
                    conn, well_id=well_id, session_id=session_id
                )
                if not windows:
                    return {
                        "success": True,
                        "count": 0,
                        "data": [],
                        "has_more": False,
                        "next_offset": None,
                        "next_cursor": None,
                    }
                _append_window_condition(windows, "time", params, conditions)

            effective_offset = 0 if cursor_time is not None else offset
            params.extend([limit + 1, effective_offset])
            limit_index, offset_index = len(params) - 1, len(params)
            query = f"""
                WITH page AS (
                    SELECT time, tag_name, COALESCE(value_json, to_jsonb(value)) AS value,
                           quality_code, source_timestamp
                    FROM tag_data
                    WHERE {" AND ".join(conditions)}
                    ORDER BY time DESC, tag_name ASC
                    LIMIT ${limit_index} OFFSET ${offset_index}
                )
                SELECT p.time, p.tag_name, p.value, p.quality_code, p.source_timestamp,
                       ses.id AS ingestion_session_id, ses.well_id
                FROM page p
                LEFT JOIN LATERAL (
                    SELECT s.id, s.well_id
                    FROM ingestion_sessions s
                    WHERE s.status IN ('running', 'ended')
                      AND s.started_at <= p.time
                      AND (s.ended_at IS NULL OR p.time <= s.ended_at)
                    ORDER BY s.started_at DESC
                    LIMIT 1
                ) ses ON TRUE
                ORDER BY p.time DESC, p.tag_name ASC
            """
            records = await conn.fetch(query, *params)
        has_more = len(records) > limit
        records = records[:limit]
        next_offset = (
            effective_offset + len(records)
            if has_more and cursor_time is None and effective_offset + len(records) <= 1000000
            else None
        )
        next_cursor = (
            {
                "time": records[-1]["time"].isoformat(),
                "tag_name": records[-1]["tag_name"],
            }
            if has_more and records
            else None
        )
        data = [dict(record) for record in records]
        for record in data:
            record["value"] = _decode_json_value(record["value"])
        return {
            "success": True,
            "count": len(records),
            "data": data,
            "has_more": has_more,
            "next_offset": next_offset,
            "next_cursor": next_cursor,
        }
    except Exception as e:
        return _internal_error("API request", e)

_AGGREGATE_TABLES = {
    "1m": ("telemetry_1m", "1 minute"),
    "1h": ("telemetry_1h", "1 hour"),
    "1d": ("telemetry_1d", "1 day"),
}


@app.get("/api/history/aggregated", dependencies=[Depends(current_user)])
async def get_aggregated_history(
    resolution: str = Query(..., pattern="^(1m|1h|1d)$"),
    start_time: datetime = Query(...),
    end_time: datetime = Query(...),
    tags: Optional[str] = Query(None),
    session_id: Optional[int] = Query(None, ge=1),
    well_id: Optional[int] = Query(None, ge=1),
    limit: int = Query(100000, ge=1, le=200000),
):
    """Type-aware downsampled history for long-range charts."""
    start_time = _ensure_utc(start_time)
    end_time = _ensure_utc(end_time)
    if end_time <= start_time:
        raise HTTPException(status_code=400, detail="end_time must be after start_time.")
    tag_list = [tag.strip() for tag in (tags or "").split(",") if tag.strip()]
    if not tag_list:
        raise HTTPException(status_code=400, detail="At least one tag is required.")
    view, bucket_interval = _AGGREGATE_TABLES[resolution]
    try:
        async with analytics_pool.acquire() as conn:
            conditions = [
                "a.tag_name = ANY($1::text[])",
                "a.bucket >= $2::timestamptz",
                "a.bucket < $3::timestamptz",
            ]
            params: list[Any] = [tag_list, start_time, end_time]
            if session_id is not None or well_id is not None:
                windows = await _resolve_session_windows(
                    conn, well_id=well_id, session_id=session_id
                )
                if not windows:
                    return {"success": True, "count": 0, "data": [], "has_more": False}
                _append_window_condition(
                    windows,
                    "a.bucket",
                    params,
                    conditions,
                    bucket_interval=bucket_interval,
                )
            params.append(limit + 1)
            limit_idx = len(params)
            records = await conn.fetch(
                f"""
                SELECT a.bucket AS time, a.tag_name,
                       COALESCE(t.value_kind, 'numeric') AS value_kind,
                       a.avg_value, a.min_value, a.max_value,
                       a.last_value, a.last_value_json,
                       a.sample_count
                FROM {view} a
                LEFT JOIN opc_tags t ON t.tag_name = a.tag_name
                WHERE {" AND ".join(conditions)}
                ORDER BY a.bucket ASC, a.tag_name ASC
                LIMIT ${limit_idx}
                """,
                *params,
            )
        has_more = len(records) > limit
        records = records[:limit]
        data = []
        for record in records:
            row = dict(record)
            if row["value_kind"] == "numeric":
                row["value"] = row.pop("avg_value")
            else:
                row.pop("avg_value")
                row["value"] = resolve_bucket_state_value(
                    row["value_kind"],
                    row.get("last_value_json"),
                    row.get("last_value"),
                )
            data.append(row)
        return {"success": True, "count": len(data), "data": data, "has_more": has_more}
    except Exception as error:
        return _internal_error("Aggregated history", error)


@app.get("/api/history/trends")
async def get_adaptive_trends(
    start_time: Optional[datetime] = Query(None),
    end_time: Optional[datetime] = Query(None),
    tags: Optional[str] = Query(None),
    equipment: Optional[str] = Query(None),
    tag_type: Optional[str] = Query(None),
    session_id: Optional[int] = Query(None, ge=1),
    well_id: Optional[int] = Query(None, ge=1),
    max_points: int = Query(1200, ge=50, le=5000),
    mode: str = Query("auto", pattern="^(auto|m4|avg|minmax|raw)$"),
    fill_gaps: bool = Query(True),
    include_quality_bad: bool = Query(False),
):
    """Adaptive M4 downsampled trends with gated LOCF, anchors, and outage markers."""
    start_time = _ensure_utc(start_time)
    end_time = _ensure_utc(end_time)
    try:
        async with analytics_pool.acquire() as conn:
            window_clauses = None
            if session_id is not None or well_id is not None:
                windows = await _resolve_session_windows(
                    conn, well_id=well_id, session_id=session_id
                )
                if not windows:
                    return {
                        "success": True,
                        "resolution": "none",
                        "bucket_seconds": 0,
                        "mode": mode,
                        "offline_intervals": [],
                        "count": 0,
                        "data": [],
                    }
                window_clauses = [(w["started_at"], w["ended_at"]) for w in windows]
                if start_time is None:
                    start_time = min(w["started_at"] for w in windows)
                if end_time is None:
                    now_utc = datetime.now(timezone.utc)
                    end_time = max((w["ended_at"] or now_utc) for w in windows)

            if start_time is None or end_time is None:
                raise HTTPException(
                    status_code=400,
                    detail="start_time and end_time (or well_id/session_id) are required.",
                )
            if end_time <= start_time:
                raise HTTPException(
                    status_code=400, detail="end_time must be after start_time."
                )

            tag_list = [tag.strip() for tag in (tags or "").split(",") if tag.strip()]
            if not tag_list and (equipment or tag_type):
                tag_conds = ["COALESCE(is_active, TRUE)", "logging_tier IN (1, 2)"]
                tag_params: list[Any] = []
                if equipment:
                    tag_params.append(equipment.strip())
                    tag_conds.append(f"equipment = ${len(tag_params)}")
                if tag_type:
                    tag_params.append(tag_type.strip())
                    tag_conds.append(f"type = ${len(tag_params)}")
                rows = await conn.fetch(
                    f"SELECT tag_name FROM opc_tags WHERE {' AND '.join(tag_conds)} ORDER BY tag_name LIMIT 50",
                    *tag_params,
                )
                tag_list = [r["tag_name"] for r in rows]

            if not tag_list:
                raise HTTPException(
                    status_code=400,
                    detail="Provide tags, or equipment/tag_type matching active telemetry tags.",
                )

            result = await query_adaptive_trends(
                conn,
                tag_list=tag_list,
                start_time=start_time,
                end_time=end_time,
                max_points=max_points,
                mode=mode,
                fill_gaps=fill_gaps,
                include_quality_bad=include_quality_bad,
                window_clauses=window_clauses,
                anchor_lookback=_anchor_lookback(),
            )
        return {"success": True, **result}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("Adaptive trends", error)


@app.get("/api/trends/parameters", dependencies=[Depends(current_user)])
async def get_trend_parameter_catalog():
    """Return the editable Trends parameter mapping and saved preset layouts."""
    try:
        async with db_pool.acquire() as conn:
            parameters = await conn.fetch(
                """
                SELECT parameter_key, tag_name, display_name, description, equipment,
                       unit, tier, is_critical, is_active, sort_order,
                       default_track, default_slot, updated_at
                FROM trend_parameters
                WHERE is_active
                ORDER BY is_critical DESC, sort_order ASC,
                         COALESCE(equipment, ''), COALESCE(display_name, tag_name), parameter_key
                """
            )
            presets = await conn.fetch(
                """
                SELECT preset_key, label, tracks, sort_order
                FROM trend_presets
                WHERE is_active
                ORDER BY sort_order ASC, preset_key ASC
                """
            )
        preset_rows = []
        for preset in presets:
            item = dict(preset)
            item["tracks"] = _decode_json_value(item["tracks"])
            preset_rows.append(item)
        return {
            "success": True,
            "count": len(parameters),
            "data": {
                "parameters": [dict(record) for record in parameters],
                "presets": preset_rows,
            },
        }
    except Exception as error:
        return _internal_error("Trend parameter mapping", error)


@app.put("/api/trends/presets/{preset_key}", dependencies=[Depends(require_roles("admin", "operator"))])
async def update_trend_preset(preset_key: str, req: TrendPresetUpdateReq):
    """Replace one saved preset's 3x3 parameter-key layout."""
    tracks = [[str(cell).strip() if cell is not None else "" for cell in row] for row in req.tracks]
    if len(tracks) != 3 or any(len(row) != 3 for row in tracks):
        raise HTTPException(
            status_code=400,
            detail="Preset tracks must contain exactly 3 rows of 3 parameter keys.",
        )
    requested_keys = {key for row in tracks for key in row if key}
    try:
        async with db_pool.acquire() as conn:
            exists = await conn.fetchval(
                "SELECT 1 FROM trend_presets WHERE preset_key = $1 AND is_active",
                preset_key,
            )
            if not exists:
                raise HTTPException(status_code=404, detail="Trend preset not found.")
            if requested_keys:
                known_rows = await conn.fetch(
                    """
                    SELECT parameter_key FROM trend_parameters
                    WHERE parameter_key = ANY($1::text[]) AND is_active
                    """,
                    list(requested_keys),
                )
                known = {row["parameter_key"] for row in known_rows}
                missing = sorted(requested_keys - known)
                if missing:
                    raise HTTPException(
                        status_code=400,
                        detail="Unknown or inactive parameter keys: " + ", ".join(missing),
                    )
            row = await conn.fetchrow(
                """
                UPDATE trend_presets
                SET tracks = $2::jsonb, updated_at = NOW()
                WHERE preset_key = $1
                RETURNING preset_key, label, tracks, sort_order
                """,
                preset_key,
                json.dumps(tracks),
            )
        result = dict(row)
        result["tracks"] = _decode_json_value(result["tracks"])
        return {"success": True, "data": result}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("Update trend preset", error)


@app.get("/api/server/status", dependencies=[Depends(current_user)])
async def get_project_server_status():
    """Project server host resources, runtime, database size and service-health context."""
    try:
        host = await asyncio.to_thread(collect_server_status)
        database = {"status": "unavailable"}
        try:
            async with db_pool.acquire() as conn:
                db_info = await conn.fetchrow(
                    """
                    SELECT current_database() AS name,
                           current_setting('server_version') AS version,
                           pg_database_size(current_database())::bigint AS size_bytes,
                           EXTRACT(EPOCH FROM (now() - pg_postmaster_start_time()))::bigint AS uptime_seconds
                    """
                )
                connections = await conn.fetchrow(
                    """
                    SELECT count(*)::int AS total,
                           count(*) FILTER (WHERE state = 'active')::int AS active,
                           count(*) FILTER (WHERE state = 'idle')::int AS idle,
                           count(*) FILTER (WHERE state = 'active' AND query_start < now() - interval '5 seconds')::int AS long_running,
                           current_setting('max_connections')::int AS max_connections
                    FROM pg_stat_activity
                    """
                )
                tables = await conn.fetch(
                    """
                    SELECT c.relname AS name,
                           pg_total_relation_size(c.oid)::bigint AS size_bytes
                    FROM pg_class c
                    JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'm', 'p')
                    ORDER BY size_bytes DESC
                    LIMIT 6
                    """
                )
                database = {
                    "status": "ok",
                    "name": db_info["name"],
                    "version": db_info["version"],
                    "size_bytes": db_info["size_bytes"],
                    "uptime_seconds": db_info["uptime_seconds"],
                    "connections_total": connections["total"],
                    "connections_active": connections["active"],
                    "connections_idle": connections["idle"],
                    "long_running_queries": connections["long_running"],
                    "max_connections": connections["max_connections"],
                    "largest_tables": [dict(table) for table in tables],
                }
        except Exception as db_error:
            logger.warning("Server status database metrics failed: %s", db_error)
            database = {"status": "error"}
        host["database"] = database
        return {"success": True, "data": host}
    except Exception as error:
        return _internal_error("Project server status", error)


@app.get("/api/network/status", dependencies=[Depends(current_user)])
async def get_hmi_network_status(refresh: bool = Query(False)):
    """Aggregated Uptime Kuma + SmokePing status for the HMI Network Status page."""
    try:
        snapshot = await network_status_service.get_network_status(force=refresh)
        return {"success": True, "data": snapshot}
    except network_status_service.NetworkStatusUnavailable as error:
        logger.warning("Network status unavailable: %s", error)
        raise HTTPException(status_code=503, detail="Network monitoring data is temporarily unavailable.")


@app.get("/api/cameras", dependencies=[Depends(current_user)])
async def get_cameras():
    """Public camera metadata for the Camera Feed wall (credentials stay server-side)."""
    return {"success": True, "data": list_cameras()}


@app.get("/api/cameras/{camera_id}/snapshot")
async def get_camera_snapshot(camera_id: str):
    """Fetch the latest still from an internal camera with server-side credentials."""
    from fastapi.responses import Response

    camera = get_camera(camera_id)
    if not camera:
        raise HTTPException(status_code=404, detail="Camera not found.")
    try:
        payload = await fetch_snapshot(camera_id)
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error))
    except Exception as error:
        logger.warning("Camera snapshot failed for %s: %s", camera_id, error)
        raise HTTPException(status_code=502, detail="Camera snapshot unavailable.")
    return Response(
        content=payload,
        media_type="image/jpeg",
        headers={
            "Cache-Control": "no-store, max-age=0",
            "X-Camera": camera["camera_id"],
        },
    )


@app.post("/api/cameras/{camera_id}/stream-ticket")
async def get_camera_stream_ticket(
    camera_id: str,
    quality: str = Query("low", pattern="^(low|high)$"),
):
    camera = get_camera(camera_id)
    if not camera:
        raise HTTPException(status_code=404, detail="Camera not found.")
    now = time.time()
    for ticket, value in list(_camera_stream_tickets.items()):
        if value.get("expires", 0) < now:
            _camera_stream_tickets.pop(ticket, None)
    ticket = secrets.token_urlsafe(24)
    _camera_stream_tickets[ticket] = {
        "camera_id": camera_id,
        "quality": quality,
        "expires": now + 30,
    }
    return {
        "success": True,
        "data": {
            "url": f"/api/cameras/{camera_id}/live?ticket={ticket}",
            "ws_url": f"/ws/cameras/{camera_id}?ticket={ticket}",
            "expires_in_seconds": 30,
            "quality": quality,
        },
    }


@app.get("/api/cameras/{camera_id}/live")
async def get_camera_live(camera_id: str, ticket: str = Query(...)):
    """Authenticated, short-lived MJPEG live stream from the camera's RTSP feed."""
    from fastapi.responses import StreamingResponse

    camera = get_camera(camera_id)
    if not camera:
        raise HTTPException(status_code=404, detail="Camera not found.")
    grant = _camera_stream_tickets.pop(ticket, None)
    if not grant or grant.get("camera_id") != camera_id or grant.get("expires", 0) < time.time():
        raise HTTPException(status_code=403, detail="Invalid or expired camera stream ticket.")
    if camera_stream_hub is None:
        raise HTTPException(status_code=503, detail="Live camera stream service is not available.")
    quality = grant.get("quality", "low")
    queue = await camera_stream_hub.subscribe(camera_id, quality)

    async def iterate_stream():
        try:
            while True:
                frame = await queue.get()
                yield (
                    b"--ffmpeg\r\nContent-type: image/jpeg\r\n"
                    + f"Content-length: {len(frame)}\r\n\r\n".encode("ascii")
                    + frame
                    + b"\r\n"
                )
        except asyncio.CancelledError:
            raise
        finally:
            camera_stream_hub.unsubscribe(camera_id, quality, queue)

    return StreamingResponse(
        iterate_stream(),
        media_type="multipart/x-mixed-replace; boundary=ffmpeg",
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
            "X-Accel-Buffering": "no",
            "X-Camera": camera["camera_id"],
            "X-Camera-Stream": "live-mjpeg-shared",
        },
    )


@app.websocket("/ws/cameras/{camera_id}")
async def camera_live_websocket(websocket: WebSocket, camera_id: str, ticket: str = Query(...)):
    """Authenticated shared camera stream delivered as binary JPEG frames."""
    camera = get_camera(camera_id)
    grant = _camera_stream_tickets.pop(ticket, None)
    if not camera or not grant or grant.get("camera_id") != camera_id or grant.get("expires", 0) < time.time():
        await websocket.close(code=1008)
        return
    await websocket.accept()
    if camera_stream_hub is None:
        await websocket.close(code=1011)
        return
    quality = grant.get("quality", "low")
    queue = await camera_stream_hub.subscribe(camera_id, quality)

    async def wait_for_disconnect():
        try:
            while True:
                message = await websocket.receive()
                if message.get("type") == "websocket.disconnect":
                    return
        except Exception:
            return

    disconnect_task = asyncio.create_task(wait_for_disconnect())
    try:
        while not disconnect_task.done():
            frame_task = asyncio.create_task(queue.get())
            done, _ = await asyncio.wait(
                {frame_task, disconnect_task}, return_when=asyncio.FIRST_COMPLETED
            )
            if disconnect_task in done:
                frame_task.cancel()
                await asyncio.gather(frame_task, return_exceptions=True)
                break
            frame = frame_task.result()
            await websocket.send_bytes(frame)
    except WebSocketDisconnect:
        pass
    except asyncio.CancelledError:
        raise
    except Exception:
        logger.debug("Camera WebSocket stream ended", exc_info=True)
    finally:
        if not disconnect_task.done():
            disconnect_task.cancel()
        await asyncio.gather(disconnect_task, return_exceptions=True)
        camera_stream_hub.unsubscribe(camera_id, quality, queue)


async def _assistant_json(method: str, path: str, payload=None, timeout: float = 30):
    try:
        return await asyncio.to_thread(
            assistant_service.request_json, method, path, payload, timeout
        )
    except assistant_service.AssistantServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=error.detail)


@app.get("/api/assistant/status", dependencies=[Depends(current_user)])
async def assistant_status():
    data = await _assistant_json("GET", "/health", timeout=15)
    return {"success": True, "data": data}


@app.get("/api/assistant/filters", dependencies=[Depends(current_user)])
async def assistant_filters():
    data = await _assistant_json("GET", "/filters")
    return {"success": True, "data": data}


@app.post("/api/assistant/search", dependencies=[Depends(current_user)])
async def assistant_search(req: AssistantQueryReq):
    data = await _assistant_json("POST", "/search", req.model_dump(), timeout=45)
    return {"success": True, "data": data}


@app.post("/api/assistant/ask")
async def assistant_ask(req: AssistantQueryReq, _user=Depends(current_user)):
    return StreamingResponse(
        assistant_service.stream_ask(req.model_dump()),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-store",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/copilot/metrics", dependencies=[Depends(current_user)])
async def copilot_metrics():
    return {"success": True, "data": copilot_service.metric_catalog()}


@app.post("/api/copilot/stream")
async def copilot_stream(req: CopilotReq, _user=Depends(current_user)):
    question = next((message.content.strip() for message in reversed(req.messages) if message.role == "user"), "")
    if not question:
        raise HTTPException(status_code=400, detail="Enter a question for RigAI.")

    plan = copilot_service.plan_question(question)
    if plan["route"] == "manual":
        # Manual/procedure questions reuse the existing cited rag_assist stream.
        return StreamingResponse(
            assistant_service.stream_ask({
                "question": question, "categories": req.categories,
                "doc_ids": req.doc_ids, "top_k": req.top_k,
            }),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache, no-store", "X-Accel-Buffering": "no"},
        )

    def sse(event: str, payload: Dict[str, Any]) -> str:
        return f"event: {event}\ndata: {json.dumps(payload)}\n\n"

    if plan["route"] == "unsupported_data":
        available = ", ".join(metric["label"] for metric in copilot_service.METRICS.values())
        message = f"I can query these rig measurements: {available}. Try 'average ROP today' or 'SPM trend for last 6 hours'."

        async def unsupported_stream():
            yield sse("plan", {"route": "unsupported_data"})
            yield sse("token", {"text": message})
            yield sse("done", {"answer": message, "empty": True})

        return StreamingResponse(
            unsupported_stream(), media_type="text/event-stream",
            headers={"Cache-Control": "no-cache, no-store", "X-Accel-Buffering": "no"},
        )

    async def data_stream():
        yield sse("plan", {
            "route": "data", "metric": plan["metric"], "intent": plan["intent"],
            "aggregation": plan["aggregation"],
            "range": "Current" if plan["intent"] == "latest" else plan["range"]["label"],
        })
        try:
            result = await copilot_service.query_metric(analytics_pool, plan)
            yield sse("token", {"text": result["answer"]})
            yield sse("chart", result["chart"])
            yield sse("done", {
                "answer": result["answer"], "empty": result.get("empty", False),
                "metric": result["metric"], "aggregation": result["aggregation"],
                "range": result["range"], "unit": result["unit"],
            })
        except Exception as error:
            logger.exception("RigAI data query failed")
            yield sse("error", {"message": f"Rig data query failed: {error}"})

    return StreamingResponse(
        data_stream(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-store", "X-Accel-Buffering": "no"},
    )


@app.get("/api/assistant/admin/status", dependencies=[Depends(require_varun_admin)])
async def assistant_admin_status():
    data = await _assistant_json("GET", "/admin/status", timeout=15)
    return {"success": True, "data": data}


@app.post("/api/assistant/admin/index", dependencies=[Depends(require_varun_admin)])
async def assistant_admin_index(req: AssistantIndexReq):
    data = await _assistant_json("POST", "/admin/index", {"force": bool(req.force)}, timeout=20)
    return {"success": True, "data": data}


@app.post("/api/assistant/documents/{doc_id}/ticket", dependencies=[Depends(current_user)])
async def assistant_document_ticket(doc_id: str):
    try:
        ticket, expires = await asyncio.to_thread(assistant_service.issue_pdf_ticket, doc_id)
    except assistant_service.AssistantServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=error.detail)
    return {
        "success": True,
        "data": {
            "url": f"/api/assistant/documents/{doc_id}/file?ticket={ticket}",
            "expires_in_seconds": expires,
        },
    }


@app.get("/api/assistant/documents/{doc_id}/file")
async def assistant_document_file(doc_id: str, request: Request, ticket: str = Query(...)):
    if not assistant_service.confirm_pdf_ticket(doc_id, ticket):
        raise HTTPException(status_code=403, detail="Invalid or expired manual document ticket.")
    resolved = await asyncio.to_thread(assistant_service.resolve_pdf, doc_id)
    if resolved is None:
        raise HTTPException(status_code=404, detail="Manual document not found in the index.")
    path, _relative_path = resolved
    file_size = path.stat().st_size
    range_header = request.headers.get("range")
    if range_header:
        try:
            start, end = await asyncio.to_thread(assistant_service.parse_range, range_header, file_size)
        except ValueError:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{file_size}"})
        status_code = 206
    else:
        start, end = 0, file_size - 1
        status_code = 200
    headers = {
        "Content-Type": "application/pdf",
        "Accept-Ranges": "bytes",
        "Content-Length": str(end - start + 1),
        "Content-Disposition": await asyncio.to_thread(assistant_service.content_disposition, path),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    }
    if status_code == 206:
        headers["Content-Range"] = f"bytes {start}-{end}/{file_size}"
    return StreamingResponse(
        assistant_service.pdf_file_chunks(path, start, end),
        status_code=status_code,
        headers=headers,
    )


@app.get("/api/history/stats", dependencies=[Depends(current_user)])
async def get_history_stats(
    start_time: Optional[datetime] = Query(None),
    end_time: Optional[datetime] = Query(None),
    tags: Optional[str] = Query(None),
    equipment: Optional[str] = Query(None),
    session_id: Optional[int] = Query(None, ge=1),
    well_id: Optional[int] = Query(None, ge=1),
):
    """Time-weighted numeric averages and boolean/discrete state durations."""
    start_time = _ensure_utc(start_time)
    end_time = _ensure_utc(end_time)
    try:
        async with analytics_pool.acquire() as conn:
            window_clauses = None
            if session_id is not None or well_id is not None:
                windows = await _resolve_session_windows(
                    conn, well_id=well_id, session_id=session_id
                )
                if not windows:
                    return {"success": True, "offline_intervals": [], "data": []}
                window_clauses = [(w["started_at"], w["ended_at"]) for w in windows]
                if start_time is None:
                    start_time = min(w["started_at"] for w in windows)
                if end_time is None:
                    now_utc = datetime.now(timezone.utc)
                    end_time = max((w["ended_at"] or now_utc) for w in windows)

            if start_time is None or end_time is None:
                raise HTTPException(
                    status_code=400,
                    detail="start_time and end_time (or well_id/session_id) are required.",
                )
            if end_time <= start_time:
                raise HTTPException(
                    status_code=400, detail="end_time must be after start_time."
                )

            tag_list = [tag.strip() for tag in (tags or "").split(",") if tag.strip()]
            if not tag_list and equipment:
                rows = await conn.fetch(
                    """
                    SELECT tag_name FROM opc_tags
                    WHERE equipment = $1 AND COALESCE(is_active, TRUE) AND logging_tier IN (1, 2)
                    ORDER BY tag_name LIMIT 50
                    """,
                    equipment.strip(),
                )
                tag_list = [r["tag_name"] for r in rows]

            if not tag_list:
                raise HTTPException(
                    status_code=400, detail="At least one tag or equipment is required."
                )

            result = await query_history_stats(
                conn,
                tag_list=tag_list,
                start_time=start_time,
                end_time=end_time,
                window_clauses=window_clauses,
                anchor_lookback=_anchor_lookback(),
            )
        return {"success": True, **result}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("History stats", error)


@app.get("/api/ingestion/availability", dependencies=[Depends(current_user)])
async def get_ingestion_availability(
    start_time: Optional[datetime] = Query(None),
    end_time: Optional[datetime] = Query(None),
    limit: int = Query(500, ge=1, le=5000),
):
    """Return explicit collector/OPC availability timeline & uptime summary."""
    now = datetime.now(timezone.utc)
    end_time = _ensure_utc(end_time) or now
    start_time = _ensure_utc(start_time) or (end_time - timedelta(hours=24))
    if end_time <= start_time:
        raise HTTPException(status_code=400, detail="end_time must be after start_time.")
    try:
        async with analytics_pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT id, state, started_at, ended_at, last_seen_at, reason
                FROM ingestion_availability
                WHERE started_at < $2::timestamptz
                  AND COALESCE(ended_at, NOW()) > $1::timestamptz
                ORDER BY started_at DESC
                LIMIT $3
                """,
                start_time,
                end_time,
                limit,
            )
            offline = await fetch_availability_offline_intervals(
                conn, start_time, end_time
            )
        total_sec = (end_time - start_time).total_seconds()
        offline_sec = sum((e - s).total_seconds() for s, e, _ in offline)
        connected_sec = max(total_sec - offline_sec, 0.0)
        return {
            "success": True,
            "data": [dict(r) for r in rows],
            "summary": {
                "start_time": start_time,
                "end_time": end_time,
                "total_seconds": round(total_sec, 3),
                "connected_seconds": round(connected_sec, 3),
                "offline_seconds": round(offline_sec, 3),
                "uptime_pct": round((connected_sec / total_sec) * 100.0, 2) if total_sec > 0 else 0.0,
            },
        }
    except Exception as error:
        return _internal_error("Ingestion availability", error)


@app.get("/api/tags", dependencies=[Depends(current_user)])
async def get_tags():
    try:
        async with db_pool.acquire() as conn:
            # Read from tag_current instead of scanning raw tag_data.
            records = await conn.fetch("""
                SELECT m.tag_name, m.description, m.unit,
                       m.value_kind, m.data_type, c.time AS last_reported_at
                FROM opc_tags m
                INNER JOIN tag_current c ON m.tag_name = c.tag_name
                WHERE COALESCE(m.is_active, TRUE)
                ORDER BY m.tag_name ASC
            """)
        return {"success": True, "data": [dict(r) for r in records]}
    except Exception as e:
        return _internal_error("API request", e)


@app.get("/api/run-hours", dependencies=[Depends(current_user)])
async def get_run_hours():
    """All tags with 'hour' in the tag name, including inactive tags, grouped by equipment in the UI."""
    try:
        async with db_pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT t.tag_name, t.description, t.equipment, t.unit,
                       t.logging_tier, t.is_active, t.data_type, t.value_kind,
                       c.value AS current_value, c.time AS current_observed_at,
                       c.quality_code
                FROM opc_tags t
                LEFT JOIN tag_current c ON c.tag_name = t.tag_name
                WHERE t.tag_name ILIKE '%hour%'
                ORDER BY COALESCE(NULLIF(btrim(t.equipment), ''), 'Unassigned'), t.tag_name
                """
            )
        return {
            "success": True,
            "count": len(rows),
            "data": [dict(row) for row in rows],
        }
    except Exception as error:
        return _internal_error("Run hours", error)


def _egress_number(config: dict, key: str, label: str, minimum: float, maximum: float, *, integer: bool = False) -> float | int:
    raw = config.get(key)
    try:
        numeric = float(raw)
    except (TypeError, ValueError):
        raise ValueError(f"{label} is required and must be a number.")
    if not math.isfinite(numeric) or numeric < minimum or numeric > maximum:
        raise ValueError(f"{label} must be between {minimum:g} and {maximum:g}.")
    if integer:
        if not numeric.is_integer():
            raise ValueError(f"{label} must be a whole number.")
        return int(numeric)
    return numeric


def _validate_egress_config(protocol: str, config: dict, parameter_count: int) -> dict:
    config = config if isinstance(config, dict) else {}
    if protocol == "modbus":
        register_type = str(config.get("register_type") or "holding").strip().lower()
        if register_type not in ("holding", "input"):
            raise ValueError("Choose holding registers or input registers for Modbus egress.")
        start_address = _egress_number(config, "start_address", "Start address", 0, 65535, integer=True)
        unit_id = _egress_number(config, "unit_id", "Unit ID", 0, 255, integer=True)
        interval = _egress_number(config, "update_interval_seconds", "Update interval", 0.5, 3600)
        word_order = str(config.get("word_order") or "ABCD").strip().upper()
        if word_order not in ("ABCD", "CDAB"):
            raise ValueError("Word order must be ABCD or CDAB.")
        if start_address + parameter_count * 2 - 1 > 65535:
            raise ValueError("The register map does not fit below Modbus address 65535. Lower the start address or select fewer parameters.")
        return {
            "register_type": register_type,
            "unit_id": int(unit_id),
            "start_address": int(start_address),
            "word_order": word_order,
            "update_interval_seconds": float(interval),
        }
    if protocol == "witsml":
        url = str(config.get("endpoint_url") or "").strip()
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError("Enter a valid HTTP or HTTPS WITSML endpoint URL.")
        def text_field(key: str, label: str) -> str:
            value = str(config.get(key) or "").strip()
            if not value:
                raise ValueError(f"{label} is required.")
            if len(value) > 120:
                raise ValueError(f"{label} must be 120 characters or fewer.")
            return value
        well_name = text_field("well_name", "Well name")
        wellbore_name = text_field("wellbore_name", "Wellbore name")
        log_name = text_field("log_name", "Log name")
        interval = _egress_number(config, "send_interval_seconds", "Send interval", 1, 3600)
        timeout = _egress_number(config, "timeout_seconds", "Request timeout", 1, 120)
        username = str(config.get("username") or "")
        password = str(config.get("password") or "")
        if len(username) > 255 or len(password) > 255:
            raise ValueError("WITSML credentials are too long.")
        if username and not password:
            raise ValueError("Enter a password for the WITSML username, or leave both blank.")
        return {
            "endpoint_url": url,
            "well_name": well_name,
            "wellbore_name": wellbore_name,
            "log_name": log_name,
            "send_interval_seconds": float(interval),
            "timeout_seconds": float(timeout),
            "username": username,
            "password": password,
        }
    raise ValueError("Choose Modbus TCP or WITSML as the egress format.")


async def _egress_status_data(conn) -> dict[str, Any]:
    row = await conn.fetchrow("SELECT * FROM egress_configuration WHERE id = 1")
    port = settings.modbus_egress_port if settings is not None else 5020
    if not row:
        return {
            "configured": False, "running": False, "protocol": None, "config": {},
            "parameters": [], "sent_count": 0, "last_error": None,
            "last_attempt_at": None, "last_sent_at": None, "last_status_code": None,
            "started_at": None, "stopped_at": None, "modbus_port": port,
        }
    parameter_rows = await conn.fetch(
        """
        SELECT t.tag_name, t.description, t.equipment, t.unit, t.value_kind, t.data_type
        FROM unnest($1::text[]) WITH ORDINALITY AS s(tag_name, ord)
        JOIN opc_tags t ON t.tag_name = s.tag_name
        ORDER BY s.ord
        """,
        row["parameter_names"],
    )
    config = _decode_json_value(row["config"])
    config = config if isinstance(config, dict) else {}
    if row["protocol"] == "witsml":
        password = str(config.get("password") or "")
        config = {key: value for key, value in config.items() if key != "password"}
        config["password_configured"] = bool(password)
    return {
        "configured": True,
        "protocol": row["protocol"],
        "config": config,
        "parameters": [dict(parameter) for parameter in parameter_rows],
        "running": bool(row["running"]),
        "started_at": row["started_at"],
        "stopped_at": row["stopped_at"],
        "last_attempt_at": row["last_attempt_at"],
        "last_sent_at": row["last_sent_at"],
        "last_error": row["last_error"],
        "last_status_code": row["last_status_code"],
        "sent_count": int(row["sent_count"] or 0),
        "modbus_port": port,
    }


@app.get("/api/energy/dashboard")
async def get_energy_dashboard(
    range_key: str = Query("24h", pattern="^(1h|6h|24h|3d|all|custom)$"),
    powerpack: Optional[str] = Query(None, pattern="^(GS1|GS2|GS3|GS4)$"),
    start_time: Optional[str] = Query(None),
    end_time: Optional[str] = Query(None),
):
    """Drilling-rig energy balance and power-pack drilldown for a selected range."""
    try:
        async with analytics_pool.acquire() as conn:
            data = await build_energy_dashboard(
                conn,
                range_key=range_key,
                powerpack=powerpack,
                custom_start=start_time,
                custom_end=end_time,
            )
        return {"success": True, "data": data}
    except ValueError as error:
        return JSONResponse(status_code=400, content={"success": False, "error": str(error)})
    except Exception as error:
        return _internal_error("Energy dashboard", error)


@app.get("/api/operations/current")
async def get_current_rig_operation():
    """Return the currently open derived rig operation."""
    try:
        return {"success": True, "data": await get_current_operation(db_pool)}
    except Exception as error:
        return _internal_error("Current rig operation", error)


@app.get("/api/operations/history")
async def get_rig_operation_history(
    start_time: Optional[datetime] = Query(None),
    end_time: Optional[datetime] = Query(None),
    limit: int = Query(200, ge=1, le=1000),
):
    """Return derived operation intervals and time totals for a range."""
    try:
        data = await get_operation_history(
            db_pool, start_time=start_time, end_time=end_time, limit=limit
        )
        return {"success": True, "data": data}
    except ValueError as error:
        return JSONResponse(status_code=400, content={"success": False, "error": str(error)})
    except Exception as error:
        return _internal_error("Rig operation history", error)


@app.get("/api/modbus/status", dependencies=[Depends(current_user)])
async def get_modbus_status():
    try:
        async with db_pool.acquire() as conn:
            return {"success": True, "data": await _modbus_status_data(conn)}
    except Exception as error:
        return _internal_error("Modbus status", error)


@app.put("/api/modbus/source", dependencies=[Depends(require_roles("admin", "operator"))])
async def save_modbus_source(req: ModbusSourceReq):
    try:
        normalized = _validate_modbus_source(req)
        async with db_pool.acquire() as conn:
            async with conn.transaction():
                existing = await conn.fetchrow("SELECT * FROM modbus_sources WHERE id = 1")
                map_changed = True
                if existing is None:
                    await conn.execute(
                        """
                        INSERT INTO modbus_sources
                            (id, name, host, port, unit_id, poll_interval_seconds, timeout_seconds)
                        VALUES (1, $1, $2, $3, $4, $5, $6)
                        """,
                        normalized["name"], normalized["host"], normalized["port"],
                        normalized["unit_id"], normalized["poll_interval_seconds"],
                        normalized["timeout_seconds"],
                    )
                else:
                    await conn.execute(
                        """
                        UPDATE modbus_sources
                        SET name = $1, host = $2, port = $3, unit_id = $4,
                            poll_interval_seconds = $5, timeout_seconds = $6,
                            recording = FALSE,
                            recording_stopped_at = CASE WHEN recording THEN NOW() ELSE recording_stopped_at END,
                            last_test_ok = FALSE, last_test_message = NULL, last_test_at = NULL,
                            last_error = NULL, updated_at = NOW()
                        WHERE id = 1
                        """,
                        normalized["name"], normalized["host"], normalized["port"],
                        normalized["unit_id"], normalized["poll_interval_seconds"],
                        normalized["timeout_seconds"],
                    )
                    old_rows = await conn.fetch(
                        "SELECT name, unit, register_type, address, data_type, scale, value_offset "
                        "FROM modbus_parameters WHERE source_id = 1 ORDER BY sort_order, id"
                    )
                    def signature(values):
                        return [
                            (
                                item["name"], item["unit"] or "", item["register_type"],
                                int(item["address"]), item["data_type"],
                                round(float(item["scale"]), 12), round(float(item["offset"]), 12),
                            )
                            for item in values
                        ]
                    old_signature = signature([
                        {
                            "name": row["name"], "unit": row["unit"], "register_type": row["register_type"],
                            "address": row["address"], "data_type": row["data_type"],
                            "scale": row["scale"], "offset": row["value_offset"],
                        }
                        for row in old_rows
                    ])
                    map_changed = old_signature != signature(normalized["parameters"])
                    if map_changed:
                        # The range/layout changed, so old samples no longer describe
                        # the same parameters. Deleting the map cascades those samples.
                        await conn.execute("DELETE FROM modbus_parameters WHERE source_id = 1")
                if map_changed:
                    for index, parameter in enumerate(normalized["parameters"]):
                        await conn.execute(
                            """
                            INSERT INTO modbus_parameters
                                (source_id, name, unit, register_type, address, data_type,
                                 scale, value_offset, sort_order)
                            VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8)
                            """,
                            parameter["name"], parameter["unit"], parameter["register_type"],
                            parameter["address"], parameter["data_type"], parameter["scale"],
                            parameter["offset"], index,
                        )
                status_data = await _modbus_status_data(conn)
        if modbus_recorder is not None:
            modbus_recorder.wake()
        return {"success": True, "data": status_data}
    except ValueError as error:
        return _modbus_error(400, str(error))
    except Exception as error:
        return _internal_error("Modbus source save", error)


@app.post("/api/modbus/source/test", dependencies=[Depends(require_roles("admin", "operator"))])
async def test_modbus_source():
    try:
        async with db_pool.acquire() as conn:
            source = await conn.fetchrow("SELECT * FROM modbus_sources WHERE id = 1")
            parameters = await conn.fetch(
                "SELECT * FROM modbus_parameters WHERE source_id = 1 ORDER BY sort_order, id"
            )
        if not source:
            return _modbus_error(400, "Add and save a Modbus source before testing the connection.")
        if not parameters:
            return _modbus_error(400, "Add at least one parameter before testing the connection.")
        if source["recording"]:
            return _modbus_error(409, "Stop recording before testing the connection.")
        started = time.perf_counter()
        try:
            values, latency_ms = await asyncio.to_thread(
                read_modbus_parameters, dict(source), [dict(parameter) for parameter in parameters]
            )
        except Exception as error:
            message = str(error) if isinstance(error, ModbusError) else f"Connection test failed: {error}"
            message = message[:1000]
            async with db_pool.acquire() as conn:
                await conn.execute(
                    """
                    UPDATE modbus_sources
                    SET last_test_ok = FALSE, last_test_message = $1, last_test_at = NOW(), updated_at = NOW()
                    WHERE id = 1
                    """,
                    message,
                )
                status_data = await _modbus_status_data(conn)
            status_data["test"] = {
                "ok": False, "message": message,
                "latency_ms": round((time.perf_counter() - started) * 1000, 1),
            }
            return {"success": True, "data": status_data}
        message = f"Connection successful — read {len(values)} parameter(s)."
        async with db_pool.acquire() as conn:
            await conn.execute(
                """
                UPDATE modbus_sources
                SET last_test_ok = TRUE, last_test_message = $1, last_test_at = NOW(),
                    last_error = NULL, updated_at = NOW()
                WHERE id = 1
                """,
                message,
            )
            status_data = await _modbus_status_data(conn)
        status_data["test"] = {
            "ok": True, "message": message, "latency_ms": latency_ms, "values": values,
        }
        return {"success": True, "data": status_data}
    except Exception as error:
        return _internal_error("Modbus connection test", error)


@app.post("/api/modbus/recording/start", dependencies=[Depends(require_roles("admin", "operator"))])
async def start_modbus_recording():
    try:
        async with db_pool.acquire() as conn:
            source = await conn.fetchrow("SELECT * FROM modbus_sources WHERE id = 1")
            if not source:
                return _modbus_error(400, "Add and save a Modbus source before starting recording.")
            if not source["last_test_ok"]:
                return _modbus_error(409, "Test the Modbus connection successfully before starting recording.")
            parameter_count = await conn.fetchval(
                "SELECT COUNT(*) FROM modbus_parameters WHERE source_id = 1"
            )
            if not parameter_count:
                return _modbus_error(400, "Add at least one parameter before starting recording.")
            if not source["recording"]:
                await conn.execute(
                    """
                    UPDATE modbus_sources
                    SET recording = TRUE, recording_started_at = NOW(), recording_stopped_at = NULL,
                        last_error = NULL, updated_at = NOW()
                    WHERE id = 1
                    """
                )
            status_data = await _modbus_status_data(conn)
        if modbus_recorder is not None:
            modbus_recorder.wake()
        return {"success": True, "data": status_data}
    except Exception as error:
        return _internal_error("Modbus recording start", error)


@app.post("/api/modbus/recording/stop", dependencies=[Depends(require_roles("admin", "operator"))])
async def stop_modbus_recording():
    try:
        async with db_pool.acquire() as conn:
            source = await conn.fetchrow("SELECT * FROM modbus_sources WHERE id = 1")
            if not source:
                return _modbus_error(400, "No Modbus source is configured.")
            if source["recording"]:
                await conn.execute(
                    """
                    UPDATE modbus_sources
                    SET recording = FALSE, recording_stopped_at = NOW(), updated_at = NOW()
                    WHERE id = 1
                    """
                )
            status_data = await _modbus_status_data(conn)
        if modbus_recorder is not None:
            modbus_recorder.wake()
        return {"success": True, "data": status_data}
    except Exception as error:
        return _internal_error("Modbus recording stop", error)


@app.delete("/api/modbus/source", dependencies=[Depends(require_roles("admin", "operator"))])
async def delete_modbus_source():
    try:
        async with db_pool.acquire() as conn:
            await conn.execute("DELETE FROM modbus_sources WHERE id = 1")
            status_data = await _modbus_status_data(conn)
        if modbus_recorder is not None:
            modbus_recorder.wake()
        return {"success": True, "data": status_data}
    except Exception as error:
        return _internal_error("Modbus source delete", error)


@app.get("/api/modbus/export.csv", dependencies=[Depends(current_user)])
async def export_modbus_csv():
    try:
        from fastapi.responses import Response
        async with db_pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT s.time, p.name, p.unit, p.register_type, p.address, p.data_type, s.value
                FROM modbus_samples s
                JOIN modbus_parameters p ON p.id = s.parameter_id
                WHERE p.source_id = 1
                ORDER BY s.time, p.sort_order, p.id
                """
            )
        output = io.StringIO()
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(["timestamp_utc", "parameter", "unit", "register_type", "address", "data_type", "value"])
        for row in rows:
            writer.writerow([
                row["time"].astimezone(timezone.utc).isoformat(),
                row["name"], row["unit"] or "", row["register_type"],
                row["address"], row["data_type"], f"{float(row['value']):.12g}",
            ])
        filename = f"modbus_ingest_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}.csv"
        return Response(
            content="\ufeff" + output.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except Exception as error:
        return _internal_error("Modbus CSV export", error)


@app.get("/api/egress/status", dependencies=[Depends(current_user)])
async def get_egress_status():
    try:
        async with db_pool.acquire() as conn:
            return {"success": True, "data": await _egress_status_data(conn)}
    except Exception as error:
        return _internal_error("Egress status", error)


@app.post("/api/egress/start", dependencies=[Depends(require_roles("admin", "operator"))])
async def start_egress(req: EgressStartReq):
    try:
        if egress_manager is None:
            return _modbus_error(500, "Egress runtime is not available.")
        protocol = str(req.protocol or "").strip().lower()
        if protocol not in ("modbus", "witsml"):
            raise ValueError("Choose Modbus TCP or WITSML as the egress format.")
        clean_names = []
        seen = set()
        for raw in req.parameters:
            name = str(raw or "").strip()
            if not name:
                continue
            if name in seen:
                raise ValueError(f"Parameter “{name}” was selected more than once.")
            seen.add(name)
            clean_names.append(name)
        if not 1 <= len(clean_names) <= 100:
            raise ValueError("Select between 1 and 100 parameters to send.")
        async with db_pool.acquire() as conn:
            parameter_rows = await conn.fetch(
                "SELECT tag_name, equipment, value_kind FROM opc_tags "
                "WHERE tag_name = ANY($1::text[]) AND is_active = TRUE",
                clean_names,
            )
        found = {row["tag_name"] for row in parameter_rows}
        missing = [name for name in clean_names if name not in found]
        if missing:
            raise ValueError(f"Some selected parameters are not active or not found: {', '.join(missing[:3])}.")
        if protocol == "modbus" and any(row["value_kind"] == "text" for row in parameter_rows):
            raise ValueError("Text parameters cannot be encoded by Modbus TCP egress. Deselect text parameters or choose WITSML.")
        parameter_rows.sort(key=lambda row: ((row["equipment"] or "").lower(), row["tag_name"].lower()))
        ordered_names = [row["tag_name"] for row in parameter_rows]
        config = _validate_egress_config(protocol, req.config, len(ordered_names))

        await egress_manager.stop_runtime()
        async with db_pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO egress_configuration
                    (id, protocol, parameter_names, config, running, started_at, stopped_at,
                     last_attempt_at, last_sent_at, last_error, last_status_code, sent_count, updated_at)
                VALUES (1, $1, $2::text[], $3::jsonb, TRUE, NOW(), NULL, NULL, NULL, NULL, NULL, 0, NOW())
                ON CONFLICT (id) DO UPDATE SET
                    protocol = EXCLUDED.protocol, parameter_names = EXCLUDED.parameter_names,
                    config = EXCLUDED.config, running = TRUE, started_at = NOW(), stopped_at = NULL,
                    last_attempt_at = NULL, last_sent_at = NULL, last_error = NULL,
                    last_status_code = NULL, sent_count = 0, updated_at = NOW()
                """,
                protocol, ordered_names, json.dumps(config),
            )
        try:
            await egress_manager.start_runtime(protocol, ordered_names, config)
        except Exception as start_error:
            message = str(start_error)[:1000]
            async with db_pool.acquire() as conn:
                await conn.execute(
                    "UPDATE egress_configuration SET running = FALSE, last_error = $1, updated_at = NOW() WHERE id = 1",
                    message,
                )
            return _modbus_error(400, message)
        async with db_pool.acquire() as conn:
            status_data = await _egress_status_data(conn)
        return {"success": True, "data": status_data}
    except ValueError as error:
        return _modbus_error(400, str(error))
    except Exception as error:
        return _internal_error("Egress start", error)


@app.post("/api/egress/resume", dependencies=[Depends(require_roles("admin", "operator"))])
async def resume_egress():
    try:
        if egress_manager is None:
            return _modbus_error(500, "Egress runtime is not available.")
        async with db_pool.acquire() as conn:
            row = await conn.fetchrow("SELECT * FROM egress_configuration WHERE id = 1")
        if not row:
            return _modbus_error(400, "No egress configuration is saved.")
        if row["running"]:
            async with db_pool.acquire() as conn:
                return {"success": True, "data": await _egress_status_data(conn)}
        protocol = row["protocol"]
        names = list(row["parameter_names"])
        stored_config = _decode_json_value(row["config"])
        stored_config = stored_config if isinstance(stored_config, dict) else {}
        config = _validate_egress_config(protocol, stored_config, len(names))
        await egress_manager.stop_runtime()
        try:
            await egress_manager.start_runtime(protocol, names, config)
        except Exception as start_error:
            message = str(start_error)[:1000]
            async with db_pool.acquire() as conn:
                await conn.execute(
                    "UPDATE egress_configuration SET running = FALSE, last_error = $1, updated_at = NOW() WHERE id = 1",
                    message,
                )
            return _modbus_error(400, message)
        async with db_pool.acquire() as conn:
            await conn.execute(
                """
                UPDATE egress_configuration
                SET running = TRUE, started_at = NOW(), stopped_at = NULL,
                    last_attempt_at = NULL, last_sent_at = NULL, last_error = NULL,
                    last_status_code = NULL, sent_count = 0, updated_at = NOW()
                WHERE id = 1
                """
            )
            status_data = await _egress_status_data(conn)
        return {"success": True, "data": status_data}
    except ValueError as error:
        return _modbus_error(400, str(error))
    except Exception as error:
        return _internal_error("Egress resume", error)


@app.post("/api/egress/stop", dependencies=[Depends(require_roles("admin", "operator"))])
async def stop_egress():
    try:
        async with db_pool.acquire() as conn:
            row = await conn.fetchrow("SELECT id FROM egress_configuration WHERE id = 1")
        if not row:
            return _modbus_error(400, "No egress configuration is saved.")
        if egress_manager is not None:
            await egress_manager.stop_runtime()
        async with db_pool.acquire() as conn:
            await conn.execute(
                "UPDATE egress_configuration SET running = FALSE, stopped_at = NOW(), updated_at = NOW() WHERE id = 1"
            )
            status_data = await _egress_status_data(conn)
        return {"success": True, "data": status_data}
    except Exception as error:
        return _internal_error("Egress stop", error)


@app.delete("/api/egress/configuration", dependencies=[Depends(require_roles("admin", "operator"))])
async def reset_egress_configuration():
    try:
        if egress_manager is not None:
            await egress_manager.stop_runtime()
        async with db_pool.acquire() as conn:
            await conn.execute("DELETE FROM egress_configuration WHERE id = 1")
            status_data = await _egress_status_data(conn)
        return {"success": True, "data": status_data}
    except Exception as error:
        return _internal_error("Egress reset", error)


# ------------------------------------------------------------------------------
# 3D Sensor Locator
# ------------------------------------------------------------------------------
_SENSOR_LOCATOR_MODEL_SELECT = """
    SELECT m.*, u.full_name AS uploaded_by_name,
           (SELECT COUNT(*)::int FROM sensor_locations sl
            WHERE sl.equipment_model_id = m.id) AS sensor_count
    FROM equipment_models m
    LEFT JOIN app_users u ON u.id = m.uploaded_by
"""
_SENSOR_LOCATOR_SENSOR_SELECT = """
    SELECT sl.*, cu.full_name AS created_by_name, uu.full_name AS updated_by_name
    FROM sensor_locations sl
    LEFT JOIN app_users cu ON cu.id = sl.created_by
    LEFT JOIN app_users uu ON uu.id = sl.updated_by
"""


def _sensor_locator_models_root() -> Path:
    root = Path(settings.sensor_models_dir if settings is not None else "/tmp/bore-sensor-models")
    return root.expanduser().resolve()


def _sensor_locator_write_file(path: Path, payload: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{secrets.token_hex(4)}.tmp")
    try:
        with open(temporary, "wb") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    finally:
        try:
            temporary.unlink(missing_ok=True)
        except OSError:
            pass


def _sensor_locator_gzip_path(path: Path) -> Path:
    return path.with_name(path.name + ".gz")


def _sensor_locator_remove_file(path: Path) -> None:
    for target in (path, _sensor_locator_gzip_path(path)):
        try:
            target.unlink(missing_ok=True)
        except OSError as error:
            logger.warning("Could not delete sensor locator model file %s: %s", target, error)


def _sensor_locator_model_fields(name: Any, description: Any) -> tuple[str, str]:
    clean_name = " ".join(str(name or "").split())
    if not clean_name:
        raise HTTPException(status_code=400, detail="Give the equipment model a name.")
    if len(clean_name) > 120:
        raise HTTPException(status_code=400, detail="Equipment model name must be 120 characters or fewer.")
    clean_description = str(description or "").strip()
    if len(clean_description) > 1000:
        raise HTTPException(status_code=400, detail="Equipment description must be 1,000 characters or fewer.")
    return clean_name, clean_description


def _sensor_locator_sensor_fields(
    sensor_tag: Any, name: Any, description: Any, x: Any, y: Any, z: Any
) -> tuple[str, str, str, float, float, float]:
    clean_tag = " ".join(str(sensor_tag or "").split())
    if not clean_tag:
        raise HTTPException(status_code=400, detail="Enter a sensor tag or ID.")
    if len(clean_tag) > 80:
        raise HTTPException(status_code=400, detail="Sensor tag / ID must be 80 characters or fewer.")
    clean_name = " ".join(str(name or "").split())
    if not clean_name:
        raise HTTPException(status_code=400, detail="Give the sensor a name.")
    if len(clean_name) > 140:
        raise HTTPException(status_code=400, detail="Sensor name must be 140 characters or fewer.")
    clean_description = str(description or "").strip()
    if len(clean_description) > 1000:
        raise HTTPException(status_code=400, detail="Sensor notes must be 1,000 characters or fewer.")
    try:
        coordinates = (float(x), float(y), float(z))
    except (TypeError, ValueError) as error:
        raise HTTPException(status_code=400, detail="Sensor coordinates must be numbers.") from error
    if not all(math.isfinite(value) for value in coordinates):
        raise HTTPException(status_code=400, detail="Sensor coordinates must be finite numbers.")
    if any(abs(value) > 1_000_000 for value in coordinates):
        raise HTTPException(status_code=400, detail="Sensor coordinates are outside the supported range.")
    return clean_tag, clean_name, clean_description, coordinates[0], coordinates[1], coordinates[2]


def _sensor_locator_model_payload(row) -> dict[str, Any]:
    data = dict(row)
    optimization = _decode_json_value(data.get("optimization"))
    return {
        "id": data["id"],
        "name": data["name"],
        "description": data["description"],
        "original_filename": data["original_filename"],
        "content_type": data["content_type"],
        "file_size": data["file_size"],
        "original_size": data["original_size"],
        "sha256": data["sha256"],
        "optimization": optimization if isinstance(optimization, dict) else {},
        "uploaded_by_name": data.get("uploaded_by_name"),
        "created_at": data["created_at"],
        "updated_at": data["updated_at"],
        "sensor_count": int(data.get("sensor_count") or 0),
    }


def _sensor_locator_sensor_payload(row) -> dict[str, Any]:
    data = dict(row)
    return {
        "id": data["id"],
        "equipment_model_id": data["equipment_model_id"],
        "sensor_tag": data["sensor_tag"],
        "name": data["name"],
        "description": data["description"],
        "x": data["x"],
        "y": data["y"],
        "z": data["z"],
        "placed": data.get("placed_at") is not None,
        "placed_at": data.get("placed_at"),
        "created_by_name": data.get("created_by_name"),
        "updated_by_name": data.get("updated_by_name"),
        "created_at": data["created_at"],
        "updated_at": data["updated_at"],
    }


@app.get("/api/sensor-locator/catalog", dependencies=[Depends(current_user)])
async def get_sensor_locator_catalog():
    try:
        async with db_pool.acquire() as conn:
            model_rows = await conn.fetch(
                _SENSOR_LOCATOR_MODEL_SELECT + " ORDER BY LOWER(m.name), m.id"
            )
            sensor_rows = await conn.fetch(
                _SENSOR_LOCATOR_SENSOR_SELECT + " ORDER BY LOWER(sl.name), sl.id"
            )
        models = [_sensor_locator_model_payload(row) for row in model_rows]
        sensors = [_sensor_locator_sensor_payload(row) for row in sensor_rows]
        return {
            "success": True,
            "data": {
                "models": models,
                "sensors": sensors,
                "totals": {"models": len(models), "sensors": len(sensors)},
            },
        }
    except Exception as error:
        return _internal_error("Sensor locator catalog", error)


@app.post("/api/sensor-locator/models")
async def upload_sensor_locator_model(
    file: UploadFile = File(...),
    name: str = Form(""),
    description: str = Form(""),
    admin=Depends(require_varun_admin),
):
    path: Optional[Path] = None
    try:
        filename = os.path.basename((file.filename or "").replace("\\", "/")).strip()
        if not filename.lower().endswith(".glb"):
            raise HTTPException(status_code=400, detail="Only binary glTF (.glb) equipment models can be uploaded.")
        if not name.strip():
            name = re.sub(r"[_-]+", " ", Path(filename).stem).strip()
        clean_name, clean_description = _sensor_locator_model_fields(name, description)

        raw = await file.read(MAX_GLB_UPLOAD_BYTES + 1)
        if len(raw) > MAX_GLB_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"GLB file is too large. Maximum upload size is {MAX_GLB_UPLOAD_BYTES // (1024 * 1024)} MB.",
            )
        if not raw:
            raise HTTPException(status_code=400, detail="The selected GLB file is empty.")
        try:
            optimized, stats = await asyncio.to_thread(optimize_glb_for_web, raw)
        except GlbOptimizationError as error:
            raise HTTPException(status_code=400, detail=str(error)) from error

        root = _sensor_locator_models_root()
        stored_filename = f"{secrets.token_hex(16)}.glb"
        path = root / stored_filename
        await asyncio.to_thread(_sensor_locator_write_file, path, optimized)
        try:
            # Store a pre-compressed copy once so every download skips on-the-fly gzip CPU work.
            compressed = await asyncio.to_thread(gzip.compress, optimized, 6)
            await asyncio.to_thread(_sensor_locator_write_file, _sensor_locator_gzip_path(path), compressed)
        except Exception as error:
            logger.warning("Could not pre-compress sensor locator model %s: %s", path, error)
        try:
            async with db_pool.acquire() as conn:
                async with conn.transaction():
                    new_id = await conn.fetchval(
                        """
                        INSERT INTO equipment_models (
                            name, description, original_filename, stored_filename,
                            content_type, file_size, original_size, sha256,
                            optimization, uploaded_by
                        ) VALUES ($1, $2, $3, $4, 'model/gltf-binary', $5, $6, $7, $8::jsonb, $9)
                        RETURNING id
                        """,
                        clean_name,
                        clean_description,
                        filename[:255],
                        stored_filename,
                        len(optimized),
                        len(raw),
                        hashlib.sha256(optimized).hexdigest(),
                        json.dumps(stats),
                        admin["id"],
                    )
                    row = await conn.fetchrow(
                        _SENSOR_LOCATOR_MODEL_SELECT + " WHERE m.id = $1", new_id
                    )
        except asyncpg.exceptions.UniqueViolationError as error:
            if path is not None:
                await asyncio.to_thread(_sensor_locator_remove_file, path)
            raise HTTPException(
                status_code=409, detail="An equipment model with this name already exists."
            ) from error
        except Exception:
            if path is not None:
                await asyncio.to_thread(_sensor_locator_remove_file, path)
            raise
        return {"success": True, "data": {"model": _sensor_locator_model_payload(row)}}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("Sensor locator model upload", error)


@app.patch("/api/sensor-locator/models/{model_id}", dependencies=[Depends(require_varun_admin)])
async def update_sensor_locator_model(model_id: int, req: SensorLocatorModelUpdateReq):
    try:
        clean_name, clean_description = _sensor_locator_model_fields(req.name, req.description)
        try:
            async with db_pool.acquire() as conn:
                updated_id = await conn.fetchval(
                    """
                    UPDATE equipment_models
                    SET name = $2, description = $3, updated_at = NOW()
                    WHERE id = $1
                    RETURNING id
                    """,
                    model_id,
                    clean_name,
                    clean_description,
                )
                if updated_id is None:
                    raise HTTPException(status_code=404, detail="Equipment model not found.")
                row = await conn.fetchrow(
                    _SENSOR_LOCATOR_MODEL_SELECT + " WHERE m.id = $1", model_id
                )
        except asyncpg.exceptions.UniqueViolationError as error:
            raise HTTPException(
                status_code=409, detail="An equipment model with this name already exists."
            ) from error
        return {"success": True, "data": {"model": _sensor_locator_model_payload(row)}}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("Sensor locator model update", error)


@app.delete("/api/sensor-locator/models/{model_id}", dependencies=[Depends(require_varun_admin)])
async def delete_sensor_locator_model(model_id: int):
    try:
        removed_path: Optional[Path] = None
        async with db_pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT id, stored_filename FROM equipment_models WHERE id = $1", model_id
            )
            if row is None:
                raise HTTPException(status_code=404, detail="Equipment model not found.")
            sensor_count = await conn.fetchval(
                "SELECT COUNT(*)::int FROM sensor_locations WHERE equipment_model_id = $1", model_id
            )
            await conn.execute("DELETE FROM equipment_models WHERE id = $1", model_id)
            filename = os.path.basename(row["stored_filename"])
            if filename and filename == row["stored_filename"]:
                removed_path = _sensor_locator_models_root() / filename
        if removed_path is not None:
            await asyncio.to_thread(_sensor_locator_remove_file, removed_path)
        return {
            "success": True,
            "data": {"id": model_id, "deleted_sensors": int(sensor_count or 0)},
        }
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("Sensor locator model delete", error)


@app.get("/api/sensor-locator/models/{model_id}/file", dependencies=[Depends(current_user)])
async def get_sensor_locator_model_file(model_id: int, request: Request):
    try:
        async with db_pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT stored_filename, sha256 FROM equipment_models WHERE id = $1", model_id
            )
        if row is None:
            raise HTTPException(status_code=404, detail="Equipment model not found.")
        filename = os.path.basename(row["stored_filename"])
        if not filename or filename != row["stored_filename"]:
            raise HTTPException(status_code=404, detail="Equipment model file not found.")
        root = _sensor_locator_models_root()
        path = (root / filename).resolve()
        if root not in path.parents or not path.is_file():
            raise HTTPException(status_code=404, detail="Equipment model file not found.")
        accepts_gzip = "gzip" in (request.headers.get("accept-encoding") or "").lower()
        gzip_path = _sensor_locator_gzip_path(path)
        use_gzip = accepts_gzip and gzip_path.is_file()
        etag = f'"{row["sha256"]}{"-gzip" if use_gzip else ""}"'
        headers = {
            "Cache-Control": "private, max-age=300, must-revalidate",
            "ETag": etag,
            "Vary": "Accept-Encoding",
            "Content-Disposition": f'inline; filename="{filename}"',
        }
        if request.headers.get("if-none-match") == etag:
            return Response(status_code=304, headers=headers)
        if use_gzip:
            headers["Content-Encoding"] = "gzip"
            return FileResponse(gzip_path, media_type="model/gltf-binary", headers=headers)
        return FileResponse(path, media_type="model/gltf-binary", headers=headers)
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("Sensor locator model file", error)


@app.post("/api/sensor-locator/models/{model_id}/sensors")
async def create_sensor_location(
    model_id: int,
    req: SensorLocationCreateReq,
    admin=Depends(require_varun_admin),
):
    try:
        sensor_tag, name, description, x, y, z = _sensor_locator_sensor_fields(
            req.sensor_tag, req.name, req.description, req.x, req.y, req.z
        )
        try:
            async with db_pool.acquire() as conn:
                async with conn.transaction():
                    model_exists = await conn.fetchval(
                        "SELECT 1 FROM equipment_models WHERE id = $1", model_id
                    )
                    if not model_exists:
                        raise HTTPException(status_code=404, detail="Equipment model not found.")
                    new_id = await conn.fetchval(
                        """
                        INSERT INTO sensor_locations (
                            equipment_model_id, sensor_tag, name, description,
                            x, y, z, created_by, updated_by
                        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
                        RETURNING id
                        """,
                        model_id,
                        sensor_tag,
                        name,
                        description,
                        x,
                        y,
                        z,
                        admin["id"],
                    )
                    row = await conn.fetchrow(
                        _SENSOR_LOCATOR_SENSOR_SELECT + " WHERE sl.id = $1", new_id
                    )
        except asyncpg.exceptions.UniqueViolationError as error:
            raise HTTPException(
                status_code=409,
                detail=f'Sensor tag / ID "{sensor_tag}" is already mapped on this equipment.',
            ) from error
        return {"success": True, "data": {"sensor": _sensor_locator_sensor_payload(row)}}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("Sensor location create", error)


@app.patch("/api/sensor-locator/sensors/{sensor_id}", dependencies=[Depends(require_varun_admin)])
async def update_sensor_location(
    sensor_id: int,
    req: SensorLocationUpdateReq,
    admin=Depends(require_varun_admin),
):
    try:
        try:
            async with db_pool.acquire() as conn:
                existing = await conn.fetchrow(
                    "SELECT * FROM sensor_locations WHERE id = $1 FOR UPDATE", sensor_id
                )
                if existing is None:
                    raise HTTPException(status_code=404, detail="Sensor location not found.")
                sensor_tag, name, description, x, y, z = _sensor_locator_sensor_fields(
                    existing["sensor_tag"] if req.sensor_tag is None else req.sensor_tag,
                    existing["name"] if req.name is None else req.name,
                    existing["description"] if req.description is None else req.description,
                    existing["x"] if req.x is None else req.x,
                    existing["y"] if req.y is None else req.y,
                    existing["z"] if req.z is None else req.z,
                )
                await conn.execute(
                    """
                    UPDATE sensor_locations
                    SET sensor_tag = $2, name = $3, description = $4,
                        x = $5, y = $6, z = $7, updated_by = $8, updated_at = NOW(),
                        placed_at = CASE WHEN $9 THEN NOW() ELSE placed_at END
                    WHERE id = $1
                    """,
                    sensor_id,
                    sensor_tag,
                    name,
                    description,
                    x,
                    y,
                    z,
                    admin["id"],
                    bool(req.place),
                )
                row = await conn.fetchrow(
                    _SENSOR_LOCATOR_SENSOR_SELECT + " WHERE sl.id = $1", sensor_id
                )
        except asyncpg.exceptions.UniqueViolationError as error:
            raise HTTPException(
                status_code=409,
                detail='Another sensor on this equipment already uses that tag / ID.',
            ) from error
        return {"success": True, "data": {"sensor": _sensor_locator_sensor_payload(row)}}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("Sensor location update", error)


@app.delete("/api/sensor-locator/sensors/{sensor_id}", dependencies=[Depends(require_varun_admin)])
async def delete_sensor_location(sensor_id: int):
    try:
        async with db_pool.acquire() as conn:
            deleted = await conn.fetchval(
                "DELETE FROM sensor_locations WHERE id = $1 RETURNING id", sensor_id
            )
        if deleted is None:
            raise HTTPException(status_code=404, detail="Sensor location not found.")
        return {"success": True, "data": {"id": sensor_id}}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("Sensor location delete", error)


@app.get("/api/sequence-status", dependencies=[Depends(current_user)])
async def get_sequence_status():
    """Current / last-error steps for all equipment sequences, grouped by equipment."""
    try:
        async with db_pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT t.tag_name, t.description, t.equipment, t.unit,
                       t.logging_tier, t.is_active, t.value_kind,
                       c.value AS current_value, c.time AS current_observed_at,
                       c.quality_code
                FROM opc_tags t
                LEFT JOIN tag_current c ON c.tag_name = t.tag_name
                WHERE t.tag_name ILIKE '%step%'
                ORDER BY t.equipment, t.tag_name
                """
            )
        sequences = build_sequence_groups([dict(row) for row in rows])
        return {
            "success": True,
            "data": {
                "generated_at": datetime.now(timezone.utc).isoformat(),
                "sequences": sequences,
            },
        }
    except Exception as error:
        return _internal_error("Sequence status", error)


@app.get("/api/sequence-photos", dependencies=[Depends(current_user)])
async def get_sequence_photos():
    """Photo manifest. Files are optional and can be added later without a rebuild."""
    try:
        root = settings.sequence_photos_dir if settings is not None else "/var/lib/bore/sequence-photos"
        return {"success": True, "data": {"items": scan_sequence_photos(root)}}
    except Exception as error:
        return _internal_error("Sequence photo manifest", error)


@app.get("/api/sequence-photos/file/{equipment}/{sequence_key}/{kind}/{filename}", dependencies=[Depends(current_user)])
async def get_sequence_photo_file(equipment: str, sequence_key: str, kind: str, filename: str):
    try:
        if kind not in PHOTO_KINDS:
            raise HTTPException(status_code=404, detail="Sequence photo not found.")
        for part in (equipment, sequence_key, filename):
            if not part or part in (".", "..") or "/" in part or "\\" in part or "\x00" in part:
                raise HTTPException(status_code=404, detail="Sequence photo not found.")
        root = Path(settings.sequence_photos_dir if settings is not None else "/var/lib/bore/sequence-photos").resolve()
        folder = root / equipment / sequence_key / kind if kind != "details" else root / equipment / sequence_key
        path = (folder / filename).resolve()
        if root not in path.parents or not path.is_file():
            raise HTTPException(status_code=404, detail="Sequence photo not found.")
        media_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        return FileResponse(path, media_type=media_type)
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("Sequence photo", error)


@app.get("/api/tags/configured", dependencies=[Depends(current_user)])
async def get_configured_tags():
    try:
        async with db_pool.acquire() as conn:
            records = await conn.fetch("""
                SELECT m.id, m.tag_name, m.node_path, m.category, m.equipment,
                       m.type, m.description, m.unit, m.logging_tier, m.is_active,
                       m.data_type, m.value_kind,
                       c.time AS last_reported_at
                FROM opc_tags m
                LEFT JOIN tag_current c ON c.tag_name = m.tag_name
                WHERE COALESCE(m.is_active, TRUE)
                ORDER BY m.tag_name
            """)
        return {"success": True, "data": [dict(r) for r in records]}
    except Exception as e:
        return _internal_error("API request", e)


@app.get("/api/wells", dependencies=[Depends(current_user)])
async def list_wells(limit: int = Query(500, ge=1, le=1000)):
    try:
        async with db_pool.acquire() as conn:
            records = await conn.fetch("""
                SELECT w.id AS well_record_id, w.well_name,
                       w.location, w.created_at,
                       COUNT(s.id)::integer AS session_count,
                       MAX(s.started_at) AS last_session_at
                FROM wells w
                LEFT JOIN ingestion_sessions s ON s.well_id = w.id
                GROUP BY w.id
                ORDER BY w.created_at DESC
                LIMIT $1
            """, limit)
        return {"success": True, "data": [dict(record) for record in records]}
    except Exception as error:
        return _internal_error("API request", error)


@app.get("/api/sessions", dependencies=[Depends(current_user)])
async def list_sessions(
    well_id: Optional[int] = Query(None, ge=1),
    limit: int = Query(500, ge=1, le=1000),
    offset: int = Query(0, ge=0, le=100000),
):
    try:
        params = []
        condition = ""
        if well_id is not None:
            params.append(well_id)
            condition = "WHERE s.well_id = $1"
        params.extend([limit + 1, offset])
        limit_index, offset_index = len(params) - 1, len(params)
        async with db_pool.acquire() as conn:
            records = await conn.fetch(f"""
                SELECT s.id AS session_id, s.well_id AS well_record_id,
                       w.well_name,
                       s.status, s.started_at, s.ended_at, s.tags_source,
                       s.tag_count, s.metadata
                FROM ingestion_sessions s
                JOIN wells w ON w.id = s.well_id
                {condition}
                ORDER BY s.started_at DESC, s.id DESC
                LIMIT ${limit_index} OFFSET ${offset_index}
            """, *params)
        has_more = len(records) > limit
        records = records[:limit]
        next_offset = offset + len(records) if has_more and offset + len(records) <= 100000 else None
        return {
            "success": True,
            "count": len(records),
            "data": [dict(record) for record in records],
            "has_more": has_more,
            "next_offset": next_offset,
        }
    except Exception as error:
        return _internal_error("API request", error)


@app.get("/api/setup/current", dependencies=[Depends(current_user)])
async def get_setup_current(
    equipment: Optional[str] = None,
    tag_type: Optional[str] = None,
    search: Optional[str] = None,
    only_unreachable: bool = False,
    summary: bool = False,
):
    try:
        if summary:
            async with db_pool.acquire() as conn:
                availability_state = await conn.fetchval(
                    "SELECT state FROM ingestion_availability WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1"
                )
                last_observed_at = await conn.fetchval(
                    "SELECT MAX(observed_at) FROM setup_current"
                )
            return {
                "success": True,
                "availability_state": availability_state or "ingestor_offline",
                "last_observed_at": last_observed_at,
            }

        conditions = []
        params: list[Any] = []

        def add_cond(sql: str, val: Any) -> None:
            params.append(val)
            conditions.append(sql.format(index=len(params)))

        if equipment:
            add_cond("t.equipment = ${index}", equipment.strip())
        if tag_type:
            add_cond("t.type = ${index}", tag_type.strip())
        if search:
            add_cond(
                "(s.tag_name ILIKE ${index} OR COALESCE(t.description, '') ILIKE ${index})",
                f"%{search.strip()}%",
            )
        if only_unreachable:
            add_cond("s.value = ${index}::jsonb", json.dumps(UNREACHABLE_VALUE))

        where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
        async with db_pool.acquire() as conn:
            records = await conn.fetch(
                f"""
                SELECT s.tag_name, s.value, s.observed_at, s.quality_code, s.source_timestamp,
                       t.equipment, t.type AS tag_type, t.description, t.unit,
                       t.data_type, t.value_kind
                FROM setup_current s
                LEFT JOIN opc_tags t ON t.tag_name = s.tag_name
                {where_sql}
                ORDER BY COALESCE(t.equipment, ''), s.tag_name ASC
                """,
                *params,
            )
            availability_state = await conn.fetchval(
                "SELECT state FROM ingestion_availability WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1"
            )
        data = []
        for r in records:
            row = dict(r)
            val = _decode_json_value(row["value"])
            row["value"] = val
            # Kept for compatibility with legacy rows created before Phase 0.5.
            # New bad-quality/unreachable readings no longer write this sentinel.
            row["unreachable"] = val == UNREACHABLE_VALUE
            data.append(row)
        return {
            "success": True,
            "count": len(data),
            "data": data,
            "availability_state": availability_state or "ingestor_offline",
        }
    except Exception as error:
        return _internal_error("Setup current", error)


@app.get("/api/setup/latest-changes", dependencies=[Depends(current_user)])
async def get_latest_setup_changes(limit: int = Query(10, ge=1, le=100)):
    """Return the most recent actual Tier 3 setup value changes."""
    try:
        async with db_pool.acquire() as conn:
            records = await conn.fetch(
                """
                SELECT l.id, l.tag_name, l.old_value, l.new_value, l.observed_at,
                       l.event_type, t.equipment, t.description, t.unit, t.value_kind
                FROM setup_change_log l
                LEFT JOIN opc_tags t ON t.tag_name = l.tag_name
                WHERE l.event_type = 'change'
                  AND l.new_value <> $2::jsonb
                ORDER BY l.observed_at DESC, l.id DESC
                LIMIT $1
                """,
                limit,
                json.dumps(UNREACHABLE_VALUE),
            )
        data = []
        for record in records:
            item = dict(record)
            item["old_value"] = _decode_json_value(item["old_value"])
            item["new_value"] = _decode_json_value(item["new_value"])
            data.append(item)
        return {"success": True, "count": len(data), "data": data}
    except Exception as error:
        return _internal_error("Latest setup changes", error)


@app.get("/api/setup/equipment", dependencies=[Depends(current_user)])
async def get_setup_equipment():
    """List equipment names from opc_tags, including their Tier 3 setup-tag counts."""
    try:
        async with db_pool.acquire() as conn:
            records = await conn.fetch(
                """
                SELECT btrim(t.equipment) AS equipment,
                       COUNT(*) FILTER (WHERE t.logging_tier = 3)::integer AS setup_tag_count,
                       COUNT(*)::integer AS tag_count
                FROM opc_tags t
                WHERE COALESCE(t.is_active, TRUE)
                  AND t.equipment IS NOT NULL
                  AND btrim(t.equipment) <> ''
                GROUP BY btrim(t.equipment)
                ORDER BY equipment ASC
                """
            )
        return {"success": True, "count": len(records), "data": [dict(row) for row in records]}
    except Exception as error:
        return _internal_error("Setup equipment", error)


@app.get("/api/setup/equipment/{equipment}/tags", dependencies=[Depends(current_user)])
async def get_setup_equipment_tags(equipment: str):
    """Return each setup tag for an equipment unit with its last three recorded values."""
    equipment_name = equipment.strip()
    try:
        async with db_pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT t.tag_name, t.node_path, t.category, t.equipment,
                       t.type AS tag_type, t.description, t.unit, t.logging_tier,
                       t.data_type, t.value_kind,
                       s.value AS current_value, s.observed_at AS current_observed_at
                FROM opc_tags t
                LEFT JOIN setup_current s ON s.tag_name = t.tag_name
                WHERE btrim(t.equipment) = $1
                  AND COALESCE(t.is_active, TRUE)
                  AND t.logging_tier = 3
                ORDER BY t.tag_name ASC
                """,
                equipment_name,
            )
            if not rows:
                return {"success": True, "equipment": equipment_name, "count": 0, "data": []}

            tag_names = [row["tag_name"] for row in rows]
            history_rows = await conn.fetch(
                """
                SELECT tag_name, id, observed_at, event_type, old_value, new_value,
                       history_count
                FROM (
                    SELECT l.tag_name, l.id, l.observed_at, l.event_type,
                           l.old_value, l.new_value,
                           ROW_NUMBER() OVER (
                               PARTITION BY l.tag_name
                               ORDER BY l.observed_at DESC, l.id DESC
                           ) AS rn,
                           COUNT(*) OVER (PARTITION BY l.tag_name)::integer AS history_count
                    FROM setup_change_log l
                    WHERE l.tag_name = ANY($1::text[])
                      AND l.new_value <> $2::jsonb
                ) ranked
                WHERE rn <= 3
                ORDER BY tag_name ASC, observed_at DESC, id DESC
                """,
                tag_names,
                json.dumps(UNREACHABLE_VALUE),
            )

        recent_by_tag: dict[str, list[dict[str, Any]]] = {}
        history_counts: dict[str, int] = {}
        for history in history_rows:
            entry = {
                "id": history["id"],
                "observed_at": history["observed_at"],
                "event_type": history["event_type"],
                "old_value": _decode_json_value(history["old_value"]),
                "new_value": _decode_json_value(history["new_value"]),
            }
            recent_by_tag.setdefault(history["tag_name"], []).append(entry)
            history_counts[history["tag_name"]] = history["history_count"]

        data = []
        for row in rows:
            item = dict(row)
            item["current_value"] = _decode_json_value(item["current_value"])
            item["recent_values"] = recent_by_tag.get(item["tag_name"], [])
            item["history_count"] = history_counts.get(item["tag_name"], 0)
            if not item["recent_values"] and item["current_value"] is not None:
                item["recent_values"] = [
                    {
                        "id": None,
                        "observed_at": item["current_observed_at"],
                        "event_type": "current",
                        "old_value": None,
                        "new_value": item["current_value"],
                    }
                ]
            data.append(item)

        return {"success": True, "equipment": equipment_name, "count": len(data), "data": data}
    except Exception as error:
        return _internal_error("Setup equipment tags", error)


@app.get("/api/equipment/status", dependencies=[Depends(current_user)])
async def get_equipment_status(
    stale_seconds: int = Query(300, ge=10, le=86400),
):
    """Aggregate live health, freshness, and OPC quality across all rig equipment."""
    try:
        async with db_pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT COALESCE(m.equipment, 'UNASSIGNED') AS equipment,
                       COUNT(*)::integer AS total_tags,
                       COUNT(*) FILTER (WHERE COALESCE(m.is_active, TRUE))::integer AS active_tags,
                       COUNT(COALESCE(c.time, s.observed_at))::integer AS reporting_tags,
                       COUNT(*) FILTER (
                           WHERE (c.tag_name IS NOT NULL AND (c.quality_code IS NULL OR (c.quality_code & 2147483648) = 0))
                              OR (s.tag_name IS NOT NULL AND s.value <> '"Unreachable"'::jsonb
                                  AND (s.quality_code IS NULL OR (s.quality_code & 2147483648) = 0))
                       )::integer AS good_quality_tags,
                       COUNT(*) FILTER (
                           WHERE (c.quality_code IS NOT NULL AND (c.quality_code & 2147483648) <> 0)
                              OR (s.quality_code IS NOT NULL AND (s.quality_code & 2147483648) <> 0)
                       )::integer AS bad_quality_tags,
                       COUNT(*) FILTER (
                           WHERE s.value = '"Unreachable"'::jsonb
                       )::integer AS unreachable_setup_tags,
                       COUNT(*) FILTER (
                           WHERE m.logging_tier IN (1, 2)
                             AND COALESCE(m.is_active, TRUE)
                             AND (c.time IS NULL OR c.time < NOW() - ($1 * INTERVAL '1 second'))
                       )::integer AS stale_telemetry_tags,
                       MAX(GREATEST(c.time, s.observed_at)) AS last_seen_at
                FROM opc_tags m
                LEFT JOIN tag_current c ON c.tag_name = m.tag_name
                LEFT JOIN setup_current s ON s.tag_name = m.tag_name
                WHERE COALESCE(m.is_active, TRUE)
                GROUP BY COALESCE(m.equipment, 'UNASSIGNED')
                ORDER BY equipment ASC
                """,
                stale_seconds,
            )
        items = []
        for r in rows:
            item = dict(r)
            if item["reporting_tags"] == 0:
                status = "unknown"
            elif item["bad_quality_tags"] > 0 or item["unreachable_setup_tags"] > 0:
                status = "degraded"
            elif item["active_tags"] > 0 and item["stale_telemetry_tags"] == item["active_tags"]:
                status = "stale"
            else:
                status = "ok"
            item["status"] = status
            items.append(item)
        return {"success": True, "count": len(items), "data": items}
    except Exception as error:
        return _internal_error("Equipment status", error)


@app.get("/api/equipment/{equipment}/tags", dependencies=[Depends(current_user)])
async def get_equipment_tags(
    equipment: str,
    tag_type: Optional[str] = None,
):
    """Return all active tags and latest values for one equipment unit (e.g. VPH, ETD, PCT)."""
    try:
        params: list[Any] = [equipment.strip()]
        type_cond = ""
        if tag_type:
            params.append(tag_type.strip())
            type_cond = "AND m.type = $2"
        async with db_pool.acquire() as conn:
            rows = await conn.fetch(
                f"""
                SELECT m.id, m.tag_name, m.node_path, m.category, m.equipment,
                       m.type AS tag_type, m.description, m.unit, m.logging_tier,
                       m.data_type, m.value_kind,
                       COALESCE(s.value, c.value_json, to_jsonb(c.value)) AS value,
                       COALESCE(s.observed_at, c.time) AS observed_at,
                       COALESCE(s.quality_code, c.quality_code) AS quality_code,
                       COALESCE(s.source_timestamp, c.source_timestamp) AS source_timestamp
                FROM opc_tags m
                LEFT JOIN tag_current c ON c.tag_name = m.tag_name
                LEFT JOIN setup_current s ON s.tag_name = m.tag_name
                WHERE m.equipment = $1
                  AND COALESCE(m.is_active, TRUE)
                  {type_cond}
                ORDER BY m.logging_tier ASC, m.tag_name ASC
                """,
                *params,
            )
        data = []
        for r in rows:
            item = dict(r)
            item["value"] = _decode_json_value(item["value"])
            data.append(item)
        return {"success": True, "count": len(data), "data": data}
    except Exception as error:
        return _internal_error("Equipment tags", error)


@app.get("/api/setup-history")
async def get_setup_history(
    well_id: Optional[int] = Query(None, ge=1),
    session_id: Optional[int] = Query(None, ge=1),
    tag_name: Optional[str] = None,
    equipment: Optional[str] = None,
    tag_type: Optional[str] = None,
    exclude_unreachable: bool = False,
    start_time: Optional[datetime] = None,
    end_time: Optional[datetime] = None,
    limit: int = Query(500, ge=1, le=5000),
    offset: int = Query(0, ge=0, le=1000000),
):
    start_time = _ensure_utc(start_time)
    end_time = _ensure_utc(end_time)
    if start_time is not None and end_time is not None and start_time > end_time:
        raise HTTPException(status_code=400, detail="start_time must not be after end_time.")
    try:
        async with db_pool.acquire() as conn:
            conditions = []
            params = []

            def add_condition(sql, value):
                params.append(value)
                conditions.append(sql.format(index=len(params)))

            if tag_name:
                add_condition("l.tag_name = ${index}", tag_name)
            if equipment:
                add_condition("t.equipment = ${index}", equipment.strip())
            if tag_type:
                add_condition("t.type = ${index}", tag_type.strip())
            if exclude_unreachable:
                add_condition(
                    "l.new_value <> ${index}::jsonb", json.dumps(UNREACHABLE_VALUE)
                )
            if start_time is not None:
                add_condition("l.observed_at >= ${index}::timestamptz", start_time)
            if end_time is not None:
                add_condition("l.observed_at <= ${index}::timestamptz", end_time)

            if session_id is not None or well_id is not None:
                windows = await _resolve_session_windows(
                    conn, well_id=well_id, session_id=session_id
                )
                window_clauses = []
                if session_id is not None:
                    params.append(session_id)
                    window_clauses.append(f"l.session_id = ${len(params)}")
                elif well_id is not None:
                    params.append(well_id)
                    window_clauses.append(f"l.well_id = ${len(params)}")
                for window in windows:
                    params.append(window["started_at"])
                    s_idx = len(params)
                    if window["ended_at"] is not None:
                        params.append(window["ended_at"])
                        e_idx = len(params)
                        window_clauses.append(
                            f"(l.observed_at >= ${s_idx}::timestamptz AND l.observed_at <= ${e_idx}::timestamptz)"
                        )
                    else:
                        window_clauses.append(f"(l.observed_at >= ${s_idx}::timestamptz)")
                conditions.append("(" + " OR ".join(window_clauses) + ")")

            params.extend([limit + 1, offset])
            limit_index, offset_index = len(params) - 1, len(params)
            records = await conn.fetch(f"""
                SELECT l.id, l.session_id, l.well_id, l.tag_name, l.observed_at,
                       l.event_type, l.old_value, l.new_value, l.quality_code,
                       l.source_timestamp,
                       t.equipment, t.type AS tag_type, t.description, t.unit, t.value_kind
                FROM setup_change_log l
                LEFT JOIN opc_tags t ON t.tag_name = l.tag_name
                {"WHERE " + " AND ".join(conditions) if conditions else ""}
                ORDER BY l.observed_at DESC, l.id DESC
                LIMIT ${limit_index} OFFSET ${offset_index}
            """, *params)
        has_more = len(records) > limit
        records = records[:limit]
        data = [dict(record) for record in records]
        for record in data:
            record["old_value"] = _decode_json_value(record["old_value"])
            record["new_value"] = _decode_json_value(record["new_value"])
        next_offset = offset + len(records) if has_more and offset + len(records) <= 1000000 else None
        return {
            "success": True,
            "count": len(records),
            "data": data,
            "has_more": has_more,
            "next_offset": next_offset,
        }
    except Exception as error:
        return _internal_error("API request", error)


def _json_text(value: Any) -> str:
    if isinstance(value, str):
        return value
    return json.dumps(value, separators=(",", ":"))


def _gto_response(record) -> dict:
    item = dict(record)
    item["data"] = _decode_json_value(item.get("data"))
    if "parsed_fields" in item:
        item["parsed_fields"] = _decode_json_value(item.get("parsed_fields"))
    storage_path = item.pop("storage_path", None)
    item["has_pdf"] = bool(storage_path)
    extracted = item.pop("extracted_text", None)
    if extracted:
        item["text_preview"] = extracted[:1000]
    return item


async def _refresh_live_tag_equipment_map() -> None:
    if db_pool is None or live_hub is None:
        return
    try:
        async with db_pool.acquire() as conn:
            rows = await conn.fetch(
                "SELECT tag_name, equipment FROM opc_tags WHERE equipment IS NOT NULL"
            )
        live_hub.set_tag_equipment_map(
            {row["tag_name"]: row["equipment"] for row in rows if row["equipment"]}
        )
    except Exception:
        logger.debug("Could not refresh tag-equipment map", exc_info=True)


@app.get("/api/ingestion/status", dependencies=[Depends(current_user)])
async def ingestion_status():
    async with db_pool.acquire() as conn:
        table_exists = await conn.fetchval(
            "SELECT to_regclass('public.opc_tags') IS NOT NULL"
        )
        opc_tag_count = await conn.fetchval(
            "SELECT COUNT(*) FROM opc_tags"
        ) if table_exists else 0
        active_session = await conn.fetchrow("""
            SELECT s.*, w.well_name, w.location
            FROM ingestion_sessions s
            JOIN wells w ON w.id = s.well_id
            WHERE s.status = 'running'
            ORDER BY s.started_at DESC
            LIMIT 1
        """)
        rt_row = None
        if ingestion_manager is None:
            rt_row = await conn.fetchrow(
                "SELECT status, updated_at FROM ingestor_runtime_status WHERE service_name = 'ingestor'"
            )
        avail_row = await conn.fetchrow(
            "SELECT state, started_at FROM ingestion_availability WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1"
        )

    path = _excel_path()
    if ingestion_manager is not None:
        manager_snapshot = ingestion_manager.snapshot()
        ingestor_alive = True
    elif rt_row:
        rt_status = _decode_json_value(rt_row["status"]) or {}
        manager_snapshot = rt_status.get("ingestion") or {}
        lease_limit = max(90.0, (settings.availability_lease_seconds if settings else 30.0) * 3.0)
        ingestor_alive = (
            bool(rt_status.get("running", True))
            and (datetime.now(timezone.utc) - rt_row["updated_at"]).total_seconds() <= lease_limit
        )
    else:
        manager_snapshot = {}
        ingestor_alive = False

    return {
        "success": True,
        "data": {
            "running": active_session is not None,
            "active_session": dict(active_session) if active_session else None,
            "ingestion_active": ingestor_alive,
            "opc_connected": bool(manager_snapshot.get("opc", {}).get("opc_connected")) if ingestor_alive else False,
            "availability_state": avail_row["state"] if avail_row else None,
            "availability_since": avail_row["started_at"] if avail_row else None,
            "opc_tag_count": opc_tag_count,
            "opc_tags_populated": opc_tag_count > 0,
            "excel_available": path is not None,
            "excel_path": path,
        },
    }


@app.post("/api/ingestion/excel/validate", dependencies=[Depends(require_roles("admin", "operator"))])
async def validate_ingestion_excel():
    path = _excel_path()
    if not path:
        return {
            "success": False,
            "error": "ignitiontags.xlsx was not found.",
            "code": "EXCEL_NOT_FOUND",
            "data": {"invalid_cells": []},
        }

    try:
        df, invalid_cells = await asyncio.to_thread(_load_and_validate_excel, path)
        if invalid_cells:
            return {
                "success": False,
                "code": "EXCEL_VALIDATION_FAILED",
                "error": "The Excel file contains missing required values.",
                "data": {
                    "invalid_cells": invalid_cells,
                    "invalid_cell_count": len(invalid_cells),
                    "valid_tag_count": 0,
                },
            }
        return {
            "success": True,
            "data": {
                "valid_tag_count": len(df),
                "invalid_cells": [],
            },
        }
    except Exception as error:
        logger.exception("Excel validation failed: %s", error)
        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "code": "EXCEL_READ_FAILED",
                "error": "Could not read the workbook.",
                "data": {"invalid_cells": []},
            },
        )


@app.post("/api/wells/start", dependencies=[Depends(require_roles("admin", "operator"))])
async def start_well(req: WellStartReq):
    if req.existing_well_id is None and not req.well_name.strip():
        return {"success": False, "code": "INVALID_WELL", "error": "well_name is required."}

    started_at = _ensure_utc(req.started_at)
    if started_at is not None and started_at > datetime.now(timezone.utc) + timedelta(seconds=5):
        return {
            "success": False,
            "code": "INVALID_TIME_WINDOW",
            "error": "started_at cannot be in the future.",
        }

    excel_df = None
    if req.populate_from_excel is True:
        path = _excel_path()
        if not path:
            return {
                "success": False,
                "code": "EXCEL_NOT_FOUND",
                "error": "ignitiontags.xlsx was not found.",
            }
        excel_df, invalid_cells = await asyncio.to_thread(_load_and_validate_excel, path)
        if invalid_cells:
            return {
                "success": False,
                "code": "EXCEL_VALIDATION_FAILED",
                "error": "The Excel file contains missing required values.",
                "data": {
                    "invalid_cells": invalid_cells,
                    "invalid_cell_count": len(invalid_cells),
                },
            }

    async with db_pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute("SELECT pg_advisory_xact_lock(7221901)")
            active = await conn.fetchrow(
                "SELECT * FROM ingestion_sessions WHERE status = 'running' "
                "ORDER BY started_at DESC LIMIT 1"
            )
            if active:
                return {
                    "success": False,
                    "code": "WELL_ALREADY_RUNNING",
                    "error": "End the current well before starting another.",
                    "data": {"active_session": dict(active)},
                }

            effective_start = started_at or datetime.now(timezone.utc)
            overlap = await _find_overlapping_session(conn, effective_start, None)
            if overlap:
                return {
                    "success": False,
                    "code": "OVERLAPPING_WELL_WINDOW",
                    "error": "The requested start time overlaps an existing well session.",
                    "data": {"conflicting_session": dict(overlap)},
                }

            existing_tag_count = await conn.fetchval("SELECT COUNT(*) FROM opc_tags")
            if existing_tag_count > 0 and req.populate_from_excel is None:
                return {
                    "success": False,
                    "code": "EXCEL_CONFIRMATION_REQUIRED",
                    "error": "opc_tags is already populated.",
                    "data": {
                        "existing_tag_count": existing_tag_count,
                        "options": ["populate_from_excel", "use_existing_tags"],
                    },
                }

            tags_source = "database"
            tag_count = existing_tag_count
            if req.populate_from_excel is True and excel_df is not None:
                tag_count = await _insert_opc_tags(conn, excel_df, replace=True)
                tags_source = "excel"

            if req.existing_well_id is not None:
                well = await conn.fetchrow(
                    "SELECT * FROM wells WHERE id = $1", req.existing_well_id
                )
                if not well:
                    return {
                        "success": False,
                        "code": "WELL_NOT_FOUND",
                        "error": "Selected well was not found.",
                    }
            else:
                well = await conn.fetchrow("""
                    INSERT INTO wells (well_name, location, metadata)
                    VALUES ($1, $2, $3)
                    RETURNING *
                """, req.well_name.strip(), req.location, json.dumps(req.metadata))

            session = await conn.fetchrow("""
                INSERT INTO ingestion_sessions (
                    well_id, status, started_at, tags_source, tag_count, metadata
                ) VALUES ($1, 'running', $2, $3, $4, '{}'::jsonb)
                RETURNING *
            """, well["id"], effective_start, tags_source, tag_count)

    if tags_source == "excel":
        await _refresh_live_tag_equipment_map()
        if ingestion_manager is not None:
            ingestion_manager.set_active_context(session["id"], well["id"])
            ingestion_manager.request_reload()
        else:
            await notify_ingestor_reload(db_pool, reason="well_start_excel")
    elif ingestion_manager is not None:
        ingestion_manager.set_active_context(session["id"], well["id"])
    return {
        "success": True,
        "data": {
            "well": dict(well),
            "session": dict(session),
            "tags_source": tags_source,
            "tag_count": tag_count,
        },
    }


@app.post("/api/wells/end", dependencies=[Depends(require_roles("admin", "operator"))])
async def end_well(req: WellEndReq):
    ended_at = _ensure_utc(req.ended_at)
    async with db_pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute("SELECT pg_advisory_xact_lock(7221901)")
            if req.session_id:
                session = await conn.fetchrow(
                    "SELECT * FROM ingestion_sessions WHERE id = $1 FOR UPDATE",
                    req.session_id,
                )
            else:
                session = await conn.fetchrow("""
                    SELECT * FROM ingestion_sessions
                    WHERE status = 'running'
                    ORDER BY started_at DESC
                    LIMIT 1
                    FOR UPDATE
                """)

            if not session:
                return {"success": False, "code": "NO_ACTIVE_WELL", "error": "No active well found."}
            if session["status"] == "ended":
                return {"success": False, "code": "WELL_ALREADY_ENDED", "error": "The well is already ended."}

            effective_end = ended_at or datetime.now(timezone.utc)
            if effective_end <= session["started_at"]:
                return {
                    "success": False,
                    "code": "INVALID_TIME_WINDOW",
                    "error": "ended_at must be after started_at.",
                }
            overlap = await _find_overlapping_session(
                conn,
                session["started_at"],
                effective_end,
                exclude_session_id=session["id"],
            )
            if overlap:
                return {
                    "success": False,
                    "code": "OVERLAPPING_WELL_WINDOW",
                    "error": "The requested end time overlaps another well session.",
                    "data": {"conflicting_session": dict(overlap)},
                }

            session = await conn.fetchrow("""
                UPDATE ingestion_sessions
                SET status = 'ended', ended_at = $2
                WHERE id = $1
                RETURNING *
            """, session["id"], effective_end)

    if ingestion_manager is not None and ingestion_manager.active_session_id == session["id"]:
        ingestion_manager.set_active_context(None, None)
    return {"success": True, "data": {"session": dict(session)}}


@app.post("/api/wells/associate", dependencies=[Depends(require_roles("admin", "operator"))])
async def associate_well_window(req: WellAssociateReq):
    """Associate a historical time range [started_at, ended_at] with a well."""
    started_at = _ensure_utc(req.started_at)
    ended_at = _ensure_utc(req.ended_at)
    if started_at >= ended_at:
        return {
            "success": False,
            "code": "INVALID_TIME_WINDOW",
            "error": "ended_at must be after started_at.",
        }
    if req.existing_well_id is None and not (req.well_name and req.well_name.strip()):
        return {
            "success": False,
            "code": "INVALID_WELL",
            "error": "Provide either existing_well_id or well_name.",
        }

    async with db_pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute("SELECT pg_advisory_xact_lock(7221901)")
            overlap = await _find_overlapping_session(conn, started_at, ended_at)
            if overlap:
                return {
                    "success": False,
                    "code": "OVERLAPPING_WELL_WINDOW",
                    "error": "This time window overlaps an existing well session.",
                    "data": {"conflicting_session": dict(overlap)},
                }

            if req.existing_well_id is not None:
                well = await conn.fetchrow(
                    "SELECT * FROM wells WHERE id = $1", req.existing_well_id
                )
                if not well:
                    return {
                        "success": False,
                        "code": "WELL_NOT_FOUND",
                        "error": "Well not found.",
                    }
            else:
                well = await conn.fetchrow(
                    """
                    INSERT INTO wells (well_name, location, metadata)
                    VALUES ($1, $2, $3)
                    RETURNING *
                    """,
                    req.well_name.strip(),
                    req.location,
                    json.dumps(req.metadata),
                )

            tag_count = await conn.fetchval(
                "SELECT COUNT(*) FROM opc_tags WHERE COALESCE(is_active, TRUE)"
            )
            session = await conn.fetchrow(
                """
                INSERT INTO ingestion_sessions (
                    well_id, status, started_at, ended_at,
                    tags_source, tag_count, metadata
                ) VALUES ($1, 'ended', $2, $3, 'database', $4, $5::jsonb)
                RETURNING *
                """,
                well["id"],
                started_at,
                ended_at,
                tag_count,
                json.dumps({"retroactive": True}),
            )

    return {
        "success": True,
        "data": {"well": dict(well), "session": dict(session)},
    }


@app.patch("/api/sessions/{session_id}", dependencies=[Depends(require_roles("admin", "operator"))])
async def update_session_window(session_id: int, req: SessionUpdateReq):
    started_at = _ensure_utc(req.started_at)
    ended_at = _ensure_utc(req.ended_at)
    async with db_pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute("SELECT pg_advisory_xact_lock(7221901)")
            existing = await conn.fetchrow(
                "SELECT * FROM ingestion_sessions WHERE id = $1 FOR UPDATE",
                session_id,
            )
            if not existing:
                raise HTTPException(status_code=404, detail="Session not found.")

            new_well_id = req.well_id if req.well_id is not None else existing["well_id"]
            if req.well_id is not None:
                well_exists = await conn.fetchval(
                    "SELECT 1 FROM wells WHERE id = $1", new_well_id
                )
                if not well_exists:
                    raise HTTPException(status_code=404, detail="Well not found.")

            new_start = started_at if started_at is not None else existing["started_at"]
            new_end = ended_at if ended_at is not None else existing["ended_at"]
            if new_end is not None and new_start >= new_end:
                raise HTTPException(
                    status_code=400, detail="ended_at must be after started_at."
                )
            overlap = await _find_overlapping_session(
                conn, new_start, new_end, exclude_session_id=session_id
            )
            if overlap:
                raise HTTPException(
                    status_code=409,
                    detail="Updated time window overlaps another well session.",
                )

            new_metadata = (
                json.dumps(req.metadata)
                if req.metadata is not None
                else _json_text(existing["metadata"])
            )
            updated = await conn.fetchrow(
                """
                UPDATE ingestion_sessions
                SET well_id = $2, started_at = $3, ended_at = $4, metadata = $5::jsonb
                WHERE id = $1
                RETURNING *
                """,
                session_id,
                new_well_id,
                new_start,
                new_end,
                new_metadata,
            )

    if ingestion_manager is not None and ingestion_manager.active_session_id == session_id:
        ingestion_manager.set_active_context(session_id, new_well_id)
    return {"success": True, "data": {"session": dict(updated)}}


@app.delete("/api/sessions/{session_id}", dependencies=[Depends(require_roles("admin", "operator"))])
async def delete_session_window(session_id: int):
    async with db_pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute("SELECT pg_advisory_xact_lock(7221901)")
            deleted = await conn.fetchrow(
                "DELETE FROM ingestion_sessions WHERE id = $1 RETURNING id, status",
                session_id,
            )
            if not deleted:
                raise HTTPException(status_code=404, detail="Session not found.")
    if ingestion_manager is not None and ingestion_manager.active_session_id == session_id:
        ingestion_manager.set_active_context(None, None)
    return {"success": True}


@app.get("/api/gto", dependencies=[Depends(current_user)])
async def list_gto(well_id: Optional[int] = Query(None, ge=1)):
    try:
        async with db_pool.acquire() as conn:
            if well_id is not None:
                records = await conn.fetch(
                    "SELECT * FROM gto WHERE well_id = $1 ORDER BY created_at DESC, id DESC",
                    well_id,
                )
            else:
                records = await conn.fetch("""
                    SELECT g.*, w.well_name
                    FROM gto g
                    JOIN wells w ON w.id = g.well_id
                    ORDER BY g.created_at DESC, g.id DESC
                """)
        return {"success": True, "data": [_gto_response(record) for record in records]}
    except Exception as error:
        return _internal_error("GTO list", error)


@app.post("/api/gto", dependencies=[Depends(require_roles("admin", "operator"))])
async def create_gto(req: GtoCreateReq):
    try:
        async with db_pool.acquire() as conn:
            well_exists = await conn.fetchval("SELECT 1 FROM wells WHERE id = $1", req.well_id)
            if not well_exists:
                raise HTTPException(status_code=404, detail="Well not found.")
            record = await conn.fetchrow(
                """
                INSERT INTO gto (well_id, name, data)
                VALUES ($1, $2, $3::jsonb)
                RETURNING *
                """,
                req.well_id,
                req.name.strip() if req.name and req.name.strip() else None,
                json.dumps(req.data),
            )
        return {"success": True, "data": _gto_response(record)}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("GTO create", error)


@app.patch("/api/gto/{gto_id}", dependencies=[Depends(require_roles("admin", "operator"))])
async def update_gto(gto_id: int, req: GtoUpdateReq):
    try:
        async with db_pool.acquire() as conn:
            existing = await conn.fetchrow("SELECT * FROM gto WHERE id = $1", gto_id)
            if not existing:
                raise HTTPException(status_code=404, detail="GTO record not found.")
            name = existing["name"]
            if req.name is not None:
                name = req.name.strip() or None
            data = _json_text(existing["data"]) if req.data is None else json.dumps(req.data)
            record = await conn.fetchrow(
                """
                UPDATE gto
                SET name = $2, data = $3::jsonb, updated_at = NOW()
                WHERE id = $1
                RETURNING *
                """,
                gto_id,
                name,
                data,
            )
        return {"success": True, "data": _gto_response(record)}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("GTO update", error)


@app.delete("/api/gto/{gto_id}", dependencies=[Depends(require_roles("admin", "operator"))])
async def delete_gto(gto_id: int):
    try:
        async with db_pool.acquire() as conn:
            deleted = await conn.fetchrow(
                "DELETE FROM gto WHERE id = $1 RETURNING id, storage_path", gto_id
            )
        if deleted is None:
            raise HTTPException(status_code=404, detail="GTO record not found.")
        if deleted["storage_path"] and os.path.exists(deleted["storage_path"]):
            try:
                os.remove(deleted["storage_path"])
            except OSError:
                logger.warning("Could not delete GTO PDF file %s", deleted["storage_path"])
        return {"success": True}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("GTO delete", error)


@app.post("/api/wells/{well_id}/gto/upload", dependencies=[Depends(require_roles("admin", "operator"))])
async def upload_gto_pdf(
    well_id: int,
    file: UploadFile = File(...),
    name: Optional[str] = Form(None),
    apply_to_well: bool = Form(False),
):
    """Upload a GTO PDF for a well, extract structured well details, and store it."""
    try:
        filename = (file.filename or "").strip()
        if not filename.lower().endswith(".pdf"):
            raise HTTPException(status_code=400, detail="Only GTO PDF files can be uploaded.")
        pdf_bytes = await file.read()
        try:
            parsed = await asyncio.to_thread(parse_gto_pdf, pdf_bytes)
        except Exception as parse_error:
            raise HTTPException(
                status_code=400,
                detail=str(parse_error) or "Uploaded file is not a valid PDF document.",
            )

        async with db_pool.acquire() as conn:
            well = await conn.fetchrow("SELECT * FROM wells WHERE id = $1", well_id)
            if not well:
                raise HTTPException(status_code=404, detail="Well not found.")

            gto_dir = settings.gto_dir if settings is not None else "/tmp/bore-gto"
            stored_path = await asyncio.to_thread(
                save_gto_pdf,
                gto_dir,
                well["well_name"],
                pdf_bytes,
            )
            gto_name = (name or "").strip() or (file.filename or "GTO PDF")
            payload_data = {
                **parsed["parsed_fields"],
                "page_count": parsed["page_count"],
                "is_scanned": parsed["is_scanned"],
            }
            record = await conn.fetchrow(
                """
                INSERT INTO gto (
                    well_id, name, data, source_filename, content_type,
                    file_size, sha256, storage_path, extracted_text,
                    parsed_fields, well_applied
                ) VALUES (
                    $1, $2, $3::jsonb, $4, $5,
                    $6, $7, $8, $9,
                    $10::jsonb, $11
                )
                RETURNING *
                """,
                well_id,
                gto_name,
                json.dumps(payload_data),
                file.filename,
                file.content_type or "application/pdf",
                parsed["file_size"],
                parsed["sha256"],
                stored_path,
                parsed["extracted_text"],
                json.dumps(parsed["parsed_fields"]),
                bool(apply_to_well),
            )
            updated_well = well
            if apply_to_well:
                updated_well = await _apply_gto_fields_to_well(
                    conn, well, parsed["parsed_fields"], overwrite=False
                )
        gto_result = _gto_response(record)
        gto_result["stored_filename"] = os.path.basename(stored_path)
        return {
            "success": True,
            "data": {
                "gto": gto_result,
                "well": dict(updated_well),
            },
        }
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("GTO PDF upload", error)


async def _apply_gto_fields_to_well(conn, well, fields: dict, *, overwrite: bool):
    if not isinstance(fields, dict) or not fields:
        return well
    existing_meta = _decode_json_value(well["metadata"])
    if not isinstance(existing_meta, dict):
        existing_meta = {}
    existing_meta["gto"] = fields

    def pick(well_col: str, gto_key: str):
        candidate = fields.get(gto_key)
        if not candidate or not isinstance(candidate, str):
            return well[well_col]
        if overwrite or not well[well_col]:
            return candidate.strip()
        return well[well_col]

    return await conn.fetchrow(
        """
        UPDATE wells
        SET location = $2,
            metadata = $3::jsonb
        WHERE id = $1
        RETURNING *
        """,
        well["id"],
        pick("location", "location"),
        json.dumps(existing_meta),
    )


@app.post("/api/gto/{gto_id}/apply-to-well", dependencies=[Depends(require_roles("admin", "operator"))])
async def apply_gto_to_well(gto_id: int, overwrite: bool = Query(False)):
    try:
        async with db_pool.acquire() as conn:
            async with conn.transaction():
                gto_row = await conn.fetchrow("SELECT * FROM gto WHERE id = $1", gto_id)
                if not gto_row:
                    raise HTTPException(status_code=404, detail="GTO record not found.")
                well = await conn.fetchrow(
                    "SELECT * FROM wells WHERE id = $1 FOR UPDATE", gto_row["well_id"]
                )
                if not well:
                    raise HTTPException(status_code=404, detail="Linked well not found.")
                data_obj = _decode_json_value(gto_row["data"])
                parsed_obj = _decode_json_value(gto_row["parsed_fields"])
                merged_fields = {
                    **(parsed_obj if isinstance(parsed_obj, dict) else {}),
                    **(data_obj if isinstance(data_obj, dict) else {}),
                }
                updated_well = await _apply_gto_fields_to_well(
                    conn, well, merged_fields, overwrite=overwrite
                )
                updated_gto = await conn.fetchrow(
                    "UPDATE gto SET well_applied = TRUE, updated_at = NOW() WHERE id = $1 RETURNING *",
                    gto_id,
                )
        return {
            "success": True,
            "data": {"gto": _gto_response(updated_gto), "well": dict(updated_well)},
        }
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("GTO apply", error)


@app.get("/api/gto/{gto_id}/pdf", dependencies=[Depends(current_user)])
async def download_gto_pdf(gto_id: int):
    try:
        async with db_pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT storage_path, source_filename, content_type FROM gto WHERE id = $1",
                gto_id,
            )
        if not row or not row["storage_path"]:
            raise HTTPException(status_code=404, detail="GTO PDF not found.")
        path = os.path.realpath(row["storage_path"])
        if not os.path.isfile(path):
            raise HTTPException(status_code=404, detail="GTO PDF file is missing from storage.")
        return FileResponse(
            path,
            media_type=row["content_type"] or "application/pdf",
            filename=row["source_filename"] or f"gto_{gto_id}.pdf",
        )
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("GTO PDF download", error)


# ------------------------------------------------------------------------------
# Bug reports
# ------------------------------------------------------------------------------
def _bug_report_payload(row) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "reporter_name": row["reporter_name"],
        "description": row["description"],
        "status": row["status"],
        "submitted_by": row.get("submitted_by_user_id"),
        "submitted_by_name": row.get("submitted_by_name"),
        "created_at": row["created_at"].isoformat() if row.get("created_at") else None,
        "closed_at": row["closed_at"].isoformat() if row.get("closed_at") else None,
        "closed_by": row.get("closed_by_user_id"),
        "closed_by_name": row.get("closed_by_name"),
    }


BUG_REPORT_SELECT = """
    SELECT b.id, b.reporter_name, b.description, b.status, b.created_at,
           b.closed_at, su.user_id AS submitted_by_user_id,
           su.full_name AS submitted_by_name, cu.user_id AS closed_by_user_id,
           cu.full_name AS closed_by_name
    FROM bug_reports b
    LEFT JOIN app_users su ON su.id = b.submitted_by
    LEFT JOIN app_users cu ON cu.id = b.closed_by
"""


@app.get("/api/bug-reports", dependencies=[Depends(current_user)])
async def list_bug_reports():
    try:
        async with db_pool.acquire() as conn:
            rows = await conn.fetch(
                BUG_REPORT_SELECT + " ORDER BY b.created_at DESC, b.id DESC"
            )
        return {"success": True, "data": {"items": [_bug_report_payload(row) for row in rows]}}
    except Exception as error:
        return _internal_error("Bug reports", error)


@app.post("/api/bug-reports")
async def create_bug_report(req: BugReportCreateReq, user=Depends(current_user)):
    reporter_name = req.reporter_name.strip()
    description = req.description.strip()
    if not reporter_name or not description:
        raise HTTPException(status_code=400, detail="Reporter name and description are required.")
    try:
        async with db_pool.acquire() as conn:
            report_id = await conn.fetchval(
                """
                INSERT INTO bug_reports (reporter_name, description, submitted_by)
                VALUES ($1, $2, $3)
                RETURNING id
                """,
                reporter_name, description, user["id"],
            )
            row = await conn.fetchrow(
                BUG_REPORT_SELECT + " WHERE b.id = $1", report_id
            )
        return {"success": True, "data": _bug_report_payload(row)}
    except Exception as error:
        return _internal_error("Bug report submission", error)


@app.post("/api/bug-reports/{report_id}/close")
async def close_bug_report(report_id: int, admin=Depends(require_varun_admin)):
    try:
        async with db_pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                UPDATE bug_reports
                SET status = 'closed', closed_at = NOW(), closed_by = $2
                WHERE id = $1 AND status = 'open'
                RETURNING id
                """,
                report_id, admin["id"],
            )
            if row is None:
                existing = await conn.fetchrow(
                    BUG_REPORT_SELECT + " WHERE b.id = $1", report_id
                )
                if existing is None:
                    raise HTTPException(status_code=404, detail="Bug report not found.")
                row = existing
            else:
                row = await conn.fetchrow(
                    BUG_REPORT_SELECT + " WHERE b.id = $1", report_id
                )
        return {"success": True, "data": _bug_report_payload(row)}
    except HTTPException:
        raise
    except Exception as error:
        return _internal_error("Bug report close", error)


# ------------------------------------------------------------------------------
# WebSockets
# ------------------------------------------------------------------------------
def _parse_equipment_filter(equipment: Optional[str]) -> Optional[set[str]]:
    if not equipment:
        return None
    items = {item.strip() for item in equipment.split(",") if item.strip()}
    return items or None


@app.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    token: Optional[str] = Query(None),
    equipment: Optional[str] = Query(None),
):
    if not token:
        await websocket.close(code=1008)
        return
    try:
        async with db_pool.acquire() as conn:
            authorised = await conn.fetchval(
                """
                SELECT 1
                FROM auth_sessions s
                JOIN app_users u ON u.id = s.user_id
                WHERE s.token_hash = $1 AND s.expires_at > NOW() AND u.is_active = TRUE
                """,
                _token_hash(token),
            )
    except Exception:
        logger.exception("WebSocket authentication failed")
        await websocket.close(code=1011)
        return
    if not authorised:
        await websocket.close(code=1008)
        return
    await serve_websocket(
        websocket, public=False, equipment_filter=_parse_equipment_filter(equipment)
    )


@app.websocket("/ws/public")
async def public_websocket_endpoint(
    websocket: WebSocket,
    equipment: Optional[str] = Query(None),
):
    await serve_websocket(
        websocket, public=True, equipment_filter=_parse_equipment_filter(equipment)
    )


async def serve_websocket(
    websocket: WebSocket,
    *,
    public: bool,
    equipment_filter: Optional[set[str]] = None,
):
    await websocket.accept()
    client = None
    try:
        if live_hub is None:
            await websocket.close(code=1011)
            return
        client = await live_hub.connect(
            websocket, public=public, equipment_filter=equipment_filter
        )
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.debug("WebSocket connection ended", exc_info=True)
    finally:
        if client is not None and live_hub is not None:
            await live_hub.disconnect(client)
