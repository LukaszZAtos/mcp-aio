import unittest

from catalog import CheckResult, PairedTrials, skill_compare, verification_review

A = "a" * 40
B = "b" * 40


def observation(name, status="passed", revision=A):
    return CheckResult(name=name, revision=revision, status=status)


class Evidence(unittest.TestCase):
    def test_only_exact_complete_passes(self):
        required = ["build", "tests"]
        rows = [observation("tests"), observation("build")]
        self.assertTrue(verification_review(A, required, rows)["ready"])
        for status in ("failed", "skipped", "pending", "cancelled"):
            result = verification_review(A, required, [rows[0], observation("build", status)])
            self.assertFalse(result["ready"])
            self.assertEqual(result[status], ["build"])

    def test_stale_missing_extra_and_duplicate(self):
        rows = [observation("lint", revision=B), observation("tests"), observation("tests"), observation("other")]
        report = verification_review(A, ["lint", "tests", "build"], rows)
        self.assertFalse(report["ready"])
        self.assertEqual(report["stale"], ["lint"])
        self.assertEqual(report["duplicate"], ["tests"])
        self.assertEqual(report["missing"], ["build"])
        self.assertEqual(report["unrequested"], ["other"])

    def test_rejects_empty_policy_bad_sha_unknown_status_and_logs(self):
        for required in ([], ["lint", "lint"]):
            with self.assertRaises(ValueError):
                verification_review(A, required, [])
        for fields in ({"revision": "main"}, {"status": "ok"}, {"stdout": "private"}):
            with self.assertRaises(ValueError):
                CheckResult.model_validate(dict(observation("tests").model_dump(), **fields))

    def test_equal_average_cannot_hide_regressions(self):
        tasks = [
            PairedTrials(task="a", baseline=[False, False], candidate=[True, True]),
            PairedTrials(task="b", baseline=[True, True], candidate=[False, False]),
            PairedTrials(task="c", baseline=[False, True], candidate=[True, False]),
        ]
        result = skill_compare(A, B, tasks, k=2)
        self.assertEqual(result["delta"], {"passAtK": 0, "passAllK": 0})
        self.assertEqual(result["improved"], ["a"])
        self.assertEqual(result["regressed"], ["b"])
        self.assertEqual(result["unchanged"], ["c"])

    def test_rejects_mismatched_comparisons(self):
        row = PairedTrials(task="a", baseline=[False], candidate=[True])
        uneven = PairedTrials(task="b", baseline=[False], candidate=[True, True])
        for args in [(A, A, [row]), (A, B, []), (A, B, [row, row]), (A, B, [uneven]), (A, B, [row], 2)]:
            with self.assertRaises(ValueError):
                skill_compare(*args)
