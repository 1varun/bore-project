import unittest
from datetime import datetime, timezone

from src.availability import compute_startup_recovery


class AvailabilityRecoveryTests(unittest.TestCase):
    def test_first_startup_opens_opc_disconnected(self):
        now = datetime(2026, 12, 18, 0, 0, tzinfo=timezone.utc)
        steps = compute_startup_recovery(None, now)
        self.assertEqual(len(steps), 1)
        self.assertEqual(steps[0]["action"], "open")
        self.assertEqual(steps[0]["state"], "opc_disconnected")

    def test_crash_gap_closes_prior_at_last_seen_and_marks_offline(self):
        t_start = datetime(2026, 12, 18, 0, 0, tzinfo=timezone.utc)
        t_seen = datetime(2026, 12, 18, 0, 10, tzinfo=timezone.utc)
        t_now = datetime(2026, 12, 18, 0, 25, tzinfo=timezone.utc)
        steps = compute_startup_recovery(
            {"id": 9, "state": "connected", "started_at": t_start, "last_seen_at": t_seen},
            t_now,
        )
        self.assertEqual(steps[0], {"action": "close", "id": 9, "ended_at": t_seen})
        self.assertEqual(steps[1]["action"], "insert_closed")
        self.assertEqual(steps[1]["state"], "ingestor_offline")
        self.assertEqual(steps[1]["started_at"], t_seen)
        self.assertEqual(steps[1]["ended_at"], t_now)
        self.assertEqual(steps[2]["state"], "opc_disconnected")


if __name__ == "__main__":
    unittest.main()
