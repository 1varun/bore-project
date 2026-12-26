"""GTO (Geological Technical Order) PDF parsing and storage helpers."""
from __future__ import annotations

import hashlib
import io
import os
import re
from pathlib import Path
from typing import Any, Optional

from pypdf import PdfReader

MAX_GTO_PDF_BYTES = 50 * 1024 * 1024  # 50 MB

_FIELD_PATTERNS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("well_name", (r"Well\s*Name", r"Well\s*Title")),
    ("well_id", (r"Well\s*(?:ID|No\.?|Number)", r"API\s*(?:/|No\.?)?", r"UWI")),
    ("wellbore_name", (r"Wellbore(?:\s*Name)?", r"Hole\s*ID")),
    ("operator", (r"Operator", r"Client", r"Company")),
    ("field", (r"Field(?:\s*/\s*Block)?", r"Block", r"Prospect")),
    ("location", (r"Location", r"Rig(?:\s*Name)?", r"Area", r"Coordinates")),
    ("spud_date", (r"Spud\s*Date", r"Planned\s*Spud")),
    ("planned_td_md", (r"(?:Planned\s*)?(?:TD|Total\s*Depth)\s*(?:\(?MD\)?)?", r"Measured\s*Depth")),
    ("planned_td_tvd", (r"(?:Planned\s*)?(?:TD|Total\s*Depth)\s*\(?TVD\)?", r"TVD")),
    ("water_depth", (r"Water\s*Depth",)),
    ("kb_elevation", (r"(?:KB|RKB|RT|GL)\s*Elevation", r"Kelly\s*Bushing")),
    ("mud_type", (r"Mud\s*Type", r"Drilling\s*Fluid")),
    ("mud_weight", (r"Mud\s*Weight", r"Fluid\s*Density", r"MW")),
)

_CASING_LINE_RE = re.compile(
    r"(?i)\b(conductor|surface|intermediate|production|liner)\b.*?"
    r"(\d+(?:[./]\d+)?\s*(?:in|\"|mm)?)\s*(?:casing|hole|shoe)?",
)

_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


def sanitize_pdf_filename(filename: Optional[str]) -> str:
    base = os.path.basename((filename or "gto.pdf").strip()) or "gto.pdf"
    cleaned = _SAFE_FILENAME_RE.sub("_", base).strip("._")
    if not cleaned:
        cleaned = "gto.pdf"
    if not cleaned.lower().endswith(".pdf"):
        cleaned += ".pdf"
    return cleaned[:120]


_UNSAFE_STORAGE_CHARS_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f\x7f]+')


def sanitize_well_stem(well_name: Optional[str]) -> str:
    """Turn a well name into a readable, path-safe GTO filename stem."""
    value = (well_name or "").strip()
    if value.lower().endswith(".pdf"):
        value = value[:-4]
    value = _UNSAFE_STORAGE_CHARS_RE.sub("_", value)
    value = re.sub(r"_+", "_", value).strip(" ._")
    return value[:120] or "well"


def validate_pdf_bytes(pdf_bytes: bytes) -> None:
    if not pdf_bytes:
        raise ValueError("Uploaded PDF file is empty.")
    if len(pdf_bytes) > MAX_GTO_PDF_BYTES:
        raise ValueError("Uploaded PDF exceeds the 50 MB limit.")
    if not pdf_bytes.lstrip()[:5].startswith(b"%PDF-"):
        raise ValueError("Uploaded file is not a valid PDF document.")


def save_gto_pdf(gto_dir: str, well_name: str, pdf_bytes: bytes) -> str:
    """Store a GTO PDF as <well name>.pdf, then _1, _2, ... on name collisions."""
    target_dir = Path(gto_dir)
    target_dir.mkdir(parents=True, exist_ok=True)
    stem = sanitize_well_stem(well_name)
    index = 0
    while True:
        name = f"{stem}.pdf" if index == 0 else f"{stem}_{index}.pdf"
        target_path = target_dir / name
        try:
            # Exclusive creation keeps concurrent same-name uploads collision-safe.
            with target_path.open("xb") as handle:
                handle.write(pdf_bytes)
            return str(target_path)
        except FileExistsError:
            index += 1


def extract_gto_fields_from_text(text: str) -> dict[str, Any]:
    """Extract structured well and drilling parameters from GTO PDF text."""
    fields: dict[str, Any] = {}
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    for key, labels in _FIELD_PATTERNS:
        for label in labels:
            pattern = re.compile(rf"^(?:{label})\s*[:=\-]\s*(.+)$", re.IGNORECASE)
            matched = None
            for line in lines:
                m = pattern.match(line)
                if m:
                    val = m.group(1).strip(" \t|;")
                    if val:
                        matched = val[:200]
                        break
            if matched is not None:
                fields[key] = matched
                break

    casing_mentions = []
    for line in lines:
        if _CASING_LINE_RE.search(line) and len(casing_mentions) < 25:
            casing_mentions.append(line[:200])
    if casing_mentions:
        fields["casing_summary"] = casing_mentions

    return fields


def parse_gto_pdf(pdf_bytes: bytes) -> dict[str, Any]:
    """Extract text, checksum, page count, and structured well fields from PDF."""
    validate_pdf_bytes(pdf_bytes)
    sha256 = hashlib.sha256(pdf_bytes).hexdigest()

    reader = PdfReader(io.BytesIO(pdf_bytes))
    pages_text: list[str] = []
    for page in reader.pages:
        try:
            text = page.extract_text() or ""
        except Exception:
            text = ""
        text = text.replace("\x00", "").strip()
        if text:
            pages_text.append(text)

    extracted_text = "\n\n".join(pages_text)
    parsed_fields = extract_gto_fields_from_text(extracted_text) if extracted_text else {}
    return {
        "sha256": sha256,
        "file_size": len(pdf_bytes),
        "page_count": len(reader.pages),
        "is_scanned": len(extracted_text) == 0,
        "extracted_text": extracted_text[:500000],
        "parsed_fields": parsed_fields,
    }
