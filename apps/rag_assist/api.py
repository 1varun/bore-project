"""Internal FastAPI service for the Rig AI Assistant.

This is the production API wrapper around the existing SQLite index, retrieval
functions and Ollama client. The Streamlit prototype UI has been removed; the
dashboard talks to this service through the authenticated Bore backend.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import sqlite3
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import requests
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from manual_assistant import (
    EmbeddingSearchCache,
    get_index_health,
    get_index_metadata,
    index_directory,
    list_index_filters,
    open_database,
    search_chunks,
)
from ollama_client import OllamaClient, OllamaError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("bore-rag-assistant")

DB_PATH = Path(os.getenv("RAG_DB_PATH", "/data/rag/manuals.sqlite3"))
MANUALS_DIR = Path(os.getenv("RAG_MANUALS_DIR", "/data/manuals"))
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://ollama:11434").rstrip("/")
ANSWER_MODEL = os.getenv("RAG_ANSWER_MODEL", "llama3.2")
EMBEDDING_MODEL = os.getenv("RAG_EMBEDDING_MODEL", "nomic-embed-text")
DEFAULT_TOP_K = int(os.getenv("RAG_TOP_K", "6"))
MAX_TOP_K = 12

_embedding_cache = EmbeddingSearchCache(str(DB_PATH))
_answer_slots = threading.BoundedSemaphore(1)
_index_lock = threading.Lock()
_index_job: dict[str, Any] = {"status": "idle"}


class QueryRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    categories: list[str] = Field(default_factory=list)
    doc_ids: list[str] = Field(default_factory=list)
    top_k: int = Field(DEFAULT_TOP_K, ge=2, le=MAX_TOP_K)


class IndexRequest(BaseModel):
    force: bool = False


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _doc_id(relative_path: str) -> str:
    return hashlib.sha256(relative_path.encode("utf-8")).hexdigest()[:20]


def _is_within(root: Path, path: Path) -> bool:
    try:
        path.resolve(strict=True).relative_to(root.resolve(strict=True))
        return True
    except (OSError, ValueError):
        return False


def _normalize_document_paths() -> None:
    """Map legacy Windows doc_path values to the current Linux manuals root.

    The JSON/text chunks and relative paths are unchanged; only the internal
    lookup key is rewritten so indexing and citation resolution agree.
    """
    connection = open_database(DB_PATH)
    changed = 0
    try:
        connection.execute("PRAGMA foreign_keys = OFF")
        root = MANUALS_DIR.resolve()
        rows = connection.execute("SELECT doc_path, relative_path FROM documents").fetchall()
        known = {row[0] for row in rows}
        for old_path, relative_path in rows:
            if not relative_path:
                continue
            candidate = (root / relative_path).resolve()
            if not _is_within(root, candidate) or not candidate.is_file():
                continue
            new_path = str(candidate)
            if new_path == old_path or new_path in known:
                continue
            connection.execute("UPDATE documents SET doc_path = ? WHERE doc_path = ?", (new_path, old_path))
            connection.execute("UPDATE chunks SET doc_path = ? WHERE doc_path = ?", (new_path, old_path))
            known.discard(old_path)
            known.add(new_path)
            changed += 1
        connection.commit()
        connection.execute("PRAGMA foreign_keys = ON")
        if changed:
            logger.info("Normalized %s legacy manual document paths to %s", changed, root)
    except Exception:
        connection.rollback()
        logger.exception("Manual index path normalization failed")
    finally:
        connection.close()


def _ollama_models() -> dict[str, Any]:
    try:
        response = requests.get(OLLAMA_URL + "/api/tags", timeout=4)
        response.raise_for_status()
        installed = [item.get("name", "") for item in response.json().get("models", []) if item.get("name")]
        return {"reachable": True, "installed": installed}
    except Exception as error:
        return {"reachable": False, "installed": [], "error": str(error)[:240]}


def _model_installed(installed: list[str], wanted: str) -> bool:
    for name in installed:
        if name == wanted or name == f"{wanted}:latest" or name.split(":")[0] == wanted:
            return True
    return False


def _status_sync(include_zero_docs: bool = False) -> dict[str, Any]:
    connection = open_database(DB_PATH)
    try:
        metadata = get_index_metadata(connection)
        health = get_index_health(connection)
        categories, _manuals = list_index_filters(connection)
    finally:
        connection.close()
    models = _ollama_models()
    installed = models.get("installed", [])
    result: dict[str, Any] = {
        "index": {
            "documents": health.total_documents,
            "searchable_documents": health.searchable_documents,
            "zero_chunk_documents": len(health.zero_chunk_documents),
            "total_chunks": health.total_chunks,
            "embedded_chunks": health.embedded_chunks,
            "total_pages": health.total_pages,
            "empty_pages": health.empty_pages,
            "garbled_pages": health.garbled_pages,
            "duplicate_manual_names": health.duplicate_manual_names,
            "categories": len(categories),
            "embedding_model": metadata.get("embedding_model", ""),
            "schema_version": metadata.get("schema_version", ""),
        },
        "models": {
            "ollama_url": OLLAMA_URL,
            "ollama_reachable": bool(models.get("reachable")),
            "installed": installed,
            "answer_model": ANSWER_MODEL,
            "embedding_model": EMBEDDING_MODEL,
            "answer_model_available": _model_installed(installed, ANSWER_MODEL),
            "embedding_model_available": _model_installed(installed, EMBEDDING_MODEL),
        },
        "job": dict(_index_job),
    }
    if include_zero_docs:
        result["zero_chunk_manuals"] = [
            {
                "manual_name": doc.manual_name,
                "relative_path": doc.relative_path,
                "category": doc.category,
                "page_count": doc.page_count,
                "empty_pages": doc.empty_pages,
                "garbled_pages": doc.garbled_pages,
            }
            for doc in health.zero_chunk_documents
        ]
    return result


def _filters_sync() -> dict[str, Any]:
    connection = open_database(DB_PATH)
    try:
        categories, _ = list_index_filters(connection)
        rows = connection.execute(
            "SELECT manual_name, relative_path, category FROM documents "
            "WHERE relative_path != '' ORDER BY category COLLATE NOCASE, relative_path COLLATE NOCASE"
        ).fetchall()
    finally:
        connection.close()
    return {
        "categories": categories,
        "manuals": [
            {"id": _doc_id(relative), "manual_name": name, "relative_path": relative, "category": category}
            for name, relative, category in rows
        ],
    }


def _documents_for_ids(connection: sqlite3.Connection, doc_ids: list[str]) -> Optional[list[str]]:
    if not doc_ids:
        return None
    wanted = set(doc_ids)
    rows = connection.execute("SELECT doc_path, relative_path FROM documents").fetchall()
    matched = [row[0] for row in rows if _doc_id(row[1]) in wanted]
    return matched


def _source_payload(source) -> dict[str, Any]:
    return {
        "id": _doc_id(source.relative_path or source.manual_name),
        "manual_name": source.manual_name,
        "relative_path": source.relative_path,
        "category": source.category,
        "page": source.page,
        "score": round(float(source.score), 5),
        "content": source.content,
    }


def _search_sync(question: str, categories: list[str], doc_ids: list[str], top_k: int) -> dict[str, Any]:
    started = time.perf_counter()
    embedding_error = None
    embedding = None
    try:
        client = OllamaClient(OLLAMA_URL, ANSWER_MODEL, EMBEDDING_MODEL)
        try:
            embedding = client.embed([question], is_query=True)[0]
        finally:
            client.close()
    except OllamaError as error:
        embedding_error = str(error)

    connection = open_database(DB_PATH)
    try:
        allowed_paths = _documents_for_ids(connection, doc_ids)
        if doc_ids and not allowed_paths:
            sources = []
        else:
            sources = search_chunks(
                connection,
                question,
                query_embedding=embedding,
                limit=top_k,
                embedding_cache=_embedding_cache,
                categories=categories or None,
                doc_paths=allowed_paths,
            )
    finally:
        connection.close()
    return {
        "sources": [_source_payload(source) for source in sources],
        "retrieval_mode": "hybrid" if embedding is not None else "keyword",
        "embedding_error": embedding_error,
        "elapsed_ms": round((time.perf_counter() - started) * 1000),
    }


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _ask_stream(question: str, retrieval: dict[str, Any]):
    yield _sse("retrieval", retrieval)
    sources_payload = retrieval["sources"]
    if not sources_payload:
        yield _sse("done", {"answer": "", "empty": True})
        return

    try:
        connection = open_database(DB_PATH)
        try:
            # Recreate SearchResult objects from the internal retrieval pass is
            # avoided: build a tiny shim accepted by OllamaClient. The fields
            # used by the chat prompt are relative_path, manual_name, page, content.
            from manual_assistant import SearchResult

            sources = [
                SearchResult(
                    manual_name=item["manual_name"], doc_path="", page=item["page"],
                    content=item["content"], score=item["score"],
                    relative_path=item["relative_path"], category=item["category"],
                )
                for item in sources_payload
            ]
        finally:
            connection.close()

        client = OllamaClient(OLLAMA_URL, ANSWER_MODEL, EMBEDDING_MODEL)
        parts: list[str] = []
        try:
            # Ollama itself queues requests (OLLAMA_NUM_PARALLEL=1). A process-wide
            # Python semaphore must not be held across streaming yields: a
            # disconnected HTTP client can leave the generator suspended and
            # leak the only answer slot forever.
            for token in client.stream_answer(question, sources):
                parts.append(token)
                yield _sse("token", {"text": token})
            yield _sse("done", {"answer": "".join(parts), "empty": False})
        finally:
            client.close()
    except OllamaError as error:
        yield _sse("error", {"code": "ANSWER_MODEL_ERROR", "message": str(error)})
    except Exception as error:
        logger.exception("RAG answer stream failed")
        yield _sse("error", {"code": "INTERNAL_ERROR", "message": f"Manual answer failed: {error}"})


def _run_index_job(force: bool) -> None:
    global _index_job
    try:
        connection = open_database(DB_PATH)
        client = OllamaClient(OLLAMA_URL, ANSWER_MODEL, EMBEDDING_MODEL)

        def progress(current: int, total: int, filename: str) -> None:
            with _index_lock:
                _index_job.update({
                    "current": current,
                    "total": total,
                    "filename": filename,
                    "progress": round(current / max(total, 1) * 100, 1),
                    "updated_at": _now(),
                })

        try:
            report = index_directory(
                connection,
                MANUALS_DIR,
                embed_texts=client.embed,
                force=force,
                embedding_model=EMBEDDING_MODEL,
                progress_callback=progress,
            )
        finally:
            client.close()
            connection.close()
        _embedding_cache.invalidate()
        with _index_lock:
            _index_job.update({
                "status": "completed",
                "progress": 100.0,
                "finished_at": _now(),
                "result": dict(report.__dict__),
            })
        logger.info("Manual index update completed: %s", report)
    except Exception as error:
        logger.exception("Manual index update failed")
        with _index_lock:
            _index_job.update({
                "status": "failed",
                "finished_at": _now(),
                "error": str(error)[:1000],
            })


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        await asyncio.to_thread(_normalize_document_paths)
    except Exception:
        logger.exception("Startup path normalization failed")
    logger.info("RAG assistant service ready (index=%s, manuals=%s)", DB_PATH, MANUALS_DIR)
    yield


app = FastAPI(title="Bore RAG Assistant", lifespan=lifespan)


@app.get("/health")
async def health():
    try:
        return await asyncio.to_thread(_status_sync)
    except Exception as error:
        logger.exception("RAG health failed")
        return JSONResponse(status_code=503, content={"ok": False, "error": str(error)})


@app.get("/filters")
async def filters():
    try:
        return await asyncio.to_thread(_filters_sync)
    except Exception as error:
        logger.exception("RAG filters failed")
        raise HTTPException(status_code=503, detail=f"Manual index unavailable: {error}")


async def _retrieve(request: QueryRequest) -> dict[str, Any]:
    question = request.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Enter a question about the manuals.")
    return await asyncio.to_thread(
        _search_sync, question, request.categories, request.doc_ids, request.top_k,
    )


@app.post("/search")
async def search(request: QueryRequest):
    return await _retrieve(request)


@app.post("/ask")
async def ask(request: QueryRequest):
    retrieval = await _retrieve(request)
    return StreamingResponse(
        _ask_stream(request.question.strip(), retrieval),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-store", "X-Accel-Buffering": "no"},
    )


@app.get("/documents/{doc_id}")
async def document_info(doc_id: str):
    def lookup():
        connection = open_database(DB_PATH)
        try:
            rows = connection.execute(
                "SELECT manual_name, relative_path, category FROM documents WHERE relative_path != ''"
            ).fetchall()
            for manual_name, relative_path, category in rows:
                if _doc_id(relative_path) == doc_id:
                    path = (MANUALS_DIR / relative_path).resolve()
                    if not _is_within(MANUALS_DIR, path) or not path.is_file():
                        return None
                    return {
                        "id": doc_id, "manual_name": manual_name,
                        "relative_path": relative_path, "category": category,
                    }
            return None
        finally:
            connection.close()
    found = await asyncio.to_thread(lookup)
    if not found:
        raise HTTPException(status_code=404, detail="Manual document not found in the index.")
    return found


@app.get("/admin/status")
async def admin_status():
    payload = await asyncio.to_thread(_status_sync, True)
    payload["manuals_root"] = str(MANUALS_DIR)
    payload["index_path"] = str(DB_PATH)
    return payload


@app.post("/admin/index")
async def admin_index(request: IndexRequest):
    global _index_job
    status = await asyncio.to_thread(_status_sync)
    if not status["models"]["embedding_model_available"]:
        raise HTTPException(
            status_code=503,
            detail=f"Embedding model '{EMBEDDING_MODEL}' is not installed in Ollama. Download the models before indexing.",
        )
    with _index_lock:
        if _index_job.get("status") == "running":
            raise HTTPException(status_code=409, detail="A manual index update is already running.")
        _index_job = {
            "status": "running",
            "force": bool(request.force),
            "progress": 0.0,
            "current": 0,
            "total": 0,
            "filename": "",
            "started_at": _now(),
            "updated_at": _now(),
            "finished_at": None,
            "result": None,
            "error": None,
        }
    thread = threading.Thread(target=_run_index_job, args=(bool(request.force),), daemon=True, name="bore-rag-index")
    thread.start()
    return {"job": dict(_index_job)}
