"""Environment-driven settings for the unified backend service."""
from __future__ import annotations

import math
import os
from dataclasses import dataclass


def _float_env(name: str, default: str) -> float:
    return float(os.getenv(name, default))


def _int_env(name: str, default: str) -> int:
    return int(os.getenv(name, default))


@dataclass(frozen=True)
class Settings:
    # HTTP / database
    port: int = 3000
    pg_host: str = "localhost"
    pg_port: int = 5432
    pg_user: str = "postgres"
    pg_password: str = "postgres"
    pg_database: str = "boredb"

    # OPC UA ingestion
    opc_url: str = "opc.tcp://192.168.1.212:4096"
    tier1_interval: float = 1.0
    tier2_interval: float = 10.0
    tier3_interval: float = 3600.0
    tier1_heartbeat_minutes: float = 5.0
    heartbeat_minutes: float = 15.0
    tier3_heartbeat_minutes: float = 0.0
    tier1_deadband_pct: float = 0.005
    deadband_pct: float = 0.01
    tier3_deadband_pct: float = 0.0
    poll_metrics_interval: float = 60.0
    session_reconcile_interval: float = 10.0
    availability_lease_seconds: float = 30.0
    db_retry_delay: float = 5.0
    opc_retry_delay: float = 10.0
    embedded_ingestion: bool = False

    # In-process writer / websocket queue limits
    writer_queue_size: int = 2000
    writer_batch_rows: int = 5000
    websocket_queue_size: int = 200
    shutdown_timeout_seconds: float = 60.0
    spool_dir: str = "/tmp/bore-spool"
    spool_max_mb: int = 1024
    gto_dir: str = "/tmp/bore-gto"
    sensor_models_dir: str = "/tmp/bore-sensor-models"
    sequence_photos_dir: str = "/var/lib/bore/sequence-photos"
    modbus_egress_port: int = 5020

    # Database client behaviour
    db_connect_timeout: float = 10.0
    ingestor_command_timeout: float = 120.0
    api_pool_size: int = 10
    api_analytics_pool_size: int = 6
    api_statement_timeout_ms: int = 30000

    # Trend/analytics queries
    trend_anchor_lookback_hours: float = 24.0
    rollup_sweep_interval_seconds: float = 3600.0

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            port=_int_env("PORT", "3000"),
            pg_host=os.getenv("PG_HOST", "localhost"),
            pg_port=_int_env("PG_PORT", "5432"),
            pg_user=os.getenv("PG_USER", "postgres"),
            pg_password=os.getenv("PG_PASSWORD", "postgres"),
            pg_database=os.getenv("PG_DATABASE", "boredb"),
            opc_url=os.getenv("OPC_URL", "opc.tcp://192.168.1.212:4096"),
            tier1_interval=_float_env("TIER1_INTERVAL", "1"),
            tier2_interval=_float_env("TIER2_INTERVAL", "10"),
            tier3_interval=_float_env("TIER3_INTERVAL", "3600"),
            tier1_heartbeat_minutes=_float_env("TIER1_HEARTBEAT_MINUTES", "5"),
            heartbeat_minutes=_float_env("HEARTBEAT_MINUTES", "15"),
            tier3_heartbeat_minutes=_float_env("TIER3_HEARTBEAT_MINUTES", "0"),
            tier1_deadband_pct=_float_env("TIER1_DEADBAND_PCT", "0.005"),
            deadband_pct=_float_env("DEADBAND_PCT", "0.01"),
            tier3_deadband_pct=_float_env("TIER3_DEADBAND_PCT", "0"),
            poll_metrics_interval=_float_env("POLL_METRICS_INTERVAL", "60"),
            session_reconcile_interval=_float_env("SESSION_RECONCILE_INTERVAL", "10"),
            availability_lease_seconds=_float_env("AVAILABILITY_LEASE_SECONDS", "30"),
            db_retry_delay=_float_env("DB_RETRY_DELAY", "5"),
            opc_retry_delay=_float_env("OPC_RETRY_DELAY", "10"),
            embedded_ingestion=os.getenv("EMBEDDED_INGESTION", "false").strip().lower()
            in ("1", "true", "yes"),
            writer_queue_size=_int_env("WRITER_QUEUE_SIZE", "2000"),
            writer_batch_rows=_int_env("WRITER_BATCH_ROWS", "5000"),
            websocket_queue_size=_int_env("WEBSOCKET_QUEUE_SIZE", "200"),
            shutdown_timeout_seconds=_float_env("SHUTDOWN_TIMEOUT_SECONDS", "60"),
            spool_dir=os.getenv("SPOOL_DIR", "/tmp/bore-spool"),
            spool_max_mb=_int_env("SPOOL_MAX_MB", "1024"),
            gto_dir=os.getenv("GTO_DIR", "/tmp/bore-gto"),
            sensor_models_dir=os.getenv("SENSOR_MODELS_DIR", "/tmp/bore-sensor-models"),
            sequence_photos_dir=os.getenv("SEQUENCE_PHOTOS_DIR", "/var/lib/bore/sequence-photos"),
            modbus_egress_port=_int_env("MODBUS_EGRESS_PORT", "5020"),
            db_connect_timeout=_float_env("DB_CONNECT_TIMEOUT", "10"),
            ingestor_command_timeout=_float_env("INGESTOR_COMMAND_TIMEOUT", "120"),
            api_pool_size=_int_env("API_POOL_SIZE", "10"),
            api_analytics_pool_size=_int_env("API_ANALYTICS_POOL_SIZE", "6"),
            api_statement_timeout_ms=_int_env("API_STATEMENT_TIMEOUT_MS", "30000"),
            trend_anchor_lookback_hours=_float_env("TREND_ANCHOR_LOOKBACK_HOURS", "24"),
            rollup_sweep_interval_seconds=_float_env("ROLLUP_SWEEP_INTERVAL_SECONDS", "3600"),
        )

    @property
    def tag_cache_path(self) -> str:
        """Local copy of the active tag list so ingestion can start without the database."""
        return os.path.join(self.spool_dir, "tag_cache.json")

    def validate(self) -> None:
        positive = {
            "TIER1_INTERVAL": self.tier1_interval,
            "TIER2_INTERVAL": self.tier2_interval,
            "TIER3_INTERVAL": self.tier3_interval,
            "POLL_METRICS_INTERVAL": self.poll_metrics_interval,
            "SESSION_RECONCILE_INTERVAL": self.session_reconcile_interval,
            "AVAILABILITY_LEASE_SECONDS": self.availability_lease_seconds,
            "DB_RETRY_DELAY": self.db_retry_delay,
            "OPC_RETRY_DELAY": self.opc_retry_delay,
            "SHUTDOWN_TIMEOUT_SECONDS": self.shutdown_timeout_seconds,
            "DB_CONNECT_TIMEOUT": self.db_connect_timeout,
            "INGESTOR_COMMAND_TIMEOUT": self.ingestor_command_timeout,
            "TREND_ANCHOR_LOOKBACK_HOURS": self.trend_anchor_lookback_hours,
            "ROLLUP_SWEEP_INTERVAL_SECONDS": self.rollup_sweep_interval_seconds,
        }
        non_negative = {
            "TIER1_HEARTBEAT_MINUTES": self.tier1_heartbeat_minutes,
            "HEARTBEAT_MINUTES": self.heartbeat_minutes,
            "TIER3_HEARTBEAT_MINUTES": self.tier3_heartbeat_minutes,
            "TIER1_DEADBAND_PCT": self.tier1_deadband_pct,
            "DEADBAND_PCT": self.deadband_pct,
            "TIER3_DEADBAND_PCT": self.tier3_deadband_pct,
        }
        positive_int = {
            "PORT": self.port,
            "PG_PORT": self.pg_port,
            "WRITER_QUEUE_SIZE": self.writer_queue_size,
            "WRITER_BATCH_ROWS": self.writer_batch_rows,
            "WEBSOCKET_QUEUE_SIZE": self.websocket_queue_size,
            "SPOOL_MAX_MB": self.spool_max_mb,
            "API_POOL_SIZE": self.api_pool_size,
            "API_ANALYTICS_POOL_SIZE": self.api_analytics_pool_size,
            "API_STATEMENT_TIMEOUT_MS": self.api_statement_timeout_ms,
        }

        invalid = [
            f"{name} must be a finite value greater than zero"
            for name, value in positive.items()
            if not math.isfinite(value) or value <= 0
        ]
        invalid.extend(
            f"{name} must be a finite non-negative value"
            for name, value in non_negative.items()
            if not math.isfinite(value) or value < 0
        )
        invalid.extend(
            f"{name} must be a positive integer"
            for name, value in positive_int.items()
            if value <= 0
        )
        if not self.opc_url.strip():
            invalid.append("OPC_URL must not be empty")
        if invalid:
            raise ValueError("Invalid backend configuration: " + "; ".join(invalid))
