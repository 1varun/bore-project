import hashlib
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Iterable, Optional, Sequence
from urllib.parse import quote, urlsplit

from manual_assistant import SearchResult


_TOKEN_PATTERN = re.compile(r"[a-f0-9]{64}\Z")
_CITATION_PATTERN = re.compile(
    r"\[(?P<manual>[^\[\]\n]+),\s*(?:p\.?|page)\s*(?P<page>\d+)\]",
    flags=re.IGNORECASE,
)


class _PdfRequestHandler(BaseHTTPRequestHandler):
    server: "_LocalPdfHTTPServer"

    def do_GET(self) -> None:
        self._serve_pdf(send_body=True)

    def do_HEAD(self) -> None:
        self._serve_pdf(send_body=False)

    def _serve_pdf(self, send_body: bool) -> None:
        parts = urlsplit(self.path).path.strip("/").split("/")
        if (
            len(parts) != 2
            or parts[0] != "pdf"
            or not _TOKEN_PATTERN.fullmatch(parts[1])
        ):
            self.send_error(404)
            return

        document_path = self.server.owner.document_for(parts[1])
        if document_path is None:
            self.send_error(404)
            return

        try:
            resolved_path = document_path.resolve(strict=True)
            if (
                resolved_path != document_path
                or not resolved_path.is_file()
                or resolved_path.suffix.casefold() != ".pdf"
            ):
                self.send_error(404)
                return
            file_size = resolved_path.stat().st_size
        except OSError:
            self.send_error(404)
            return

        requested_range = self.headers.get("Range")
        byte_range = self._parse_range(requested_range, file_size)
        if requested_range and byte_range is None:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{file_size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        if byte_range is None:
            start, end = 0, file_size - 1
            self.send_response(200)
        else:
            start, end = byte_range
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")

        content_length = max(0, end - start + 1)
        self.send_header("Content-Type", "application/pdf")
        self.send_header(
            "Content-Disposition",
            f"inline; filename*=UTF-8''{quote(resolved_path.name, safe='')}",
        )
        self.send_header("Content-Length", str(content_length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()

        if send_body and content_length:
            try:
                with resolved_path.open("rb") as pdf_file:
                    pdf_file.seek(start)
                    remaining = content_length
                    while remaining:
                        chunk = pdf_file.read(min(64 * 1024, remaining))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                return

    @staticmethod
    def _parse_range(
        header: Optional[str], file_size: int
    ) -> Optional[tuple[int, int]]:
        if not header:
            return None
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", header.strip())
        if not match or file_size <= 0 or not (match.group(1) or match.group(2)):
            return None

        first, last = match.groups()
        if first:
            start = int(first)
            end = int(last) if last else file_size - 1
        else:
            suffix_length = int(last)
            if suffix_length <= 0:
                return None
            start = max(file_size - suffix_length, 0)
            end = file_size - 1

        if start >= file_size or end < start:
            return None
        return start, min(end, file_size - 1)

    def log_message(self, format: str, *args: object) -> None:
        return


class _LocalPdfHTTPServer(ThreadingHTTPServer):
    def __init__(self, owner: "LocalPdfServer"):
        self.owner = owner
        super().__init__(("127.0.0.1", 0), _PdfRequestHandler)
        self.daemon_threads = True


class LocalPdfServer:
    def __init__(self) -> None:
        self._paths: dict[str, Path] = {}
        self._lock = threading.Lock()
        self._server = _LocalPdfHTTPServer(self)
        self._thread: Optional[threading.Thread] = None

    @property
    def base_url(self) -> str:
        return f"http://127.0.0.1:{self._server.server_address[1]}"

    def start(self) -> None:
        if self._thread is not None:
            raise RuntimeError("The PDF server has already been started.")
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            self._server.shutdown()
            self._thread.join(timeout=5)
        self._server.server_close()

    def set_documents(self, document_paths: Iterable[str]) -> None:
        paths = {}
        for document_path in document_paths:
            try:
                path = Path(document_path).resolve(strict=True)
            except OSError:
                continue
            if path.is_file() and path.suffix.casefold() == ".pdf":
                paths[self._token(path)] = path
        with self._lock:
            self._paths = paths

    def document_for(self, token: str) -> Optional[Path]:
        with self._lock:
            return self._paths.get(token)

    def url_for(self, document_path: str, page: int) -> Optional[str]:
        if page < 1:
            return None
        try:
            path = Path(document_path).resolve(strict=True)
        except OSError:
            return None
        token = self._token(path)
        if self.document_for(token) != path:
            return None
        return f"{self.base_url}/pdf/{token}#page={page}"

    @staticmethod
    def _token(path: Path) -> str:
        return hashlib.sha256(str(path).encode("utf-8")).hexdigest()


def link_pdf_citations(
    answer: str, sources: Sequence[SearchResult], pdf_server: LocalPdfServer
) -> str:
    by_relative_path: dict[tuple[str, int], dict[str, SearchResult]] = {}
    by_manual_name: dict[tuple[str, int], dict[str, SearchResult]] = {}
    for source in sources:
        if source.relative_path:
            by_relative_path.setdefault(
                (source.relative_path, source.page), {}
            )[source.doc_path] = source
        by_manual_name.setdefault(
            (source.manual_name, source.page), {}
        )[source.doc_path] = source

    def replace_citation(match: re.Match[str]) -> str:
        manual_ref = match.group("manual").strip()
        page = int(match.group("page"))
        candidates = by_relative_path.get((manual_ref, page), {})
        if not candidates:
            candidates = by_manual_name.get((manual_ref, page), {})
        if len(candidates) != 1:
            return match.group(0)
        source = next(iter(candidates.values()))
        url = pdf_server.url_for(source.doc_path, source.page)
        if url is None:
            return match.group(0)
        label = match.group(0)[1:-1]
        return f"[{label}]({url})"

    return _CITATION_PATTERN.sub(replace_citation, answer)
