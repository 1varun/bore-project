import csv
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from src import network_status as ns


class NetworkStatusSnapshotTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.inventory_path = Path(self.tmp.name) / "inventory.csv"
        with self.inventory_path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.writer(handle)
            writer.writerow(["group", "name", "ip", "listed_status"])
            writer.writerow(["DCC HMI", "OC1-DCC1", "192.168.1.101", "On"])
            writer.writerow(["DCC HMI", "OC2-DCC1", "192.168.1.102", "Dead"])
            writer.writerow(["NAS System", "NAS01", "192.168.1.241", "On"])

        self.status_page = {
            "publicGroupList": [
                {
                    "name": "DCC HMI",
                    "monitorList": [
                        {"id": 1, "name": "OC1-DCC1 (192.168.1.101)", "type": "ping"},
                        {"id": 2, "name": "OC2-DCC1 (192.168.1.102)", "type": "ping"},
                    ],
                },
                {
                    "name": "NAS System",
                    "monitorList": [
                        {"id": 3, "name": "NAS01 (192.168.1.241)", "type": "ping"},
                        {"id": 4, "name": "Synology NAS - DSM", "type": "http"},
                    ],
                },
                {
                    "name": "Monitoring",
                    "monitorList": [
                        {"id": 5, "name": "SmokePing - web", "type": "http"},
                    ],
                },
            ]
        }
        self.heartbeats = {
            "heartbeatList": {
                "1": [
                    {"status": 1, "time": "2026-12-20 10:00:00.000", "msg": "", "ping": 12.5},
                    {"status": 1, "time": "2026-12-20 10:01:00.000", "msg": "", "ping": 13},
                ],
                "2": [
                    {"status": 0, "time": "2026-12-20 10:00:00.000", "msg": "", "ping": None},
                    {"status": 0, "time": "2026-12-20 10:01:00.000", "msg": "", "ping": None},
                ],
                "3": [{"status": 1, "time": "2026-12-20 10:01:00.000", "msg": "", "ping": 8}],
                "4": [{"status": 1, "time": "2026-12-20 10:01:00.000", "msg": "", "ping": 40}],
                "5": [{"status": 1, "time": "2026-12-20 10:01:00.000", "msg": "", "ping": 5}],
            },
            "uptimeList": {"1_24": 1, "2_24": 0, "3_24": 1, "4_24": 0.99, "5_24": 1},
        }

    def build(self, smoke_ok=True):
        with patch.object(ns, "INVENTORY_PATH", self.inventory_path):
            return ns._build_snapshot(self.status_page, self.heartbeats, smoke_ok)

    def test_maps_checks_to_inventory_groups_and_summary(self):
        snapshot = self.build()
        summary = snapshot["summary"]

        self.assertEqual(summary["assets_total"], 3)
        self.assertEqual(summary["assets_online"], 2)
        self.assertEqual(summary["assets_down"], 1)
        self.assertEqual(summary["groups_total"], 2)
        self.assertEqual(summary["groups_up"], 1)
        self.assertEqual(summary["groups_down"], 1)
        self.assertEqual(summary["checks_total"], 5)
        self.assertEqual(summary["checks_up"], 4)
        self.assertEqual(summary["checks_down"], 1)
        self.assertEqual(summary["median_ping_ms"], 10.5)

        dcc, nas = snapshot["groups"]
        self.assertEqual(dcc["status"], "down")
        self.assertEqual((dcc["up"], dcc["down"]), (1, 1))
        self.assertEqual(nas["status"], "up")
        self.assertEqual(nas["key"], "NASSystem")

        nas01 = nas["assets"][0]
        self.assertEqual([check["label"] for check in nas01["checks"]], ["Ping", "NAS DSM"])
        self.assertEqual(nas01["status"], "up")
        self.assertEqual(nas01["ping_ms"], 8.0)
        self.assertEqual(nas01["smoke_target_key"], "NAS01")
        self.assertEqual(
            nas01["smoke_graph_urls"]["3h"],
            "/smokeping/cache/NASSystem/NAS01_last_10800.png",
        )

        self.assertEqual(len(snapshot["attention"]), 1)
        self.assertEqual(snapshot["attention"][0]["asset_name"], "OC2-DCC1")
        self.assertEqual(snapshot["attention"][0]["since"], "2026-12-20T10:00:00Z")
        self.assertEqual([check["name"] for check in snapshot["extra_checks"]], ["SmokePing - web"])

    def test_web_check_failure_degrades_asset_but_keeps_ping_online(self):
        self.heartbeats["heartbeatList"]["4"][-1]["status"] = 0
        snapshot = self.build()

        nas = snapshot["groups"][1]
        self.assertEqual(nas["assets"][0]["status"], "degraded")
        self.assertEqual(nas["status"], "degraded")
        self.assertEqual(snapshot["summary"]["assets_online"], 2)
        self.assertEqual(snapshot["summary"]["assets_degraded"], 1)
        self.assertEqual(snapshot["summary"]["checks_down"], 2)

    def test_duplicate_names_get_stable_unique_smoke_keys(self):
        used = set()
        self.assertEqual(ns._smoke_target_key("ADAM_SNMP", "192.168.1.170", used), "ADAMSNMP")
        self.assertEqual(ns._smoke_target_key("ADAM_SNMP", "192.168.1.171", used), "ADAMSNMP_171")
        self.assertEqual(ns._smoke_target_key("192.168.1.139", "192.168.1.139", used), "Host_139")

    def test_smokeping_failure_is_reported_as_warning_not_data_failure(self):
        snapshot = self.build(smoke_ok=False)
        self.assertFalse(snapshot["sources"]["smokeping"]["ok"])
        self.assertEqual(snapshot["summary"]["assets_total"], 3)
        self.assertTrue(any("SmokePing" in warning for warning in snapshot["warnings"]))


if __name__ == "__main__":
    unittest.main()
