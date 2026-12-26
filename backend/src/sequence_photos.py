"""Manifest helpers for optional equipment sequence detail photos."""

from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import quote

PHOTO_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
PHOTO_KINDS = ("details", "steps", "interlocks")


def _natural_key(value: str):
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r"(\d+)", value)]


def _images(folder: Path) -> list[Path]:
    if not folder.is_dir():
        return []
    return sorted(
        (path for path in folder.iterdir() if path.is_file() and path.suffix.lower() in PHOTO_EXTENSIONS),
        key=lambda path: _natural_key(path.name),
    )


def _photo_item(path: Path, equipment: str, sequence_key: str, kind: str) -> dict:
    match = re.search(r"-?\d+", path.stem)
    item = {
        "name": path.name,
        "url": f"/api/sequence-photos/file/{quote(equipment, safe='')}/{quote(sequence_key, safe='')}/{kind}/{quote(path.name, safe='')}",
    }
    if kind != "details":
        item["step"] = int(match.group(0)) if match else None
    return item


def scan_sequence_photos(root_path: str) -> list[dict]:
    """Scan <root>/<EQUIPMENT>/<SEQUENCE_KEY>/{steps,interlocks} + root-level detail images."""
    root = Path(root_path)
    if not root.is_dir():
        return []
    items = []
    for equipment_dir in sorted(root.iterdir(), key=lambda p: p.name.lower()):
        if not equipment_dir.is_dir():
            continue
        for sequence_dir in sorted(equipment_dir.iterdir(), key=lambda p: p.name.lower()):
            if not sequence_dir.is_dir():
                continue
            equipment = equipment_dir.name
            sequence_key = sequence_dir.name
            details = [
                _photo_item(path, equipment, sequence_key, "details")
                for path in _images(sequence_dir) + _images(sequence_dir / "details")
            ]
            steps = [
                _photo_item(path, equipment, sequence_key, "steps")
                for path in _images(sequence_dir / "steps")
            ]
            interlocks = [
                _photo_item(path, equipment, sequence_key, "interlocks")
                for path in _images(sequence_dir / "interlocks")
            ]
            if details or steps or interlocks:
                items.append({
                    "equipment": equipment,
                    "sequence_key": sequence_key,
                    "details": details,
                    "steps": steps,
                    "interlocks": interlocks,
                })
    return items
