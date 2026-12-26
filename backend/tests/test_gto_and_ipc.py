import io
import json
import unittest

from pypdf import PdfWriter

from src.gto_parser import (
    extract_gto_fields_from_text,
    parse_gto_pdf,
    sanitize_pdf_filename,
    save_gto_pdf,
    validate_pdf_bytes,
)
from src.ipc import split_live_payload_for_notify
from src.live import LiveClient, LiveHub


class GtoParserTests(unittest.TestCase):
    def test_rejects_non_pdf_bytes_and_sanitizes_filename(self):
        with self.assertRaises(ValueError):
            validate_pdf_bytes(b"not a pdf")
        self.assertEqual(sanitize_pdf_filename("../../evil name?.pdf"), "evil_name_.pdf")
        self.assertEqual(sanitize_pdf_filename("well_gto"), "well_gto.pdf")

    def test_extracts_well_details_from_gto_text(self):
        sample = """
        GEOLOGICAL TECHNICAL ORDER (GTO)
        Well Name: Alpha-1H
        Well ID: W-2026-01
        Wellbore Name: Main-Bore-1
        Operator: DeepDrill Corp
        Field: North Basin
        Location: Offshore Block 4
        Spud Date: 2026-12-10
        Planned TD (MD): 4250 m
        Mud Weight: 1.35 sg
        Surface Casing: 13-3/8 in shoe at 850 m
        """
        fields = extract_gto_fields_from_text(sample)
        self.assertEqual(fields["well_name"], "Alpha-1H")
        self.assertEqual(fields["well_id"], "W-2026-01")
        self.assertEqual(fields["operator"], "DeepDrill Corp")
        self.assertEqual(fields["field"], "North Basin")
        self.assertEqual(fields["mud_weight"], "1.35 sg")
        self.assertTrue(fields["casing_summary"])

    def test_parse_valid_blank_pdf_marks_scanned_when_no_text(self):
        writer = PdfWriter()
        writer.add_blank_page(width=200, height=200)
        buf = io.BytesIO()
        writer.write(buf)
        parsed = parse_gto_pdf(buf.getvalue())
        self.assertEqual(parsed["page_count"], 1)
        self.assertTrue(parsed["is_scanned"])
        self.assertEqual(parsed["parsed_fields"], {})


class GtoStorageNamingTests(unittest.TestCase):
    def test_saves_by_well_name_with_collision_suffixes(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory

        with TemporaryDirectory() as directory:
            first = save_gto_pdf(directory, "Alpha-1H", b"%PDF-a")
            second = save_gto_pdf(directory, "Alpha-1H", b"%PDF-b")
            third = save_gto_pdf(directory, "Alpha-1H", b"%PDF-c")
            self.assertEqual(Path(first).name, "Alpha-1H.pdf")
            self.assertEqual(Path(second).name, "Alpha-1H_1.pdf")
            self.assertEqual(Path(third).name, "Alpha-1H_2.pdf")
            self.assertEqual(Path(second).read_bytes(), b"%PDF-b")

    def test_storage_name_is_path_safe(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory

        with TemporaryDirectory() as directory:
            stored = save_gto_pdf(directory, "../../Well:Name?", b"%PDF-a")
            self.assertEqual(Path(stored).parent, Path(directory))
            self.assertEqual(Path(stored).name, "Well_Name.pdf")


class LiveEquipmentFilterTests(unittest.IsolatedAsyncioTestCase):
    async def test_equipment_filter_isolates_client_broadcasts(self):
        class FakeWebSocket:
            async def send_json(self, payload):
                return None

            async def close(self, code=1000):
                return None

        hub = LiveHub(pool=None, queue_size=10)
        hub.set_tag_equipment_map({"VPH_Press": "VPH", "ETD_RPM": "ETD"})
        vph_client = LiveClient(
            FakeWebSocket(), public=False, queue_size=10, equipment_filter={"VPH"}
        )
        all_client = LiveClient(FakeWebSocket(), public=False, queue_size=10)
        hub.clients.update({vph_client, all_client})

        hub.broadcast(
            {
                "tier": 1,
                "data": {"VPH_Press": 120.0, "ETD_RPM": 80.0},
                "quality": {"VPH_Press": 0, "ETD_RPM": 0},
            }
        )

        vph_msg = vph_client.queue.get_nowait()
        all_msg = all_client.queue.get_nowait()
        self.assertEqual(vph_msg["data"], {"VPH_Press": 120.0})
        self.assertEqual(vph_msg["quality"], {"VPH_Press": 0})
        self.assertEqual(all_msg["data"], {"VPH_Press": 120.0, "ETD_RPM": 80.0})


class IpcNotifySplittingTests(unittest.TestCase):
    def test_large_payload_is_split_under_max_bytes(self):
        payload = {
            "timestamp": "2026-12-18T00:00:00Z",
            "tier": 2,
            "data": {f"TAG_{i:04d}": i * 1.5 for i in range(300)},
            "quality": {f"TAG_{i:04d}": 0 for i in range(300)},
            "observed_timestamps": {f"TAG_{i:04d}": "2026-12-18T00:00:00Z" for i in range(300)},
        }
        chunks = split_live_payload_for_notify(payload, max_bytes=2000)
        self.assertGreater(len(chunks), 1)
        merged_tags = {}
        for chunk_text in chunks:
            self.assertLessEqual(len(chunk_text.encode("utf-8")), 2000)
            parsed = json.loads(chunk_text)
            merged_tags.update(parsed["data"])
            for k in parsed["data"]:
                self.assertIn(k, parsed["quality"])
        self.assertEqual(len(merged_tags), 300)


if __name__ == "__main__":
    unittest.main()
