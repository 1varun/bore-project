"""Background recorder for the single configured Modbus TCP source."""

from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime, timezone

from .modbus_client import ModbusError, read_modbus_parameters

logger = logging.getLogger("bore-modbus")


class ModbusRecorder:
    def __init__(self, pool):
        self.pool = pool
        self._task = None
        self._wake = asyncio.Event()
        self._stopping = False

    async def start(self):
        if self._task and not self._task.done():
            return
        self._stopping = False
        self._task = asyncio.create_task(self._run(), name="bore-modbus-recorder")

    async def stop(self):
        self._stopping = True
        self._wake.set()
        if self._task:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None

    def wake(self):
        self._wake.set()

    async def _wait(self, timeout: float):
        self._wake.clear()
        try:
            await asyncio.wait_for(self._wake.wait(), timeout=timeout)
        except asyncio.TimeoutError:
            pass

    async def _run(self):
        while not self._stopping:
            self._wake.clear()
            source = None
            parameters = []
            try:
                async with self.pool.acquire() as conn:
                    source = await conn.fetchrow("SELECT * FROM modbus_sources WHERE id = 1")
                    if source and source["recording"]:
                        parameters = await conn.fetch(
                            "SELECT * FROM modbus_parameters WHERE source_id = 1 ORDER BY sort_order, id"
                        )
                if not source or not source["recording"]:
                    await self._wait(5.0)
                    continue
                if not parameters:
                    now = datetime.now(timezone.utc)
                    async with self.pool.acquire() as conn:
                        await conn.execute(
                            "UPDATE modbus_sources SET last_poll_at = $1, last_error = $2, updated_at = NOW() WHERE id = 1",
                            now, "No parameters are configured for this Modbus source.",
                        )
                    await self._wait(5.0)
                    continue

                now = datetime.now(timezone.utc)
                poll_started = time.perf_counter()
                try:
                    results, _latency_ms = await asyncio.to_thread(
                        read_modbus_parameters,
                        dict(source),
                        [dict(parameter) for parameter in parameters],
                    )
                except Exception as error:
                    message = str(error) if isinstance(error, ModbusError) else f"Unexpected polling error: {error}"
                    logger.warning("Modbus poll failed: %s", message)
                    async with self.pool.acquire() as conn:
                        await conn.execute(
                            "UPDATE modbus_sources SET last_poll_at = $1, last_error = $2, updated_at = NOW() WHERE id = 1",
                            now, message[:1000],
                        )
                else:
                    async with self.pool.acquire() as conn:
                        async with conn.transaction():
                            still_recording = await conn.fetchval(
                                "SELECT recording FROM modbus_sources WHERE id = 1"
                            )
                            if still_recording:
                                await conn.executemany(
                                    "INSERT INTO modbus_samples (time, parameter_id, value) VALUES ($1, $2, $3)",
                                    [(now, item["parameter_id"], item["value"]) for item in results],
                                )
                                await conn.execute(
                                    "UPDATE modbus_sources SET last_poll_at = $1, last_success_at = $1, "
                                    "last_error = NULL, updated_at = NOW() WHERE id = 1",
                                    now,
                                )
                    logger.debug("Modbus poll stored %d values in %.1f ms", len(results), (time.perf_counter() - poll_started) * 1000)

                interval = max(0.2, float(source["poll_interval_seconds"] or 2))
                await self._wait(interval)
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Modbus recorder loop failed")
                await self._wait(5.0)
