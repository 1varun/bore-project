import re
import sqlite3
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional, Sequence

import numpy as np
import pymupdf


DEFAULT_CHUNK_SIZE = 1400
DEFAULT_CHUNK_OVERLAP = 200
SCHEMA_VERSION = "2"

_STOPWORDS = frozenset(
    {
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "by",
        "can",
        "do",
        "does",
        "for",
        "from",
        "how",
        "i",
        "in",
        "is",
        "it",
        "of",
        "on",
        "or",
        "should",
        "that",
        "the",
        "their",
        "this",
        "to",
        "was",
        "what",
        "when",
        "where",
        "which",
        "who",
        "why",
        "will",
        "with",
        "you",
        "your",
    }
)


@dataclass
class SearchResult:
    manual_name: str
    doc_path: str
    page: int
    content: str
    score: float
    relative_path: str = ""
    category: str = ""


@dataclass
class IndexReport:
    indexed: int
    skipped: int
    empty_pages: int
    removed: int
    garbled_pages: int = 0


@dataclass
class UnsearchableDocument:
    manual_name: str
    doc_path: str
    relative_path: str
    category: str
    page_count: int
    empty_pages: int
    garbled_pages: int


@dataclass
class IndexHealth:
    total_documents: int
    searchable_documents: int
    zero_chunk_documents: list[UnsearchableDocument]
    total_chunks: int
    embedded_chunks: int
    total_pages: int
    empty_pages: int
    garbled_pages: int
    duplicate_manual_names: int


def sanitize_page_text(text: str) -> tuple[str, bool]:
    """Strip PDF control characters and detect pages with broken font encodings.

    Returns ``(cleaned_text, is_garbled)``.
    """
    if not text or not text.strip():
        return "", False

    kept_lines: list[str] = []
    total_non_ws = 0
    total_ctrl = 0

    for raw_line in text.splitlines():
        line_non_ws = 0
        line_ctrl = 0
        cleaned_chars: list[str] = []
        for ch in raw_line:
            code = ord(ch)
            is_ctrl = (code < 32 and ch not in "\t\r") or code == 127 or ch == "\ufffd"
            if not ch.isspace():
                line_non_ws += 1
            if is_ctrl:
                line_ctrl += 1
            else:
                cleaned_chars.append(ch)

        total_non_ws += line_non_ws
        total_ctrl += line_ctrl

        if line_non_ws > 0 and (line_ctrl / line_non_ws) > 0.25:
            continue
        cleaned_line = "".join(cleaned_chars).rstrip()
        if cleaned_line.strip():
            kept_lines.append(cleaned_line)

    cleaned = "\n".join(kept_lines)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()

    if not cleaned:
        return "", total_ctrl > 0
    if total_non_ws > 0 and (total_ctrl / total_non_ws) > 0.30 and len(cleaned) < 120:
        return "", True
    if not any(ch.isalnum() for ch in cleaned):
        return "", total_ctrl > 0
    return cleaned, False


def _bbox_inside_any(
    block_bbox: tuple[float, float, float, float],
    table_bboxes: Sequence[tuple[float, float, float, float]],
) -> bool:
    bx0, by0, bx1, by1 = block_bbox
    cx = (bx0 + bx1) * 0.5
    cy = (by0 + by1) * 0.5
    for tx0, ty0, tx1, ty1 in table_bboxes:
        if tx0 <= cx <= tx1 and ty0 <= cy <= ty1:
            return True
    return False


def extract_page_text(page: pymupdf.Page) -> str:
    """Extract page text while preserving detected tables as Markdown."""
    table_entries: list[tuple[float, float, str]] = []
    table_bboxes: list[tuple[float, float, float, float]] = []
    try:
        found = page.find_tables()
        tables = getattr(found, "tables", ()) or ()
    except Exception:
        tables = ()

    for table in tables:
        try:
            if getattr(table, "row_count", 0) < 2 and getattr(table, "col_count", 0) < 2:
                continue
            md = table.to_markdown().strip()
            bbox = tuple(float(v) for v in table.bbox)
        except Exception:
            continue
        if md and len(bbox) == 4:
            table_bboxes.append(bbox)  # type: ignore[arg-type]
            table_entries.append((bbox[1], bbox[0], md))

    if not table_entries:
        return page.get_text("text")

    items: list[tuple[float, float, str]] = list(table_entries)
    for block in page.get_text("blocks"):
        if len(block) < 7 or block[6] != 0:
            continue
        block_text = str(block[4]).strip()
        if not block_text:
            continue
        block_bbox = (float(block[0]), float(block[1]), float(block[2]), float(block[3]))
        if not _bbox_inside_any(block_bbox, table_bboxes):
            items.append((block_bbox[1], block_bbox[0], block_text))

    items.sort(key=lambda item: (round(item[0], 1), round(item[1], 1)))
    return "\n\n".join(item[2] for item in items)


def chunk_text(
    text: str,
    max_chars: int = DEFAULT_CHUNK_SIZE,
    overlap: int = DEFAULT_CHUNK_OVERLAP,
) -> list[str]:
    if max_chars <= 0 or overlap < 0 or overlap >= max_chars:
        raise ValueError("Chunk size must be positive and overlap smaller than chunk size.")

    text = text.strip()
    chunks = []
    start = 0
    while start < len(text):
        end = min(start + max_chars, len(text))
        if end < len(text):
            window_start = start + max_chars // 2
            boundary = text.rfind("\n\n", window_start, end)
            if boundary <= start:
                sentence_end = max(
                    text.rfind(". ", window_start, end),
                    text.rfind("? ", window_start, end),
                    text.rfind("! ", window_start, end),
                    text.rfind(".\n", window_start, end),
                    text.rfind("?\n", window_start, end),
                    text.rfind("!\n", window_start, end),
                )
                if sentence_end > start:
                    boundary = sentence_end + 1
                else:
                    boundary = max(
                        text.rfind("\n", window_start, end),
                        text.rfind(" ", window_start, end),
                    )
            if boundary > start:
                end = boundary
        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end >= len(text):
            break
        start = max(start + 1, end - overlap)
    return chunks


def _table_columns(connection: sqlite3.Connection, table_name: str) -> set[str]:
    return {
        row[1]
        for row in connection.execute(f"PRAGMA table_info({table_name})").fetchall()
    }


def _create_fts_triggers(connection: sqlite3.Connection) -> None:
    connection.executescript(
        """
        CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN
            INSERT INTO chunks_fts(rowid, content, manual_name, category)
            VALUES (new.id, new.content, new.manual_name, new.category);
        END;
        CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN
            INSERT INTO chunks_fts(chunks_fts, rowid, content, manual_name, category)
            VALUES ('delete', old.id, old.content, old.manual_name, old.category);
        END;
        CREATE TRIGGER IF NOT EXISTS chunks_au AFTER UPDATE OF content, manual_name, category ON chunks BEGIN
            INSERT INTO chunks_fts(chunks_fts, rowid, content, manual_name, category)
            VALUES ('delete', old.id, old.content, old.manual_name, old.category);
            INSERT INTO chunks_fts(rowid, content, manual_name, category)
            VALUES (new.id, new.content, new.manual_name, new.category);
        END;
        """
    )


def open_database(database_path: Path) -> sqlite3.Connection:
    database_path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(str(database_path))
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA journal_mode = WAL")
    connection.execute("PRAGMA busy_timeout = 5000")

    with connection:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS metadata (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS documents (
                doc_path TEXT PRIMARY KEY,
                manual_name TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                modified_ns INTEGER NOT NULL,
                relative_path TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT '',
                page_count INTEGER NOT NULL DEFAULT 0,
                empty_pages INTEGER NOT NULL DEFAULT 0,
                garbled_pages INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS chunks (
                id INTEGER PRIMARY KEY,
                doc_path TEXT NOT NULL REFERENCES documents(doc_path) ON DELETE CASCADE,
                manual_name TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT '',
                page INTEGER NOT NULL,
                content TEXT NOT NULL,
                embedding BLOB
            );
            CREATE INDEX IF NOT EXISTS chunks_doc_path_idx ON chunks(doc_path);
            """
        )

        doc_columns = _table_columns(connection, "documents")
        for column_name, column_def in (
            ("relative_path", "TEXT NOT NULL DEFAULT ''"),
            ("category", "TEXT NOT NULL DEFAULT ''"),
            ("page_count", "INTEGER NOT NULL DEFAULT 0"),
            ("empty_pages", "INTEGER NOT NULL DEFAULT 0"),
            ("garbled_pages", "INTEGER NOT NULL DEFAULT 0"),
        ):
            if column_name not in doc_columns:
                connection.execute(
                    f"ALTER TABLE documents ADD COLUMN {column_name} {column_def}"
                )

        chunk_columns = _table_columns(connection, "chunks")
        if "category" not in chunk_columns:
            connection.execute(
                "ALTER TABLE chunks ADD COLUMN category TEXT NOT NULL DEFAULT ''"
            )

        fts_row = connection.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'chunks_fts'"
        ).fetchone()
        fts_sql = fts_row[0] if fts_row and fts_row[0] else ""
        needs_fts_migration = (
            not fts_row
            or "content='chunks'" not in fts_sql.replace('"', "'").replace(" ", "")
        )
        if needs_fts_migration:
            connection.executescript(
                """
                DROP TRIGGER IF EXISTS chunks_ai;
                DROP TRIGGER IF EXISTS chunks_ad;
                DROP TRIGGER IF EXISTS chunks_au;
                DROP TABLE IF EXISTS chunks_fts;
                CREATE VIRTUAL TABLE chunks_fts USING fts5(
                    content,
                    manual_name,
                    category,
                    content='chunks',
                    content_rowid='id',
                    tokenize='unicode61 remove_diacritics 2'
                );
                """
            )
            _create_fts_triggers(connection)
            has_chunks = connection.execute("SELECT 1 FROM chunks LIMIT 1").fetchone()
            if has_chunks is not None:
                connection.execute(
                    "INSERT INTO chunks_fts(chunks_fts) VALUES('rebuild')"
                )
        else:
            _create_fts_triggers(connection)

        connection.execute(
            "INSERT INTO metadata(key, value) VALUES('schema_version', ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (SCHEMA_VERSION,),
        )

    return connection


def get_index_metadata(connection: sqlite3.Connection) -> dict[str, str]:
    rows = connection.execute("SELECT key, value FROM metadata").fetchall()
    return {row[0]: row[1] for row in rows}


def set_index_metadata(connection: sqlite3.Connection, key: str, value: str) -> None:
    with connection:
        connection.execute(
            "INSERT INTO metadata(key, value) VALUES(?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )


def _remove_document(connection: sqlite3.Connection, doc_path: str) -> None:
    connection.execute("DELETE FROM chunks WHERE doc_path = ?", (doc_path,))
    connection.execute("DELETE FROM documents WHERE doc_path = ?", (doc_path,))


def _relative_location(directory: Path, path: Path) -> tuple[str, str]:
    relative = path.relative_to(directory)
    relative_path = relative.as_posix()
    parent = relative.parent.as_posix()
    category = "" if parent == "." else parent
    return relative_path, category


def _format_embedding_text(
    manual_name: str, category: str, page_number: int, content: str
) -> str:
    header = (
        f"{manual_name} | {category} | p. {page_number}"
        if category
        else f"{manual_name} | p. {page_number}"
    )
    return f"{header}\n{content}"


def index_directory(
    connection: sqlite3.Connection,
    directory: Path,
    embed_texts: Optional[Callable[[list[str]], list[list[float]]]] = None,
    force: bool = False,
    *,
    embedding_model: Optional[str] = None,
    progress_callback: Optional[Callable[[int, int, str], None]] = None,
) -> IndexReport:
    directory = directory.expanduser().resolve()
    if not directory.is_dir():
        raise NotADirectoryError(str(directory))

    pdf_paths = sorted(
        path.resolve()
        for path in directory.rglob("*")
        if path.is_file() and path.suffix.casefold() == ".pdf"
    )
    current_paths = {str(path) for path in pdf_paths}
    existing_paths = {
        row[0] for row in connection.execute("SELECT doc_path FROM documents")
    }
    stale_paths = existing_paths - current_paths
    removed = len(stale_paths)
    indexed = skipped = empty_pages = garbled_pages = 0

    if stale_paths:
        with connection:
            for stale_path in stale_paths:
                _remove_document(connection, stale_path)

    total_pdfs = len(pdf_paths)
    for index, path in enumerate(pdf_paths, start=1):
        if progress_callback is not None:
            progress_callback(index, total_pdfs, path.name)

        stat = path.stat()
        doc_path = str(path)
        relative_path, category = _relative_location(directory, path)
        existing = connection.execute(
            "SELECT file_size, modified_ns, relative_path, category "
            "FROM documents WHERE doc_path = ?",
            (doc_path,),
        ).fetchone()

        if not force and existing and (existing[0], existing[1]) == (
            stat.st_size,
            stat.st_mtime_ns,
        ):
            if existing[2] != relative_path or existing[3] != category:
                with connection:
                    connection.execute(
                        "UPDATE documents SET relative_path = ?, category = ? "
                        "WHERE doc_path = ?",
                        (relative_path, category, doc_path),
                    )
                    connection.execute(
                        "UPDATE chunks SET category = ? WHERE doc_path = ?",
                        (category, doc_path),
                    )
            skipped += 1
            continue

        doc_empty_pages = 0
        doc_garbled_pages = 0
        page_chunks: list[tuple[int, str]] = []
        with pymupdf.open(str(path)) as pdf:
            doc_page_count = len(pdf)
            for page_number, page in enumerate(pdf, start=1):
                raw_text = extract_page_text(page)
                if not raw_text.strip():
                    doc_empty_pages += 1
                    continue
                cleaned_text, is_garbled = sanitize_page_text(raw_text)
                if not cleaned_text:
                    if is_garbled:
                        doc_garbled_pages += 1
                    else:
                        doc_empty_pages += 1
                    continue
                page_chunks.extend(
                    (page_number, chunk) for chunk in chunk_text(cleaned_text)
                )

        empty_pages += doc_empty_pages
        garbled_pages += doc_garbled_pages

        chunk_rows: list[tuple[int, str, Optional[bytes]]] = []
        for offset in range(0, len(page_chunks), 32):
            batch = page_chunks[offset : offset + 32]
            embeddings = (
                embed_texts(
                    [
                        _format_embedding_text(path.name, category, page_num, text)
                        for page_num, text in batch
                    ]
                )
                if embed_texts
                else None
            )
            if embeddings is not None and len(embeddings) != len(batch):
                raise ValueError(
                    "The embedding service returned an unexpected number of vectors."
                )
            for batch_index, (page_number, content) in enumerate(batch):
                embedding_blob = None
                if embeddings is not None:
                    vector = np.asarray(embeddings[batch_index], dtype=np.float32)
                    if vector.ndim != 1 or vector.size == 0 or not np.all(np.isfinite(vector)):
                        raise ValueError("The embedding service returned an invalid vector.")
                    embedding_blob = vector.tobytes()
                chunk_rows.append((page_number, content, embedding_blob))

        with connection:
            if existing:
                _remove_document(connection, doc_path)
            connection.execute(
                "INSERT INTO documents("
                "doc_path, manual_name, file_size, modified_ns, "
                "relative_path, category, page_count, empty_pages, garbled_pages"
                ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    doc_path,
                    path.name,
                    stat.st_size,
                    stat.st_mtime_ns,
                    relative_path,
                    category,
                    doc_page_count,
                    doc_empty_pages,
                    doc_garbled_pages,
                ),
            )
            connection.executemany(
                "INSERT INTO chunks(doc_path, manual_name, category, page, content, embedding) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                [
                    (doc_path, path.name, category, page_number, content, embedding_blob)
                    for page_number, content, embedding_blob in chunk_rows
                ],
            )
        indexed += 1

    if embedding_model is not None and (indexed > 0 or force):
        set_index_metadata(connection, "embedding_model", embedding_model)
    elif force and embed_texts is None:
        set_index_metadata(connection, "embedding_model", "")

    return IndexReport(
        indexed=indexed,
        skipped=skipped,
        empty_pages=empty_pages,
        removed=removed,
        garbled_pages=garbled_pages,
    )


def has_embeddings(connection: sqlite3.Connection) -> bool:
    return (
        connection.execute(
            "SELECT 1 FROM chunks WHERE embedding IS NOT NULL LIMIT 1"
        ).fetchone()
        is not None
    )


def list_index_filters(
    connection: sqlite3.Connection,
) -> tuple[list[str], list[tuple[str, str, str]]]:
    """Return sorted distinct categories and ``(doc_path, display_label, category)`` tuples."""
    categories = [
        row[0]
        for row in connection.execute(
            "SELECT DISTINCT category FROM documents "
            "WHERE category != '' ORDER BY category COLLATE NOCASE"
        ).fetchall()
    ]
    manuals = [
        (row[0], row[1] or row[2], row[3])
        for row in connection.execute(
            "SELECT doc_path, relative_path, manual_name, category "
            "FROM documents ORDER BY COALESCE(NULLIF(relative_path, ''), manual_name) COLLATE NOCASE"
        ).fetchall()
    ]
    return categories, manuals


def get_index_health(connection: sqlite3.Connection) -> IndexHealth:
    """Compute persisted index health statistics and flag zero-chunk PDFs."""
    doc_stats = connection.execute(
        """
        SELECT
            COUNT(*),
            COALESCE(SUM(page_count), 0),
            COALESCE(SUM(empty_pages), 0),
            COALESCE(SUM(garbled_pages), 0)
        FROM documents
        """
    ).fetchone()
    chunk_stats = connection.execute(
        """
        SELECT
            COUNT(*),
            COALESCE(SUM(CASE WHEN embedding IS NOT NULL THEN 1 ELSE 0 END), 0)
        FROM chunks
        """
    ).fetchone()
    zero_rows = connection.execute(
        """
        SELECT d.manual_name, d.doc_path, d.relative_path, d.category,
               d.page_count, d.empty_pages, d.garbled_pages
        FROM documents d
        WHERE NOT EXISTS (SELECT 1 FROM chunks c WHERE c.doc_path = d.doc_path)
        ORDER BY COALESCE(NULLIF(d.relative_path, ''), d.manual_name) COLLATE NOCASE
        """
    ).fetchall()
    duplicate_count = connection.execute(
        """
        SELECT COUNT(*) FROM (
            SELECT manual_name FROM documents
            GROUP BY manual_name HAVING COUNT(*) > 1
        )
        """
    ).fetchone()[0]

    total_documents = int(doc_stats[0])
    zero_chunk_docs = [
        UnsearchableDocument(
            manual_name=row[0],
            doc_path=row[1],
            relative_path=row[2],
            category=row[3],
            page_count=int(row[4]),
            empty_pages=int(row[5]),
            garbled_pages=int(row[6]),
        )
        for row in zero_rows
    ]
    return IndexHealth(
        total_documents=total_documents,
        searchable_documents=total_documents - len(zero_chunk_docs),
        zero_chunk_documents=zero_chunk_docs,
        total_chunks=int(chunk_stats[0]),
        embedded_chunks=int(chunk_stats[1]),
        total_pages=int(doc_stats[1]),
        empty_pages=int(doc_stats[2]),
        garbled_pages=int(doc_stats[3]),
        duplicate_manual_names=int(duplicate_count),
    )


def _fts_quote(term: str) -> str:
    return '"' + term.replace('"', '""') + '"'


def _is_part_code(term: str) -> bool:
    return len(term) >= 3 and any(ch.isdigit() for ch in term) and any(ch.isalpha() for ch in term)


def _build_fts_queries(query: str) -> list[tuple[str, float]]:
    raw_terms = list(dict.fromkeys(re.findall(r"[\w]+", query, flags=re.UNICODE)))
    if not raw_terms:
        return []

    filtered = [term for term in raw_terms if term.casefold() not in _STOPWORDS]
    terms = filtered if filtered else raw_terms

    compound_codes = list(
        dict.fromkeys(
            re.findall(r"[\w]+(?:[-/][\w]+)+", query, flags=re.UNICODE)
        )
    )
    phrase_clauses = [
        _fts_quote(" ".join(re.findall(r"[\w]+", code, flags=re.UNICODE)))
        for code in compound_codes
    ]
    quoted_terms = [_fts_quote(term) for term in terms]

    queries: list[tuple[str, float]] = []
    seen_queries: set[str] = set()
    if len(quoted_terms) > 1 or phrase_clauses:
        and_parts = list(dict.fromkeys(phrase_clauses + quoted_terms))
        and_query = " AND ".join(and_parts)
        queries.append((and_query, 1.6))
        seen_queries.add(and_query)

    prefix_terms = [
        f"{_fts_quote(term)}*" if _is_part_code(term) else _fts_quote(term)
        for term in terms
    ]
    if any(_is_part_code(term) for term in terms):
        prefix_query = " OR ".join(list(dict.fromkeys(phrase_clauses + prefix_terms)))
        if prefix_query not in seen_queries:
            queries.append((prefix_query, 1.25))
            seen_queries.add(prefix_query)

    or_parts = list(dict.fromkeys(phrase_clauses + quoted_terms))
    or_query = " OR ".join(or_parts)
    if or_query not in seen_queries:
        queries.append((or_query, 1.0))
    return queries


VectorMetadata = tuple[int, str, str, int, str, str]
VectorGroups = dict[int, tuple[list[VectorMetadata], np.ndarray]]


def _keyword_candidates(
    connection: sqlite3.Connection,
    query: str,
    limit: int,
    *,
    categories: Optional[Sequence[str]] = None,
    doc_paths: Optional[Sequence[str]] = None,
) -> list[tuple[VectorMetadata, float]]:
    fts_queries = _build_fts_queries(query)
    if not fts_queries:
        return []

    filter_clauses: list[str] = []
    filter_params: list[object] = []
    if categories:
        placeholders = ",".join("?" for _ in categories)
        filter_clauses.append(f"c.category IN ({placeholders})")
        filter_params.extend(categories)
    if doc_paths:
        placeholders = ",".join("?" for _ in doc_paths)
        filter_clauses.append(f"c.doc_path IN ({placeholders})")
        filter_params.extend(doc_paths)
    filter_sql = (" AND " + " AND ".join(filter_clauses)) if filter_clauses else ""

    seen_ids: set[int] = set()
    collected: list[tuple[VectorMetadata, float]] = []
    for fts_query, tier_weight in fts_queries:
        if len(collected) >= limit:
            break
        rows = connection.execute(
            f"""
            SELECT c.id, c.doc_path, c.manual_name, c.page,
                   COALESCE(d.relative_path, ''), COALESCE(c.category, '')
            FROM chunks_fts f
            JOIN chunks c ON c.id = f.rowid
            LEFT JOIN documents d ON d.doc_path = c.doc_path
            WHERE chunks_fts MATCH ?{filter_sql}
            ORDER BY bm25(chunks_fts, 1.0, 2.5, 1.5)
            LIMIT ?
            """,
            (fts_query, *filter_params, limit),
        ).fetchall()
        for row in rows:
            if row[0] not in seen_ids:
                seen_ids.add(row[0])
                collected.append((row, tier_weight))
                if len(collected) >= limit:
                    break
    return collected


def _load_vector_groups(connection: sqlite3.Connection) -> VectorGroups:
    grouped: dict[int, list[tuple[VectorMetadata, np.ndarray]]] = {}
    rows = connection.execute(
        """
        SELECT c.id, c.doc_path, c.manual_name, c.page,
               COALESCE(d.relative_path, ''), COALESCE(c.category, ''), c.embedding
        FROM chunks c
        LEFT JOIN documents d ON d.doc_path = c.doc_path
        WHERE c.embedding IS NOT NULL
        """
    )
    for row in rows:
        vector = np.frombuffer(row[6], dtype=np.float32)
        if vector.size and np.all(np.isfinite(vector)):
            metadata: VectorMetadata = (
                row[0],
                row[1],
                row[2],
                row[3],
                row[4],
                row[5],
            )
            grouped.setdefault(vector.size, []).append((metadata, vector))

    vector_groups: VectorGroups = {}
    for dimension, entries in grouped.items():
        metadata_list = [entry[0] for entry in entries]
        matrix = np.vstack([entry[1] for entry in entries])
        row_norms = np.linalg.norm(matrix, axis=1, keepdims=True)
        np.divide(matrix, row_norms, out=matrix, where=row_norms != 0)
        matrix.setflags(write=False)
        vector_groups[dimension] = (metadata_list, matrix)
    return vector_groups


class EmbeddingSearchCache:
    def __init__(self, database_path: Optional[str] = None) -> None:
        self._database_path = (
            Path(database_path).resolve() if database_path is not None else None
        )
        self._vector_groups: Optional[VectorGroups] = None
        self._data_version: Optional[int] = None
        self._lock = threading.Lock()

    def get(self, connection: sqlite3.Connection) -> VectorGroups:
        if self._database_path is not None:
            database_row = connection.execute("PRAGMA database_list").fetchone()
            if (
                database_row is None
                or not database_row[2]
                or Path(database_row[2]).resolve() != self._database_path
            ):
                raise ValueError("The embedding cache is associated with another database.")
        version_row = connection.execute("PRAGMA data_version").fetchone()
        data_version = int(version_row[0]) if version_row else None
        with self._lock:
            if (
                self._vector_groups is None
                or (data_version is not None and self._data_version != data_version)
            ):
                self._vector_groups = _load_vector_groups(connection)
                self._data_version = data_version
            return self._vector_groups

    def invalidate(self) -> None:
        with self._lock:
            self._vector_groups = None
            self._data_version = None


def _merge_adjacent_text(left: str, right: str) -> str:
    max_overlap = min(len(left), len(right), 250)
    for overlap_len in range(max_overlap, 20, -1):
        if left.endswith(right[:overlap_len]):
            return left + right[overlap_len:]
    return f"{left}\n{right}"


def _load_chunk_contents(
    connection: sqlite3.Connection,
    selected_rows: Sequence[VectorMetadata],
    *,
    expand_neighbors: bool = True,
    max_expanded_chars: int = 2400,
) -> dict[int, str]:
    target_ids: list[int] = []
    seen: set[int] = set()
    for row in selected_rows:
        chunk_id = row[0]
        candidate_ids = (
            (chunk_id - 1, chunk_id, chunk_id + 1)
            if expand_neighbors
            else (chunk_id,)
        )
        for cid in candidate_ids:
            if cid > 0 and cid not in seen:
                seen.add(cid)
                target_ids.append(cid)

    rows_by_id: dict[int, tuple[str, int, str]] = {}
    batch_size = 500
    for offset in range(0, len(target_ids), batch_size):
        batch = target_ids[offset : offset + batch_size]
        placeholders = ",".join("?" for _ in batch)
        rows = connection.execute(
            f"SELECT id, doc_path, page, content FROM chunks WHERE id IN ({placeholders})",
            batch,
        )
        for cid, doc_path, page, content in rows:
            rows_by_id[cid] = (doc_path, page, content)

    content_by_id: dict[int, str] = {}
    for row in selected_rows:
        cid = row[0]
        entry = rows_by_id.get(cid)
        if entry is None:
            continue
        doc_path, page, merged = entry
        if expand_neighbors:
            next_entry = rows_by_id.get(cid + 1)
            if next_entry and next_entry[0] == doc_path and next_entry[1] == page:
                candidate = _merge_adjacent_text(merged, next_entry[2])
                if len(candidate) <= max_expanded_chars:
                    merged = candidate
            prev_entry = rows_by_id.get(cid - 1)
            if prev_entry and prev_entry[0] == doc_path and prev_entry[1] == page:
                candidate = _merge_adjacent_text(prev_entry[2], merged)
                if len(candidate) <= max_expanded_chars:
                    merged = candidate
        content_by_id[cid] = merged
    return content_by_id


def _select_diverse_results(
    ranked_items: Sequence[tuple[float, VectorMetadata]],
    limit: int,
    max_per_page: int,
) -> list[tuple[float, VectorMetadata]]:
    if max_per_page <= 0:
        return list(ranked_items[:limit])
    selected: list[tuple[float, VectorMetadata]] = []
    overflow: list[tuple[float, VectorMetadata]] = []
    page_counts: dict[tuple[str, int], int] = {}
    for score, row in ranked_items:
        key = (row[1], row[3])
        if page_counts.get(key, 0) < max_per_page:
            page_counts[key] = page_counts.get(key, 0) + 1
            selected.append((score, row))
            if len(selected) >= limit:
                return selected
        else:
            overflow.append((score, row))
    for item in overflow:
        selected.append(item)
        if len(selected) >= limit:
            break
    return selected


def search_chunks(
    connection: sqlite3.Connection,
    query: str,
    query_embedding: Optional[Sequence[float]] = None,
    limit: int = 6,
    embedding_cache: Optional[EmbeddingSearchCache] = None,
    *,
    min_similarity: float = 0.20,
    categories: Optional[Sequence[str]] = None,
    doc_paths: Optional[Sequence[str]] = None,
    max_per_page: int = 1,
    expand_neighbors: bool = True,
) -> list[SearchResult]:
    if limit <= 0:
        return []
    allowed_categories = set(categories) if categories else None
    allowed_doc_paths = set(doc_paths) if doc_paths else None
    candidate_limit = max(limit * 8, 40)
    ranked: dict[int, tuple[float, VectorMetadata]] = {}

    for rank, (row, tier_weight) in enumerate(
        _keyword_candidates(
            connection,
            query,
            candidate_limit,
            categories=categories,
            doc_paths=doc_paths,
        ),
        start=1,
    ):
        ranked[row[0]] = (tier_weight / (60 + rank), row)

    if query_embedding is not None:
        query_vector = np.asarray(query_embedding, dtype=np.float32)
        if (
            query_vector.ndim != 1
            or query_vector.size == 0
            or not np.all(np.isfinite(query_vector))
        ):
            raise ValueError("The query embedding is invalid.")
        vector_groups = (
            embedding_cache.get(connection)
            if embedding_cache
            else _load_vector_groups(connection)
        )
        vector_group = vector_groups.get(query_vector.size)
        if vector_group and vector_group[0] and len(vector_group[0][0]) < 6:
            if embedding_cache is not None:
                embedding_cache.invalidate()
                vector_groups = embedding_cache.get(connection)
            else:
                vector_groups = _load_vector_groups(connection)
            vector_group = vector_groups.get(query_vector.size)
        if vector_group:
            metadata, matrix = vector_group
            query_norm = np.linalg.norm(query_vector)
            if query_norm:
                scores = matrix @ (query_vector / query_norm)
            else:
                scores = np.zeros(matrix.shape[0], dtype=np.float32)
            if allowed_categories is not None or allowed_doc_paths is not None:
                mask = np.array(
                    [
                        (
                            allowed_categories is None
                            or (row[5] if len(row) > 5 else "") in allowed_categories
                        )
                        and (allowed_doc_paths is None or row[1] in allowed_doc_paths)
                        for row in metadata
                    ],
                    dtype=bool,
                )
                scores = np.where(mask, scores, -np.inf)
            top_count = min(candidate_limit, scores.size)
            candidate_indices = np.argpartition(scores, -top_count)[-top_count:]
            top_indices = candidate_indices[
                np.argsort(scores[candidate_indices])[::-1]
            ]
            semantic_rank = 0
            for index in top_indices:
                similarity = float(scores[int(index)])
                if not np.isfinite(similarity) or similarity < min_similarity:
                    break
                semantic_rank += 1
                row = metadata[int(index)]
                previous_score = ranked.get(row[0], (0.0, row))[0]
                ranked[row[0]] = (previous_score + 1.0 / (60 + semantic_rank), row)

    sorted_ranked = sorted(ranked.values(), key=lambda item: item[0], reverse=True)
    results = _select_diverse_results(sorted_ranked, limit, max_per_page)
    if not results:
        return []

    content_by_id = _load_chunk_contents(
        connection,
        [row for _, row in results],
        expand_neighbors=expand_neighbors,
    )
    return [
        SearchResult(
            manual_name=row[2],
            doc_path=row[1],
            page=row[3],
            content=content_by_id[row[0]],
            score=score,
            relative_path=row[4] if len(row) > 4 else "",
            category=row[5] if len(row) > 5 else "",
        )
        for score, row in results
        if row[0] in content_by_id
    ]
