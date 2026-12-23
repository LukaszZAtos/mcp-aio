import unittest
from unittest.mock import patch

import catalog as c
from learning import LearningSession, Observation


def row(run, task="a", outcome="passed"):
    return Observation(run=run, task=task, outcome=outcome)


class Outcomes(unittest.TestCase):
    def setUp(self):
        self.session = LearningSession("one")
        self.enterContext(patch.object(c, "learning_session", self.session))
        self.args = ("one", "python-testing", "a" * 40, c.ECC_COMMIT)

    def test_preview_to_discovery(self):
        before = [row("private1"), row("private2"), row("private3", "b", "missing_check")]
        after = [row("private4", "b"), row("private5"), row("private6", "a", "skipped_check")]
        report = c.skill_outcomes(*self.args, before, after)
        self.assertEqual(report.mode, "preview")
        self.assertEqual(report.regressed, ["a"])
        self.assertEqual(report.improved, ["b"])
        self.assertEqual(report.baseline["passAtK"], 0.5)
        self.assertEqual(report.candidate["passAtK"], 0.75)
        self.assertNotIn("private", report.model_dump_json())
        self.assertEqual(self.session.samples, {})
        ranking = c._recommend("pytest", 5, [report.evidence], ["python-testing"])
        self.assertEqual(len(ranking.withheld), 1)
        self.assertEqual(ranking.recommendations, [])

    def test_bad_pairs(self):
        for left, right in [
            (None, []), ([], []), ([row("x")], [row("x")]),
            ([row("x")], [row("y", "b")]), ([row("x")], [row("y"), row("z")]),
            ([row("x"), row("x")], [row("y"), row("z")]),
        ]:
            with self.subTest(left=left), self.assertRaises(ValueError):
                c.skill_outcomes(*self.args, left, right)

    def test_scoped_snapshot(self):
        project, skill, old, new = self.args
        self.session.review(project, skill, old, [row("x")], True)
        self.session.review(project, skill, new, [row("y")], True)
        self.assertEqual(c.skill_outcomes(*self.args).mode, "session")
        with self.assertRaises(ValueError):
            c.skill_outcomes("other", skill, old, new)
        self.session.clear(project, skill, old)
        with self.assertRaises(ValueError):
            c.skill_outcomes(*self.args)
