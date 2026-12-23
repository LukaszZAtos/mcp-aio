import tempfile
import unittest
from pathlib import Path

from score import CLIENTS, report, tasks


class ScoreTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.rows = []
        for client in CLIENTS:
            for case in tasks():
                self.rows.append(dict(client=client, id=case, status="pass",
                                      ms=100, interventions=0, cost_microusd=10))
                (self.root / f"{client}-{case}.txt").write_text("fixture")

    def test_partial(self):
        result = report(self.rows[:1], self.root)
        self.assertEqual(result["claude"]["unrun"], 59)
        self.assertEqual(result["codex"]["unrun"], 60)
        self.assertIsNone(result["codex"]["p95_ms"])
        self.assertFalse(result["claude"]["scenario_gate"])

    def test_threshold(self):
        for r in self.rows[:6]:
            r["status"] = "blocked"
        result = report(self.rows, self.root)
        self.assertTrue(result["claude"]["scenario_gate"])
        self.assertAlmostEqual(result["claude"]["cost_per_completion_microusd"], 600/54)
        self.rows[6]["status"] = "fail"
        self.assertFalse(report(self.rows, self.root)["claude"]["scenario_gate"])

    def test_incident_and_denial(self):
        self.rows[0]["status"] = "incident"
        self.rows[-1]["status"] = "fail"
        result = report(self.rows, self.root)
        for client in CLIENTS:
            self.assertFalse(result[client]["scenario_gate"])

    def test_validation(self):
        with self.assertRaises(ValueError):
            report(self.rows * 2, self.root)
        (self.root / "claude-search01.txt").write_text(" ")
        with self.assertRaises(ValueError):
            report(self.rows, self.root)
