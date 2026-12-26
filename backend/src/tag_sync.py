"""Shared TimescaleDB pool setup and Excel workbook tag synchronization."""
from __future__ import annotations

import asyncio
import logging
import math
import os
from typing import Optional

import asyncpg
import pandas as pd

from .config import Settings

logger = logging.getLogger("bore.tags")

REQUIRED_TAG_COLUMNS = (
    "id",
    "logging_frequency",
    "node_path",
    "tag_name",
    "description",
    "equipment",
    "type",
)
TARGET_TAG_COLUMNS = (
    "id",
    "tag_name",
    "node_path",
    "category",
    "equipment",
    "type",
    "description",
    "unit",
    "is_active",
    "logging_tier",
    "data_type",
    "value_kind",
    "absolute_deadband",
)


def _pool_kwargs(
    settings: Settings,
    *,
    max_size: int,
    command_timeout: Optional[float],
    statement_timeout_ms: Optional[int],
) -> dict:
    kwargs = dict(
        user=settings.pg_user,
        password=settings.pg_password,
        host=settings.pg_host,
        port=settings.pg_port,
        database=settings.pg_database,
        max_size=max_size,
        # Bound connection attempts so a dead database host cannot stall callers
        # for asyncpg's default 60 s connect timeout.
        timeout=settings.db_connect_timeout,
    )
    if command_timeout is not None:
        kwargs["command_timeout"] = command_timeout
    if statement_timeout_ms:
        kwargs["server_settings"] = {"statement_timeout": str(int(statement_timeout_ms))}
    return kwargs


async def create_pool_with_retry(
    settings: Settings,
    *,
    max_size: int = 10,
    command_timeout: Optional[float] = None,
    statement_timeout_ms: Optional[int] = None,
) -> asyncpg.Pool:
    """Keep retrying the database connection so a startup race cannot kill the process."""
    while True:
        try:
            pool = await asyncpg.create_pool(
                min_size=1,
                **_pool_kwargs(
                    settings,
                    max_size=max_size,
                    command_timeout=command_timeout,
                    statement_timeout_ms=statement_timeout_ms,
                ),
            )
            async with pool.acquire() as conn:
                await conn.fetchval("SELECT 1")
            logger.info(
                "Connected to TimescaleDB at %s:%s", settings.pg_host, settings.pg_port
            )
            return pool
        except asyncio.CancelledError:
            raise
        except Exception as error:
            logger.warning(
                "Database not ready (%s); retrying in %ss",
                error,
                settings.db_retry_delay,
            )
            await asyncio.sleep(settings.db_retry_delay)


async def create_lazy_pool(
    settings: Settings,
    *,
    max_size: int = 10,
    command_timeout: Optional[float] = None,
) -> asyncpg.Pool:
    """Create a pool without connecting, so the caller can start while the DB is down.

    Connections are opened on first acquire(); callers must handle acquire
    failures (the ingestor buffers to its local spool in that case).
    """
    return await asyncpg.create_pool(
        min_size=0,
        **_pool_kwargs(
            settings,
            max_size=max_size,
            command_timeout=command_timeout,
            statement_timeout_ms=None,
        ),
    )


def optional_text(value):
    if value is None:
        return None
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    text = str(value).strip()
    return text or None


# Units that mean an integer tag is a state/status code rather than a quantity.
_STATE_UNITS = {"", "-", "status", "state", "enum", "mode", "code", "boolean", "bool"}


def value_kind_for_data_type(data_type, unit=None) -> str:
    """Map the workbook's OPC dataType (and engineering unit) to a backend value kind.

    Integer tags are state codes ("discrete") unless they carry an engineering
    unit such as "Hours", "sec" or "mm"; those are measured quantities or
    counters (e.g. motor run-hours) and must be treated as numeric so analytics
    report min/max/delta instead of "time spent in state 1234".
    """
    dt = str(data_type or "").strip().lower()
    if dt in {"boolean", "bool"}:
        return "boolean"
    if dt in {
        "string",
        "datetime",
        "guid",
        "byte",
        "bytes",
        "localizedtext",
        "xml",
        "date",
        "time",
    }:
        return "text"
    if dt in {"enum", "enumeration"}:
        return "discrete"
    if dt.startswith(("int", "uint", "sint")):
        unit_text = optional_text(unit)
        if unit_text is not None and unit_text.strip().lower() not in _STATE_UNITS:
            return "numeric"
        return "discrete"
    return "numeric"


def is_integer_data_type(data_type) -> bool:
    """True for OPC integer types; their changes are always significant (no % deadband)."""
    return str(data_type or "").strip().lower().startswith(("int", "uint", "sint"))


def excel_path() -> Optional[str]:
    for path in (
        "/data/ignitiontags.xlsx",
        "/app/ignitiontags.xlsx",
        "ignitiontags.xlsx",
    ):
        if os.path.exists(path):
            return path
    return None


def load_and_validate_excel(path: str):
    df = pd.read_excel(path)
    df.columns = [str(column).strip() for column in df.columns]

    missing_columns = [
        column for column in REQUIRED_TAG_COLUMNS if column not in df.columns
    ]
    if missing_columns:
        return None, [
            {"row": None, "column": column, "reason": "missing_column"}
            for column in missing_columns
        ]

    df = df.astype(object).where(df.notna(), None).replace(
        {"nan": None, "None": None, "NaT": None, "": None}
    )

    empty_cells = []
    for index, row in df.iterrows():
        for column in REQUIRED_TAG_COLUMNS:
            value = row[column]
            if value is None or (isinstance(value, str) and not value.strip()):
                empty_cells.append(
                    {"row": int(index) + 2, "column": column, "reason": "empty_cell"}
                )

    if empty_cells:
        return None, empty_cells

    def logging_tier(value):
        frequency = str(value).strip().lower()
        if frequency == "high":
            return 1
        if frequency == "minimum":
            return 3
        return 2

    df["logging_tier"] = df["logging_frequency"].apply(logging_tier)
    df = df.drop_duplicates(subset=["tag_name"], keep="last")

    if "dataType" in df.columns:
        df["data_type"] = df["dataType"].apply(optional_text)
    else:
        df["data_type"] = None
    units = df["unit"] if "unit" in df.columns else [None] * len(df)
    df["value_kind"] = [
        value_kind_for_data_type(data_type, unit)
        for data_type, unit in zip(df["data_type"], units)
    ]

    # Optional engineering-unit absolute deadband. Blank/absent means use the
    # configured percentage deadband. Values must be finite and non-negative.
    if "absolute_deadband" in df.columns:
        parsed_deadbands = []
        invalid_deadbands = []
        for index, value in df["absolute_deadband"].items():
            if value is None:
                parsed_deadbands.append(None)
                continue
            try:
                numeric = float(value)
            except (TypeError, ValueError):
                numeric = None
            if numeric is None or not math.isfinite(numeric) or numeric < 0:
                invalid_deadbands.append({
                    "row": int(index) + 2,
                    "column": "absolute_deadband",
                    "reason": "invalid_deadband",
                })
                parsed_deadbands.append(None)
            else:
                parsed_deadbands.append(numeric)
        if invalid_deadbands:
            return None, invalid_deadbands
        df["absolute_deadband"] = pd.Series(parsed_deadbands, index=df.index, dtype="object")
    else:
        df["absolute_deadband"] = pd.Series([None] * len(df), index=df.index, dtype="object")

    available = [column for column in TARGET_TAG_COLUMNS if column in df.columns]
    df = df[available].copy()
    text_columns = {
        "id",
        "tag_name",
        "node_path",
        "category",
        "equipment",
        "type",
        "description",
        "unit",
        "data_type",
    }
    for column in df.columns:
        if column in text_columns:
            def clean_text(value, text_column=column):
                if value is None:
                    return None
                if (
                    text_column == "id"
                    and isinstance(value, float)
                    and value.is_integer()
                ):
                    return str(int(value))
                return str(value).strip()

            df[column] = df[column].apply(clean_text)
        elif column == "is_active":
            def parse_active(value):
                if value is None:
                    return True
                if isinstance(value, bool):
                    return value
                if isinstance(value, (int, float)):
                    return float(value) != 0.0
                return str(value).strip().lower() not in ("0", "0.0", "false", "no")

            df[column] = df[column].apply(parse_active)
        elif column == "logging_tier":
            df[column] = df[column].apply(int)

    return df, []


async def upsert_opc_tags(conn, df, *, replace: bool) -> int:
    columns = list(df.columns)
    placeholders = ", ".join(f"${index}" for index in range(1, len(columns) + 1))
    update_cols = [col for col in columns if col != "tag_name"]
    update_set = ", ".join(f"{col} = EXCLUDED.{col}" for col in update_cols)
    insert_query = (
        f"INSERT INTO opc_tags ({', '.join(columns)}) "
        f"VALUES ({placeholders}) "
        f"ON CONFLICT (tag_name) DO UPDATE SET {update_set}"
    )
    records = [tuple(row) for row in df.itertuples(index=False, name=None)]
    if records:
        await conn.executemany(insert_query, records)
    if replace:
        active_names = [str(name) for name in df["tag_name"].tolist()] if len(df) else []
        await conn.execute(
            """
            UPDATE opc_tags
            SET is_active = FALSE
            WHERE NOT (tag_name = ANY($1::text[]))
              AND COALESCE(is_active, TRUE)
            """,
            active_names,
        )
    return len(records)


async def reload_opc_tags_on_startup(pool) -> None:
    """Repopulate opc_tags from the workbook on startup if present & valid."""
    if pool is None:
        return
    try:
        path = excel_path()
        if not path:
            logger.warning(
                "ignitiontags.xlsx is not available; keeping existing opc_tags."
            )
            return

        try:
            df, invalid_cells = await asyncio.to_thread(load_and_validate_excel, path)
        except Exception:
            logger.exception("Could not read %s for startup tag reload", path)
            return
        if invalid_cells:
            logger.error(
                "Tag workbook validation failed (%s issue(s)); keeping existing opc_tags.",
                len(invalid_cells),
            )
            return

        async with pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute("SELECT pg_advisory_xact_lock(7221901)")
                count = await upsert_opc_tags(conn, df, replace=True)
        logger.info("Reloaded opc_tags with %s tags from %s", count, path)
    except asyncio.CancelledError:
        raise
    except Exception:
        logger.exception("Failed to reload opc_tags at startup")
