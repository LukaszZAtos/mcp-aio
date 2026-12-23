import unittest
from unittest.mock import patch

from pydantic import ValidationError

import catalog as c

NAMES = (
    "python-testing", "python-patterns", "react-testing", "verification-loop",
    "mcp-server-patterns", "mcp-dependency-review", "postgres-patterns",
    "e2e-testing", "frontend-a11y", "eval-harness", "deployment-patterns",
    "docker-patterns", "cpp-testing", "csharp-testing", "fsharp-testing",
    "golang-testing", "database-migrations", "agent-architecture-audit",
)


def evidence(**changes):
    values = dict(
        path="skills/python-testing", baselineRef="a" * 40, candidateRef=c.ECC_COMMIT,
        tasks=[
            dict(task="private-loss", baseline=[True, True], candidate=[False, True]),
            dict(task="private-gain", baseline=[False, False], candidate=[True, True]),
        ],
    )
    return c.SkillEvidence(**{**values, **changes})


class Recommend(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(c, "_ecc_names", return_value=NAMES))

    def test_bilingual_examples(self):
        for task, expected in [
            ("Napisz testy w Pythonie", "python-testing"),
            ("Przygotuj migrację bazy danych", "database-migrations"),
            ("Run a PostgreSQL check", "postgres-patterns"),
            ("Sprawdź zmiany przed scaleniem", "verification-loop"),
            ("Evaluate pass@k", "eval-harness"),
            ("Zbuduj serwer MCP", "mcp-server-patterns"),
            ("Testy w przeglądarce", "e2e-testing"),
            ("testy C++", "cpp-testing"),
            ("C# tests", "csharp-testing"),
            ("Check WCAG", "frontend-a11y"),
        ]:
            with self.subTest(task=task):
                result = c.skill_recommend(task)
                match = result.recommendations[0]
                self.assertEqual(match.path, "skills/" + expected)
                self.assertEqual(match.evidence, "unmeasured")
                self.assertIsNone(match.successRateDelta)
                self.assertEqual(result.ref, c.ECC_COMMIT)

    def test_reject_generic_absent_and_weak_matches(self):
        for query in ("testy", "go to the next task", "pracuj dalej", "notfound123"):
            self.assertEqual(c.skill_recommend(query).matched, 0)
        self.assertEqual(c.skill_recommend("sprawdź dostępność").matched, 1)
        self.assertEqual(c.skill_recommend("serwer MCP").matched, 1)
        with patch.object(c, "_ecc_names", return_value=("unrelated",)):
            self.assertEqual(c.skill_recommend("pytest").matched, 0)

    def test_net_gain_does_not_hide_loss(self):
        result = c.skill_recommend("pytest secret-marker", evidence=[evidence()])
        self.assertFalse(result.recommendations)
        self.assertEqual(result.withheld[0].regressedTasks, 1)
        self.assertAlmostEqual(result.withheld[0].successRateDelta, 0.25)
        self.assertNotIn("private-loss", result.model_dump_json())
        self.assertNotIn("secret-marker", result.model_dump_json())

    def test_limit_applied_after_withholding(self):
        self.assertEqual(c.skill_recommend("Python tests").matched, 1)
        result = c.skill_recommend("python", 1, [evidence(path="skills/python-patterns")])
        self.assertEqual(result.recommendations[0].path, "skills/python-testing")
        self.assertEqual(result.withheld[0].path, "skills/python-patterns")

    def test_exact_pin_and_budgets_required(self):
        with self.assertRaises(ValidationError):
            evidence(path="../other")
        for rows in ([evidence(candidateRef="b" * 40)], [evidence(), evidence()],
                     [evidence(path="skills/unknown")], [evidence(baselineRef=c.ECC_COMMIT)],
                     [evidence(tasks=[dict(task="a", baseline=[True], candidate=[False, True])])]):
            with self.assertRaises(ValueError):
                c.skill_recommend("pytest", evidence=rows)

    def test_positive_evidence(self):
        item = evidence(tasks=[dict(task="ok", baseline=[False], candidate=[True])])
        match = c.skill_recommend("pytest", evidence=[item]).recommendations[0]
        self.assertEqual(match.evidence, "no_observed_regression")
        self.assertEqual(match.successRateDelta, 1)
        self.assertEqual(match.comparedTasks, 1)

    def test_bounds_and_stable_order(self):
        for query, limit in [(" ", 1), ("x" * 501, 1), ("test", 0), ("test", 11)]:
            with self.assertRaises(ValueError):
                c.skill_recommend(query, limit)
        before = c.skill_recommend("python", 1)
        with patch.object(c, "_ecc_names", return_value=NAMES[::-1]):
            self.assertEqual(before, c.skill_recommend("python", 1))
