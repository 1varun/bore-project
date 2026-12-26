"""Minimal Modbus TCP client for the single-source Modbus Ingest page.

The project intentionally has no third-party Modbus dependency, so this module
implements the four standard read functions directly over a TCP socket.
"""

from __future__ import annotations

import socket
import struct
import time

REGISTER_TYPES = {
    "coil": {"function_code": 1, "bits": True, "label": "Coil"},
    "discrete": {"function_code": 2, "bits": True, "label": "Discrete input"},
    "holding": {"function_code": 3, "bits": False, "label": "Holding register"},
    "input": {"function_code": 4, "bits": False, "label": "Input register"},
}

REGISTER_DATA_TYPES = {
    "uint16": 1,
    "int16": 1,
    "uint32": 2,
    "int32": 2,
    "float32": 2,
    "uint32_swapped": 2,
    "int32_swapped": 2,
    "float32_swapped": 2,
}

ALLOWED_DATA_TYPES = set(REGISTER_DATA_TYPES) | {"bool"}


class ModbusError(Exception):
    """A connection, framing, timeout, or Modbus exception response error."""


def words_for_data_type(data_type: str) -> int:
    return REGISTER_DATA_TYPES.get(data_type, 1)


def _hex_bytes(data: bytes) -> bytes:
    return data


def build_read_request(transaction_id: int, unit_id: int, function_code: int, address: int, quantity: int) -> bytes:
    pdu = struct.pack(">BHH", function_code, address, quantity)
    adu = struct.pack(">HHHB", transaction_id & 0xFFFF, 0, len(pdu) + 1, unit_id & 0xFF) + pdu
    return adu


def decode_register_values(registers: list[int], data_type: str) -> float | int:
    if not registers:
        raise ModbusError("Device returned no register values.")
    if data_type == "uint16":
        return registers[0] & 0xFFFF
    if data_type == "int16":
        return struct.unpack(">h", struct.pack(">H", registers[0] & 0xFFFF))[0]
    if data_type in ("uint32", "int32", "float32", "uint32_swapped", "int32_swapped", "float32_swapped"):
        if len(registers) < 2:
            raise ModbusError("Device returned too few registers for a 32-bit value.")
        regs = list(registers)
        base = data_type
        if data_type.endswith("_swapped"):
            regs = [regs[1], regs[0]]
            base = data_type[:-8]
        raw = struct.pack(">HH", regs[0] & 0xFFFF, regs[1] & 0xFFFF)
        if base == "uint32":
            return struct.unpack(">I", raw)[0]
        if base == "int32":
            return struct.unpack(">i", raw)[0]
        return struct.unpack(">f", raw)[0]
    raise ModbusError(f"Unsupported data type: {data_type}")


def _recv_exact(sock: socket.socket, length: int) -> bytes:
    chunks = bytearray()
    while len(chunks) < length:
        chunk = sock.recv(length - len(chunks))
        if not chunk:
            raise ModbusError("Device closed the connection.")
        chunks.extend(chunk)
    return bytes(chunks)


def _read_once(sock: socket.socket, transaction_id: int, unit_id: int, parameter: dict) -> float | int:
    register_type = parameter["register_type"]
    meta = REGISTER_TYPES[register_type]
    data_type = parameter["data_type"]
    if meta["bits"]:
        if data_type != "bool":
            raise ModbusError(f"{parameter['name']}: coils/discrete inputs require data type bool.")
        quantity = 1
    else:
        if data_type not in REGISTER_DATA_TYPES:
            raise ModbusError(f"{parameter['name']}: unsupported register data type {data_type}.")
        quantity = words_for_data_type(data_type)

    address = int(parameter["address"])
    request = build_read_request(transaction_id, unit_id, meta["function_code"], address, quantity)
    sock.sendall(request)
    header = _recv_exact(sock, 7)
    response_tid, protocol_id, length, response_unit = struct.unpack(">HHHB", header)
    if protocol_id != 0:
        raise ModbusError("Invalid Modbus protocol identifier in response.")
    if response_tid != (transaction_id & 0xFFFF):
        raise ModbusError("Mismatched Modbus transaction ID in response.")
    body = _recv_exact(sock, length - 1)
    if len(body) < 2:
        raise ModbusError("Short Modbus response.")
    response_fc = body[0]
    if response_fc & 0x80:
        exception_code = body[1]
        raise ModbusError(f"Modbus exception {exception_code} (function {response_fc & 0x7F}).")
    if response_fc != meta["function_code"]:
        raise ModbusError(f"Unexpected Modbus function code {response_fc}.")
    if meta["bits"]:
        if len(body) < 2:
            raise ModbusError("Short coil response.")
        value = 1 if (body[1] & 1) else 0
    else:
        byte_count = body[1]
        if len(body) < 2 + byte_count or byte_count < quantity * 2:
            raise ModbusError("Incomplete register response.")
        registers = [int.from_bytes(body[2 + i * 2 : 4 + i * 2], "big") for i in range(quantity)]
        if data_type == "bool":
            raise ModbusError(f"{parameter['name']}: register parameters cannot use bool data type.")
        value = decode_register_values(registers, data_type)

    if isinstance(value, float) and value != value:  # NaN guard for float registers
        raise ModbusError("Register decoded to NaN.")
    scale = float(parameter.get("scale", 1) if parameter.get("scale") is not None else 1)
    raw_offset = parameter.get("value_offset", parameter.get("offset", 0))
    offset = float(raw_offset if raw_offset is not None else 0)
    return value * scale + offset


def read_modbus_parameters(source: dict, parameters: list[dict]) -> tuple[list[dict], float]:
    """Read every configured parameter over one TCP connection.

    Returns ([{parameter_id, name, value, unit}], elapsed_ms). Raises ModbusError
    with a useful message on connection/protocol/configuration failure.
    """
    if not parameters:
        raise ModbusError("No parameters are configured for this Modbus source.")
    host = str(source.get("host") or "").strip()
    port = int(source.get("port") or 502)
    unit_id = int(source.get("unit_id") or 1)
    timeout = float(source.get("timeout_seconds") or 2)
    started = time.perf_counter()
    results = []
    try:
        with socket.create_connection((host, port), timeout=timeout) as sock:
            sock.settimeout(timeout)
            for index, parameter in enumerate(parameters, start=1):
                try:
                    value = _read_once(sock, index, unit_id, parameter)
                except Exception as error:
                    if isinstance(error, ModbusError):
                        raise ModbusError(f"{parameter.get('name') or 'Parameter'}: {error}") from error
                    raise ModbusError(f"{parameter.get('name') or 'Parameter'}: {error}") from error
                results.append({
                    "parameter_id": parameter.get("id"),
                    "name": parameter.get("name") or "Parameter",
                    "value": float(value),
                    "unit": parameter.get("unit") or "",
                })
    except ModbusError:
        raise
    except (OSError, TimeoutError) as error:
        raise ModbusError(f"Could not connect to {host}:{port} — {error}") from error
    return results, round((time.perf_counter() - started) * 1000, 1)
