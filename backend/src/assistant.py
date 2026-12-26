"""Authenticated backend bridge to the internal Rig AI Assistant service."""
from __future__ import annotations

import hashlib
import json
import os
import secrets
import sqlite3
import time
from http.client import HTTPConnection, HTTPSConnection
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlparse
from urllib.request import Request, urlopen

RAG_ASSISTANT_URL = os.getenv("RAG_ASSISTANT_URL", "http://rag-assistant:8000").rstrip("/")
RAG_INDEX_DB = Path(os.getenv("RAG_INDEX_DB", "/data/rag/manuals.sqlite3"))
RAG_MANUALS_DIR = Path(os.getenv("RAG_MANUALS_DIR", "/data/manuals"))
PDF_TICKET_TTL_SECONDS = 300
_pdf_tickets: dict[str, dict] = {}


class AssistantServiceError(RuntimeError):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def _service_url(path: str) -> str:
    return RAG_ASSISTANT_URL + path


def request_json(method: str, path: str, payload: dict | None = None, timeout: float = 30):
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    request = Request(
        _service_url(path), data=body, method=method,
        headers={"Accept": "application/json", **({"Content-Type": "application/json"} if body else {})},
    )
    try:
        with urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8") or "{}")
    except HTTPError as error:
        detail = f"Rig AI Assistant returned HTTP {error.code}."
        try:
            body_json = json.loads(error.read().decode("utf-8"))
            detail = body_json.get("detail") or body_json.get("error") or detail
        except Exception:
            pass
        raise AssistantServiceError(error.code, str(detail)) from error
    except (URLError, OSError, ValueError) as error:
        raise AssistantServiceError(503, f"Rig AI Assistant service is unavailable: {error}") from error


def stream_ask(payload: dict):
    """Yield the upstream SSE bytes through the backend; runs in a threadpool."""
    parsed = urlparse(RAG_ASSISTANT_URL)
    connection_class = HTTPSConnection if parsed.scheme == "https" else HTTPConnection
    connection = connection_class(parsed.hostname, parsed.port or (443 if parsed.scheme == "https" else 80), timeout=300)
    try:
        connection.request(
            "POST", "/ask", json.dumps(payload).encode("utf-8"),
            {"Content-Type": "application/json", "Accept": "text/event-stream"},
        )
        response = connection.getresponse()
        if response.status != 200:
            body = response.read().decode("utf-8", "replace")
            detail = "Rig AI Assistant service returned an error."
            try:
                detail = json.loads(body).get("detail") or detail
            except Exception:
                pass
            yield f"event: error\ndata: {json.dumps({'code': 'ASSISTANT_ERROR', 'message': detail})}\n\n"
            return
        while True:
            line = response.readline()
            if not line:
                break
            yield line
    except Exception as error:
        yield f"event: error\ndata: {json.dumps({'code': 'ASSISTANT_UNAVAILABLE', 'message': f'Rig AI Assistant service is unavailable: {error}'})}\n\n"
    finally:
        try:
            connection.close()
        except Exception:
            pass


def _doc_id(relative_path: str) -> str:
    return hashlib.sha256(relative_path.encode("utf-8")).hexdigest()[:20]


def _resolve_relative_path(doc_id: str) -> str | None:
    """Resolve a stable document ID through the authoritative RAG index."""
    try:
        payload = request_json("GET", f"/documents/{doc_id}", timeout=10)
    except AssistantServiceError as error:
        if error.status_code == 404:
            return None
        raise
    relative_path = payload.get("relative_path")
    return str(relative_path) if relative_path else None

def resolve_pdf(doc_id: str) -> tuple[Path, str] | None:
    relative_path = _resolve_relative_path(doc_id)
    if not relative_path:
        return None
    try:
        root = RAG_MANUALS_DIR.resolve(strict=True)
        path = (root / relative_path).resolve(strict=True)
        path.relative_to(root)
        if not path.is_file() or path.suffix.casefold() != ".pdf":
            return None
        return path, relative_path
    except (OSError, ValueError):
        return None


def issue_pdf_ticket(doc_id: str) -> tuple[str, int]:
    resolved = resolve_pdf(doc_id)
    if resolved is None:
        raise AssistantServiceError(404, "Manual document not found in the index.")
    now = time.time()
    for token, grant in list(_pdf_tickets.items()):
        if grant.get("expires", 0) < now:
            _pdf_tickets.pop(token, None)
    ticket = secrets.token_urlsafe(24)
    _pdf_tickets[ticket] = {"doc_id": doc_id, "expires": now + PDF_TICKET_TTL_SECONDS}
    return ticket, PDF_TICKET_TTL_SECONDS


def confirm_pdf_ticket(doc_id: str, ticket: str) -> bool:
    grant = _pdf_tickets.get(ticket)
    if not grant or grant.get("doc_id") != doc_id or grant.get("expires", 0) < time.time():
        _pdf_tickets.pop(ticket, None)
        return False
    return True


def parse_range(header: str | None, file_size: int) -> tuple[int, int] | None:
    if not header:
        return None
    value = header.strip()
    if not value.lower().startswith("bytes=") or "," in value or file_size <= 0:
        raise ValueError("Invalid range")
    spec = value[6:].strip()
    try:
        first, last = spec.split("-", 1)
        if first == "":
            suffix = int(last)
            if suffix <= 0:
                raise ValueError("Invalid range")
            return max(file_size - suffix, 0), file_size - 1
        start = int(first)
        end = int(last) if last else file_size - 1
        if start < 0 or start >= file_size or end < start:
            raise ValueError("Invalid range")
        return start, min(end, file_size - 1)
    except (TypeError, ValueError) as error:
        raise ValueError("Invalid range") from error


def pdf_file_chunks(path: Path, start: int, end: int, chunk_size: int = 64 * 1024):
    with path.open("rb") as handle:
        handle.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            piece = handle.read(min(chunk_size, remaining))
            if not piece:
                break
            remaining -= len(piece)
            yield piece


def content_disposition(path: Path) -> str:
    return f"inline; filename*=UTF-8''{quote(path.name, safe='')}"
