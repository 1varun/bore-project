import unittest
from datetime import datetime, timezone
from xml.etree import ElementTree as ET

from src.egress import WITSML_NS, build_witsml_log_xml


class WitsmlEgressTests(unittest.TestCase):
    def test_builds_log_xml_with_time_and_curve_values(self):
        config = {
            "well_name": "Well A", "wellbore_name": "Wellbore A", "log_name": "Live Log",
        }
        parameters = [
            {"tag_name": "DRI_SPP_ActPressure", "unit": "bar", "description": "Standpipe pressure"},
            {"tag_name": "ACS_OpMode_ONActv", "unit": "", "description": "Auto mode active"},
        ]
        values = {"DRI_SPP_ActPressure": 42.5, "ACS_OpMode_ONActv": True}
        xml = build_witsml_log_xml(config, parameters, values, datetime(2026, 12, 19, 2, 0, tzinfo=timezone.utc))
        root = ET.fromstring(xml)
        ns = f"{{{WITSML_NS}}}"
        self.assertEqual(root.tag, f"{ns}logs")
        self.assertEqual(root.attrib["version"], "1.4.1.1")
        self.assertEqual(root.findtext(f"{ns}log/{ns}nameWell"), "Well A")
        self.assertEqual(root.findtext(f"{ns}log/{ns}nameWellbore"), "Wellbore A")
        data = root.find(f"{ns}log/{ns}logData/{ns}data").text.split(",")
        self.assertEqual(data[0], "2026-12-19T02:00:00Z")
        self.assertEqual(data[1:], ["42.5", "1"])
        mnemonic = root.findtext(f"{ns}log/{ns}logData/{ns}mnemonicList")
        self.assertIn("DRI_SPP_ActPressure", mnemonic)

    def test_text_with_comma_is_csv_quoted(self):
        xml = build_witsml_log_xml(
            {"well_name": "W", "wellbore_name": "WB", "log_name": "Log"},
            [{"tag_name": "STATUS_TEXT", "unit": "", "description": ""}],
            {"STATUS_TEXT": "ready, armed"},
            datetime(2026, 12, 19, tzinfo=timezone.utc),
        )
        root = ET.fromstring(xml)
        ns = f"{{{WITSML_NS}}}"
        data = root.find(f"{ns}log/{ns}logData/{ns}data").text
        self.assertTrue(data.endswith(',"ready, armed"'))


if __name__ == "__main__":
    unittest.main()
