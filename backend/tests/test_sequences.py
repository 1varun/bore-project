import tempfile
import unittest
from pathlib import Path

from src.sequencing import build_sequence_groups, sequence_key_and_name, step_tag_role
from src.sequence_photos import scan_sequence_photos


class SequenceClassificationTests(unittest.TestCase):
    def test_role_classification_ignores_new_and_excluded_force_ref_tag(self):
        self.assertEqual(step_tag_role("ETD_SeqOnOff_Step_Actual"), "actual")
        self.assertEqual(step_tag_role("ETD_SeqOnOff_Step_LastBeforeErr"), "error")
        self.assertEqual(step_tag_role("ETD_SeqOnOff_Step_New"), "new")
        self.assertIsNone(step_tag_role("EZT_General_ForceRefStepInc"))

    def test_groups_actual_and_error_into_named_sequences(self):
        rows = [
            {"tag_name": "ETD_SeqOnOff_Step_Actual", "equipment": "ETD", "is_active": True},
            {"tag_name": "ETD_SeqOnOff_Step_LastBeforeErr", "equipment": "ETD", "is_active": True},
            {"tag_name": "ETD_SeqOnOff_Step_New", "equipment": "ETD", "is_active": True},
            {"tag_name": "MP1_SeqOnOff_Step_Actual", "equipment": "MP1", "is_active": True},
            {"tag_name": "MP1_SeqOnOff_Step_LastBeforeErr", "equipment": "MP1", "is_active": True},
            {"tag_name": "ADR_General_SEQ_StepAct", "equipment": "ADR", "is_active": True},
            {"tag_name": "ADR_General_SEQ_LastStepBeforeErr", "equipment": "ADR", "is_active": True},
            {"tag_name": "VPH_SeqAUTO_Step_Act", "equipment": "VPH", "is_active": True},
            {"tag_name": "VPH_SeqAUTO_Step_Err", "equipment": "VPH", "is_active": True},
        ]
        groups = build_sequence_groups(rows)
        self.assertEqual(len(groups), 4)
        self.assertEqual([g["equipment"] for g in groups], ["ADR", "ETD", "MP1", "VPH"])
        self.assertEqual(groups[0]["sequence_name"], "General Sequence")
        self.assertEqual(groups[3]["sequence_name"], "Auto Sequence")
        self.assertTrue(groups[1]["actual"]["tag_name"].endswith("_Step_Actual"))
        self.assertTrue(groups[1]["error"]["tag_name"].endswith("_LastBeforeErr"))
        self.assertEqual([t["role"] for t in groups[1]["tags"]], ["actual", "error"])
        self.assertEqual(sequence_key_and_name({"equipment": "DWW", "tag_name": "DWW_SeqBrakeOpCl_Step_Actual"}), ("SeqBrakeOpCl", "Brake Open/Close"))

    def test_photo_scan_finds_details_steps_and_interlocks(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "ETD" / "SeqOnOff"
            for name in ("steps/2.png", "steps/1.jpg", "interlocks/90.webp", "details/overview.jpg"):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"image")
            items = scan_sequence_photos(directory)
            self.assertEqual(len(items), 1)
            self.assertEqual([item["step"] for item in items[0]["steps"]], [1, 2])
            self.assertEqual(items[0]["interlocks"][0]["step"], 90)
            self.assertEqual(items[0]["details"][0]["name"], "overview.jpg")


if __name__ == "__main__":
    unittest.main()
