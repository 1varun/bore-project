"""Modbus TCP and WITSML telemetry egress runtime."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import math
import re
import struct
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from urllib import error as urlerror
from urllib import request as urlrequest

logger = logging.getLogger("bore-egress")

WITSML_NS = "http://www.witsml.org/schemas/1series"
WITSML_VERSION = "1.4.1.1"
ET.register_namespace("", WITSML_NS)


class EgressError(Exception):
    pass


def _json_value(value):
    if isinstance(value, str):
        try:
            return json.loads(value)
        except (TypeError, ValueError):
            return value
    return value


def _slug(value: str, fallback: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9_.-]+", "-", str(value or "").strip()).strip("-._")
    return slug or fallback


def _witsml_text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, (int, float)):
        if isinstance(value, float) and not math.isfinite(value):
            return ""
        return f"{value:.12g}" if isinstance(value, float) else str(value)
    text = str(value)
    if any(character in text for character in [",", '"', "\n", "\r"]):
        return '"' + text.replace('"', '""') + '"'
    return text


def build_witsml_log_xml(config: dict, parameters: list[dict], values: dict, timestamp: datetime) -> str:
    """Build a single-row WITSML 1.4.1.1 <logs><log><logData> document."""
    root = ET.Element(f"{{{WITSML_NS}}}logs", {"version": WITSML_VERSION})
    well_name = str(config.get("well_name") or "Well")
    wellbore_name = str(config.get("wellbore_name") or "Wellbore")
    log_name = str(config.get("log_name") or "Boreline Live Log")
    uid_well = _slug(well_name, "well")
    uid_wellbore = _slug(wellbore_name, "wellbore")
    uid_log = _slug(log_name, "boreline-log")
    log = ET.SubElement(root, f"{{{WITSML_NS}}}log", {
        "uid": uid_log, "uidWell": uid_well, "uidWellbore": uid_wellbore,
    })
    for element, text in [
        ("nameWell", well_name), ("nameWellbore", wellbore_name), ("name", log_name),
    ]:
        ET.SubElement(log, f"{{{WITSML_NS}}}{element}").text = text
    ET.SubElement(log, f"{{{WITSML_NS}}}objectGrowing").text = "true"

    for index, parameter in enumerate(parameters, start=1):
        info = ET.SubElement(log, f"{{{WITSML_NS}}}logCurveInfo", {"uid": f"curve-{index:03d}"})
        ET.SubElement(info, f"{{{WITSML_NS}}}mnemonic").text = parameter.get("tag_name") or ""
        ET.SubElement(info, f"{{{WITSML_NS}}}unit").text = parameter.get("unit") or ""
        ET.SubElement(info, f"{{{WITSML_NS}}}curveAlias").text = parameter.get("description") or parameter.get("tag_name") or ""

    log_data = ET.SubElement(log, f"{{{WITSML_NS}}}logData")
    names = ["TIME"] + [parameter.get("tag_name") or "" for parameter in parameters]
    units = ["date time"] + [parameter.get("unit") or "" for parameter in parameters]
    row = [timestamp.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")]
    for parameter in parameters:
        row.append(_witsml_text(values.get(parameter.get("tag_name"))))
    ET.SubElement(log_data, f"{{{WITSML_NS}}}mnemonicList").text = ",".join(names)
    ET.SubElement(log_data, f"{{{WITSML_NS}}}unitList").text = ",".join(units)
    ET.SubElement(log_data, f"{{{WITSML_NS}}}data").text = ",".join(row)
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode")


def post_witsml(url: str, payload: str, *, timeout: float, username: str = "", password: str = "") -> tuple[int, str]:
    headers = {
        "Content-Type": "application/xml; charset=utf-8",
        "Accept": "application/xml, text/xml, */*",
        "User-Agent": "Boreline-WITSML-Egress/1.0",
    }
    if username:
        token = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
        headers["Authorization"] = f"Basic {token}"
    request = urlrequest.Request(
        url, data=payload.encode("utf-8"), headers=headers, method="POST",
    )
    try:
        with urlrequest.urlopen(request, timeout=timeout) as response:
            body = response.read(2048)
            return int(response.status), body.decode("utf-8", "replace")
    except urlerror.HTTPError as error:
        try:
            body = error.read(2048).decode("utf-8", "replace")
        except Exception:
            body = ""
        return int(error.code), body


class EgressManager:
    """Owns the single active Modbus server or WITSML push task."""

    def __init__(self, pool, modbus_port: int = 5020):
        self.pool = pool
        self.modbus_port = int(modbus_port)
        self._protocol = None
        self._parameters = []
        self._config = {}
        self._task = None
        self._server = None
        self._client_tasks: set[asyncio.Task] = set()
        self._registers: dict[int, int] = {}

    async def restore(self):
        """Resume the saved configuration after a backend restart, if it was running."""
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow("SELECT * FROM egress_configuration WHERE id = 1")
        if row and row["running"]:
            try:
                await self.start_runtime(row["protocol"], list(row["parameter_names"]), dict(_json_value(row["config"]) or {}))
                logger.info("Restored %s egress runtime", row["protocol"])
            except Exception as error:
                message = str(error)[:1000]
                async with self.pool.acquire() as conn:
                    await conn.execute(
                        "UPDATE egress_configuration SET running = FALSE, last_error = $1, updated_at = NOW() WHERE id = 1",
                        message,
                    )
                logger.warning("Could not restore egress runtime: %s", message)

    async def start_runtime(self, protocol: str, parameter_names: list[str], config: dict):
        await self.stop_runtime()
        self._protocol = protocol
        self._parameters = list(parameter_names)
        self._config = dict(config or {})
        if protocol == "modbus":
            try:
                self._server = await asyncio.start_server(self._handle_modbus_client, "0.0.0.0", self.modbus_port)
            except OSError as error:
                self._protocol = None
                raise EgressError(f"Could not start Modbus TCP server on port {self.modbus_port}: {error}") from error
            try:
                await self._refresh_modbus_values()
            except Exception:
                self._server.close()
                await self._server.wait_closed()
                self._server = None
                self._protocol = None
                raise
            self._task = asyncio.create_task(self._modbus_loop(), name="bore-egress-modbus")
            logger.info("Modbus egress server listening on port %d (%d parameters)", self.modbus_port, len(parameter_names))
        elif protocol == "witsml":
            self._task = asyncio.create_task(self._witsml_loop(), name="bore-egress-witsml")
            logger.info("WITSML egress started (%d parameters)", len(parameter_names))
        else:
            raise EgressError("Unknown egress protocol.")

    async def stop_runtime(self):
        if self._task:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
            self._task = None
        if self._server:
            self._server.close()
            try:
                await self._server.wait_closed()
            except Exception:
                pass
            self._server = None
        for task in list(self._client_tasks):
            task.cancel()
        if self._client_tasks:
            await asyncio.gather(*list(self._client_tasks), return_exceptions=True)
            self._client_tasks.clear()
        self._registers = {}
        self._protocol = None
        self._parameters = []
        self._config = {}

    async def _modbus_loop(self):
        try:
            while True:
                try:
                    await self._refresh_modbus_values()
                except asyncio.CancelledError:
                    raise
                except Exception as error:
                    await self._record_error(error)
                interval = max(0.5, float(self._config.get("update_interval_seconds") or 1))
                await asyncio.sleep(interval)
        except asyncio.CancelledError:
            raise

    async def _refresh_modbus_values(self):
        names = self._parameters
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT s.tag_name, c.value
                FROM unnest($1::text[]) WITH ORDINALITY AS s(tag_name, ord)
                LEFT JOIN tag_current c ON c.tag_name = s.tag_name
                ORDER BY s.ord
                """,
                names,
            )
        values = {row["tag_name"]: row["value"] for row in rows}
        start = int(self._config.get("start_address") or 0)
        swapped = self._config.get("word_order") == "CDAB"
        registers = {}
        for index, tag_name in enumerate(names):
            raw = values.get(tag_name)
            numeric = float(raw) if raw is not None else float("nan")
            words = struct.unpack(">HH", struct.pack(">f", numeric))
            if swapped:
                words = (words[1], words[0])
            address = start + index * 2
            registers[address] = words[0]
            registers[address + 1] = words[1]
        self._registers = registers
        now = datetime.now(timezone.utc)
        async with self.pool.acquire() as conn:
            await conn.execute(
                """
                UPDATE egress_configuration
                SET last_attempt_at = $1, last_sent_at = $1, sent_count = sent_count + 1,
                    last_error = NULL, last_status_code = NULL, updated_at = NOW()
                WHERE id = 1
                """,
                now,
            )

    async def _record_error(self, error: Exception):
        message = str(error)[:1000]
        logger.warning("Egress runtime error: %s", message)
        try:
            async with self.pool.acquire() as conn:
                await conn.execute(
                    "UPDATE egress_configuration SET last_attempt_at = NOW(), last_error = $1, updated_at = NOW() WHERE id = 1",
                    message,
                )
        except Exception:
            logger.exception("Could not store egress error")

    async def _handle_modbus_client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        task = asyncio.current_task()
        if task:
            self._client_tasks.add(task)
        configured_fc = 3 if self._config.get("register_type") == "holding" else 4
        unit_id = int(self._config.get("unit_id") or 1)
        try:
            while True:
                header = await reader.readexactly(7)
                transaction_id, protocol_id, length, unit = struct.unpack(">HHHB", header)
                if protocol_id != 0 or length < 2 or length > 254:
                    break
                pdu = await reader.readexactly(length - 1)
                function_code = pdu[0]
                if unit != unit_id:
                    body = bytes([function_code | 0x80, 0x0B])
                elif function_code != configured_fc:
                    body = bytes([function_code | 0x80, 0x01])
                elif len(pdu) < 5:
                    body = bytes([function_code | 0x80, 0x03])
                else:
                    address, quantity = struct.unpack(">HH", pdu[1:5])
                    if quantity < 1 or quantity > 125 or address + quantity > 65536:
                        body = bytes([function_code | 0x80, 0x03])
                    else:
                        values = [self._registers.get(address + offset, 0) for offset in range(quantity)]
                        raw = b"".join(struct.pack(">H", value) for value in values)
                        body = bytes([function_code, len(raw)]) + raw
                response = struct.pack(">HHHB", transaction_id, 0, len(body) + 1, unit_id) + body
                writer.write(response)
                await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionError, BrokenPipeError):
            pass
        finally:
            try:
                writer.close()
                await writer.wait_closed()
            except Exception:
                pass
            if task:
                self._client_tasks.discard(task)

    async def _witsml_loop(self):
        try:
            while True:
                try:
                    async with self.pool.acquire() as conn:
                        rows = await conn.fetch(
                            """
                            SELECT s.tag_name, t.unit, t.value_kind,
                                   COALESCE(c.value_json, to_jsonb(c.value)) AS value
                            FROM unnest($1::text[]) WITH ORDINALITY AS s(tag_name, ord)
                            JOIN opc_tags t ON t.tag_name = s.tag_name
                            LEFT JOIN tag_current c ON c.tag_name = s.tag_name
                            ORDER BY s.ord
                            """,
                            self._parameters,
                        )
                    parameters = [{"tag_name": row["tag_name"], "unit": row["unit"] or ""} for row in rows]
                    values = {row["tag_name"]: _json_value(row["value"]) for row in rows}
                    kind_by_tag = {row["tag_name"]: row["value_kind"] for row in rows}
                    # JSON numbers already come back numeric; booleans/text are kept as-is.
                    for tag_name, kind in kind_by_tag.items():
                        if kind == "boolean" and not isinstance(values.get(tag_name), bool):
                            values[tag_name] = bool(values.get(tag_name))
                    timestamp = datetime.now(timezone.utc)
                    payload = build_witsml_log_xml(self._config, parameters, values, timestamp)
                    try:
                        status_code, body = await asyncio.to_thread(
                            post_witsml,
                            str(self._config.get("endpoint_url") or ""),
                            payload,
                            timeout=float(self._config.get("timeout_seconds") or 5),
                            username=str(self._config.get("username") or ""),
                            password=str(self._config.get("password") or ""),
                        )
                    except Exception as error:
                        await self._record_error(error)
                    else:
                        now = datetime.now(timezone.utc)
                        success = 200 <= status_code < 300
                        async with self.pool.acquire() as conn:
                            if success:
                                await conn.execute(
                                    """
                                    UPDATE egress_configuration
                                    SET last_attempt_at = $1, last_sent_at = $1, sent_count = sent_count + 1,
                                        last_error = NULL, last_status_code = $2, updated_at = NOW()
                                    WHERE id = 1
                                    """,
                                    now, status_code,
                                )
                            else:
                                snippet = body[:300] if body else ""
                                message = f"WITSML endpoint returned HTTP {status_code}" + (f": {snippet}" if snippet else "")
                                await conn.execute(
                                    """
                                    UPDATE egress_configuration
                                    SET last_attempt_at = $1, last_error = $2, last_status_code = $3, updated_at = NOW()
                                    WHERE id = 1
                                    """,
                                    now, message[:1000], status_code,
                                )
                except asyncio.CancelledError:
                    raise
                except Exception as error:
                    await self._record_error(error)
                interval = max(1.0, float(self._config.get("send_interval_seconds") or 5))
                await asyncio.sleep(interval)
        except asyncio.CancelledError:
            raise
