"""WebSocket fan-out with bounded per-client queues and optional equipment filters.

Each connected browser gets its own sender task and fixed-size queue. A slow
client therefore cannot block ingestion or other clients: old messages are
dropped for that client and the drop is counted.
"""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Optional

from fastapi import WebSocket

logger = logging.getLogger("bore.live")


def _decode_value(value):
    if isinstance(value, str):
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            return value
    return value


class LiveClient:
    __slots__ = ("websocket", "public", "queue", "sender_task", "equipment_filter")

    def __init__(
        self,
        websocket: WebSocket,
        public: bool,
        queue_size: int,
        equipment_filter: Optional[set[str]] = None,
    ):
        self.websocket = websocket
        self.public = public
        self.queue: asyncio.Queue = asyncio.Queue(maxsize=queue_size)
        self.sender_task: Optional[asyncio.Task] = None
        self.equipment_filter = equipment_filter


class LiveHub:
    def __init__(self, pool, queue_size: int = 200):
        self.pool = pool
        self.queue_size = queue_size
        self.clients: set[LiveClient] = set()
        self.dropped_messages = 0
        self._tag_equipment: dict[str, str] = {}

    def set_tag_equipment_map(self, mapping: dict[str, str]) -> None:
        self._tag_equipment = dict(mapping)

    def _filter_payload_for_client(
        self, client: LiveClient, message: dict
    ) -> Optional[dict]:
        if not client.equipment_filter:
            return message
        data = message.get("data")
        if not isinstance(data, dict):
            return message
        filtered_keys = {
            tag
            for tag in data
            if self._tag_equipment.get(tag) in client.equipment_filter
        }
        if not filtered_keys:
            return None
        filtered = dict(message)
        filtered["data"] = {k: data[k] for k in filtered_keys}
        for map_key in (
            "quality",
            "source_timestamps",
            "observed_timestamps",
            "meta",
        ):
            sub = message.get(map_key)
            if isinstance(sub, dict):
                filtered[map_key] = {k: sub[k] for k in filtered_keys if k in sub}
        return filtered

    async def _send_initial_snapshot(self, client: LiveClient) -> None:
        """Send current values from tag_current (and setup_current for auth clients)."""
        if self.pool is None:
            return
        try:
            async with self.pool.acquire() as conn:
                records = await conn.fetch(
                    """
                    SELECT tag_name, COALESCE(value_json, to_jsonb(value)) AS value,
                           time, quality_code
                    FROM tag_current
                    ORDER BY tag_name
                    """
                )
                setup_records = await conn.fetch(
                    """
                    SELECT tag_name, value, observed_at AS time, quality_code
                    FROM setup_current
                    ORDER BY tag_name
                    """
                )
        except Exception:
            logger.exception("Could not load initial WebSocket snapshot")
            return

        if records:
            snapshot_payload = self._build_snapshot_payload(records, "snapshot")
            filtered = self._filter_payload_for_client(client, snapshot_payload)
            if filtered is not None:
                try:
                    await client.websocket.send_json(filtered)
                except Exception:
                    logger.info("Client disconnected while receiving initial snapshot")
                    return

        if setup_records:
            setup_payload = self._build_snapshot_payload(setup_records, "setup_snapshot")
            filtered = self._filter_payload_for_client(client, setup_payload)
            if filtered is not None:
                try:
                    await client.websocket.send_json(filtered)
                except Exception:
                    logger.info("Client disconnected while receiving setup snapshot")

    @staticmethod
    def _build_snapshot_payload(records, tier_label: str) -> dict:
        snapshot = {}
        quality = {}
        observed = {}
        for record in records:
            tag = record["tag_name"]
            snapshot[tag] = _decode_value(record["value"])
            if record["quality_code"] is not None:
                quality[tag] = record["quality_code"]
            if record["time"] is not None:
                observed[tag] = record["time"].isoformat()
        latest_ts = max(record["time"] for record in records).isoformat()
        return {
            "data": snapshot,
            "quality": quality,
            "observed_timestamps": observed,
            "timestamp": latest_ts,
            "tier": tier_label,
        }

    async def connect(
        self,
        websocket: WebSocket,
        public: bool,
        equipment_filter: Optional[set[str]] = None,
    ) -> LiveClient:
        client = LiveClient(
            websocket, public, self.queue_size, equipment_filter=equipment_filter
        )
        # Register before snapshot fetch so live updates arriving mid-fetch queue cleanly.
        self.clients.add(client)
        await self._send_initial_snapshot(client)
        client.sender_task = asyncio.create_task(
            self._sender_loop(client), name=f"bore-ws-{'public' if public else 'auth'}"
        )
        return client

    async def _sender_loop(self, client: LiveClient) -> None:
        try:
            while True:
                message = await client.queue.get()
                await client.websocket.send_json(message)
        except asyncio.CancelledError:
            raise
        except Exception as error:
            logger.debug("WebSocket sender stopped: %s", error)
            try:
                await client.websocket.close(code=1011)
            except Exception:
                pass
        finally:
            self.clients.discard(client)

    def broadcast(self, message: dict) -> None:
        tier = str(message.get("tier", ""))
        for client in list(self.clients):
            # Signed-in and signed-out Overview readers receive the same
            # telemetry tiers; camera and page authorisation remain separate.
            payload = self._filter_payload_for_client(client, message)
            if payload is None:
                continue
            try:
                client.queue.put_nowait(payload)
            except asyncio.QueueFull:
                try:
                    client.queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
                try:
                    client.queue.put_nowait(payload)
                except asyncio.QueueFull:
                    pass
                self.dropped_messages += 1

    async def disconnect(self, client: LiveClient) -> None:
        self.clients.discard(client)
        if client.sender_task is not None and not client.sender_task.done():
            client.sender_task.cancel()
        if client.sender_task is not None:
            await asyncio.gather(client.sender_task, return_exceptions=True)

    async def close(self) -> None:
        clients = list(self.clients)
        self.clients.clear()
        for client in clients:
            if client.sender_task is not None and not client.sender_task.done():
                client.sender_task.cancel()
            try:
                await client.websocket.close(code=1001)
            except Exception:
                pass
        await asyncio.gather(
            *(client.sender_task for client in clients if client.sender_task is not None),
            return_exceptions=True,
        )
