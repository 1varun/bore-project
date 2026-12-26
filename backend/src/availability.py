"""Explicit collector/OPC availability tracking and cross-process health snapshots."""
from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Any, Callable, Optional

logger = logging.getLogger("bore.availability")

VALID_AVAILABILITY_STATES = {"connected", "opc_disconnected", "ingestor_offline"}


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def compute_startup_recovery(
    open_row: Optional[dict], now: datetime
) -> list[dict[str, Any]]:
    """Compute availability intervals needed to close an unclosed prior run cleanly."""
    if open_row is None:
        return [
            {
                "action": "open",
                "state": "opc_disconnected",
                "started_at": now,
                "reason": "startup",
            }
        ]

    prev_state = open_row["state"]
    last_seen = open_row["last_seen_at"] or open_row["started_at"]
    if last_seen > now:
        last_seen = now

    steps: list[dict[str, Any]] = []
    if prev_state == "ingestor_offline":
        steps.append(
            {"action": "close", "id": open_row["id"], "ended_at": now}
        )
    else:
        steps.append(
            {"action": "close", "id": open_row["id"], "ended_at": last_seen}
        )
        if (now - last_seen).total_seconds() >= 1.0:
            steps.append(
                {
                    "action": "insert_closed",
                    "state": "ingestor_offline",
                    "started_at": last_seen,
                    "ended_at": now,
                    "reason": "unclean_shutdown_or_downtime",
                }
            )

    steps.append(
        {
            "action": "open",
            "state": "opc_disconnected",
            "started_at": now,
            "reason": "startup",
        }
    )
    return steps


class AvailabilityTracker:
    """Persists ingestion_availability intervals and runtime status snapshots.

    State changes are recorded in memory immediately and written to the
    database in order whenever it is reachable. A database outage therefore
    never blocks or crashes OPC ingestion; the timeline is written once the
    database returns, with the original transition timestamps.
    """

    def __init__(
        self,
        pool,
        *,
        lease_seconds: float = 30.0,
        status_provider: Optional[Callable[[], dict]] = None,
    ):
        self.pool = pool
        self.lease_seconds = lease_seconds
        self.status_provider = status_provider
        self._lock = asyncio.Lock()
        self._lease_task: Optional[asyncio.Task] = None
        self._current_state: Optional[str] = None
        self._startup_at: Optional[datetime] = None
        self._recovered = False
        # Ordered (state, at, reason) transitions not yet written to the DB.
        self._pending: list[tuple[str, datetime, Optional[str]]] = []

    @property
    def current_state(self) -> Optional[str]:
        return self._current_state

    @property
    def pending_transitions(self) -> int:
        return len(self._pending)

    async def start(self) -> None:
        self._startup_at = _utc_now()
        self._current_state = "opc_disconnected"
        await self.flush()
        await self.publish_runtime_status()
        self._lease_task = asyncio.create_task(
            self._lease_loop(), name="bore-availability-lease"
        )

    async def stop(self) -> None:
        if self._lease_task is not None:
            self._lease_task.cancel()
            await asyncio.gather(self._lease_task, return_exceptions=True)
            self._lease_task = None
        try:
            await self.transition("ingestor_offline", reason="clean_shutdown")
            if self._pending:
                logger.warning(
                    "Could not persist %s availability transition(s) before shutdown; "
                    "the next startup will record the gap as ingestor_offline",
                    len(self._pending),
                )
            await self.publish_runtime_status(stopping=True)
        except Exception:
            logger.exception("Could not record clean shutdown availability state")

    async def _recover_locked(self) -> None:
        now = self._startup_at or _utc_now()
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                open_row = await conn.fetchrow(
                    """
                    SELECT id, state, started_at, last_seen_at
                    FROM ingestion_availability
                    WHERE ended_at IS NULL
                    ORDER BY started_at DESC
                    LIMIT 1
                    FOR UPDATE
                    """
                )
                steps = compute_startup_recovery(
                    dict(open_row) if open_row else None, now
                )
                for step in steps:
                    action = step["action"]
                    if action == "close":
                        await conn.execute(
                            "UPDATE ingestion_availability SET ended_at = $2 WHERE id = $1",
                            step["id"],
                            step["ended_at"],
                        )
                    elif action == "insert_closed":
                        await conn.execute(
                            """
                            INSERT INTO ingestion_availability
                                (state, started_at, ended_at, last_seen_at, reason)
                            VALUES ($1, $2, $3, $3, $4)
                            """,
                            step["state"],
                            step["started_at"],
                            step["ended_at"],
                            step["reason"],
                        )
                    elif action == "open":
                        await conn.execute(
                            """
                            INSERT INTO ingestion_availability
                                (state, started_at, ended_at, last_seen_at, reason)
                            VALUES ($1, $2, NULL, $2, $3)
                            """,
                            step["state"],
                            step["started_at"],
                            step["reason"],
                        )
        self._recovered = True
        logger.info("Ingestion availability recovered (startup at %s)", now.isoformat())

    async def transition(
        self,
        new_state: str,
        *,
        reason: Optional[str] = None,
        at: Optional[datetime] = None,
    ) -> None:
        """Record a state change. Never raises for database errors."""
        if new_state not in VALID_AVAILABILITY_STATES:
            raise ValueError(f"Invalid availability state: {new_state}")
        if self._current_state == new_state:
            return
        self._current_state = new_state
        self._pending.append((new_state, at or _utc_now(), reason))
        logger.info("Availability state -> %s (%s)", new_state, reason or "")
        if await self.flush():
            await self.publish_runtime_status()

    async def flush(self) -> bool:
        """Write startup recovery and pending transitions. Returns True when fully flushed."""
        async with self._lock:
            try:
                if not self._recovered:
                    await self._recover_locked()
                while self._pending:
                    state, at, reason = self._pending[0]
                    await self._apply_transition(state, at, reason)
                    self._pending.pop(0)
                return True
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.warning(
                    "Availability timeline not persisted yet (%s); %s transition(s) pending",
                    error,
                    len(self._pending),
                )
                return False

    async def _apply_transition(
        self, new_state: str, at: datetime, reason: Optional[str]
    ) -> None:
        async with self.pool.acquire() as conn:
            async with conn.transaction():
                open_row = await conn.fetchrow(
                    """
                    SELECT id, state, started_at
                    FROM ingestion_availability
                    WHERE ended_at IS NULL
                    ORDER BY started_at DESC
                    LIMIT 1
                    FOR UPDATE
                    """
                )
                if open_row is not None:
                    if open_row["state"] == new_state:
                        await conn.execute(
                            "UPDATE ingestion_availability SET last_seen_at = GREATEST(last_seen_at, $2) WHERE id = $1",
                            open_row["id"],
                            at,
                        )
                        return
                    # Never close an interval before it started (clock adjustments).
                    at = max(at, open_row["started_at"])
                    await conn.execute(
                        """
                        UPDATE ingestion_availability
                        SET ended_at = $2, last_seen_at = $2
                        WHERE id = $1
                        """,
                        open_row["id"],
                        at,
                    )
                await conn.execute(
                    """
                    INSERT INTO ingestion_availability
                        (state, started_at, ended_at, last_seen_at, reason)
                    VALUES ($1, $2, NULL, $2, $3)
                    """,
                    new_state,
                    at,
                    reason,
                )

    async def touch_lease(self) -> None:
        async with self._lock:
            async with self.pool.acquire() as conn:
                await conn.execute(
                    """
                    UPDATE ingestion_availability
                    SET last_seen_at = NOW()
                    WHERE ended_at IS NULL
                    """
                )

    async def publish_runtime_status(self, *, stopping: bool = False) -> None:
        if self.status_provider is None:
            return
        try:
            snapshot = self.status_provider()
            if stopping:
                snapshot = {**snapshot, "running": False}
            async with self.pool.acquire() as conn:
                await conn.execute(
                    """
                    INSERT INTO ingestor_runtime_status (service_name, status, updated_at)
                    VALUES ('ingestor', $1::jsonb, NOW())
                    ON CONFLICT (service_name) DO UPDATE SET
                        status = EXCLUDED.status,
                        updated_at = NOW()
                    """,
                    json.dumps(snapshot, default=str),
                )
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.debug("Could not publish ingestor_runtime_status", exc_info=True)

    async def _lease_loop(self) -> None:
        while True:
            try:
                await asyncio.sleep(self.lease_seconds)
                # Only extend the lease once the timeline is fully written,
                # otherwise last_seen_at would be stamped on a stale interval.
                if await self.flush():
                    await self.touch_lease()
                await self.publish_runtime_status()
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.debug("Availability lease update failed", exc_info=True)
