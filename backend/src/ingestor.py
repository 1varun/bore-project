"""Standalone OPC UA ingestor process decoupled from the FastAPI server."""
from __future__ import annotations

import asyncio
import logging
import os
import signal
from typing import Optional

from .availability import AvailabilityTracker
from .config import Settings
from .opc_poller import IngestionManager
from .ipc import CONTROL_CHANNEL, PostgresChannelListener, PostgresLivePublisher
from .tag_sync import create_lazy_pool, reload_opc_tags_on_startup
from .writer import WriterService

_log_level_name = os.getenv("LOG_LEVEL", "INFO").upper()
logging.basicConfig(
    level=getattr(logging, _log_level_name, logging.INFO),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logging.getLogger("asyncua").setLevel(logging.WARNING)
logger = logging.getLogger("bore-ingestor")


async def run_ingestor() -> None:
    settings = Settings.from_env()
    settings.validate()
    # The pool connects lazily: the ingestor must start polling OPC and
    # spooling locally even when the database is down. Every DB call below is
    # either non-fatal or retried.
    pool = await create_lazy_pool(
        settings, max_size=10, command_timeout=settings.ingestor_command_timeout
    )

    writer = WriterService(settings, pool)
    live_publisher = PostgresLivePublisher(pool)
    ingestion_manager: Optional[IngestionManager] = None

    def _status_snapshot() -> dict:
        return {
            "running": True,
            "ingestion": ingestion_manager.snapshot() if ingestion_manager else {},
            "writer": writer.snapshot(),
            "live_dropped_notifications": live_publisher.dropped_notifications,
        }

    availability = AvailabilityTracker(
        pool,
        lease_seconds=settings.availability_lease_seconds,
        status_provider=_status_snapshot,
    )
    ingestion_manager = IngestionManager(
        settings,
        pool,
        writer,
        live_publisher,
        availability_tracker=availability,
    )

    def _on_control(message: dict) -> None:
        if message.get("action") == "reload_tags" and ingestion_manager is not None:
            logger.info("Received reload_tags control signal (%s)", message.get("reason"))
            ingestion_manager.request_reload()

    control_listener = PostgresChannelListener(
        settings,
        CONTROL_CHANNEL,
        _on_control,
        name="bore-ingestor-control",
    )

    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            pass

    await writer.start()
    await reload_opc_tags_on_startup(pool)
    await availability.start()
    await live_publisher.start()
    await control_listener.start()
    await ingestion_manager.start()
    logger.info("Standalone OPC UA ingestor started")

    try:
        await stop_event.wait()
    finally:
        logger.info("Standalone OPC UA ingestor stopping...")
        await control_listener.stop()
        await ingestion_manager.stop()
        await availability.stop()
        await live_publisher.stop()
        await writer.stop()
        await pool.close()
        logger.info("Standalone OPC UA ingestor stopped")


def main() -> None:
    try:
        asyncio.run(run_ingestor())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
