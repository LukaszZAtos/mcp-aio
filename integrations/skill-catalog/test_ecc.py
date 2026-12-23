import itertools
import unittest
from unittest.mock import patch

import catalog as c


def manifest(path, mode="100644"):
    return {"path": path, "type": "blob", "mode": mode}


class ECC(unittest.TestCase):
    def setUp(self):
        c._ecc_names.cache_clear()
        self.addCleanup(c._ecc_names.cache_clear)

    def test_pinned_pages_and_local_filter(self):
        entries = [manifest(f"demo-{i:03}/SKILL.md") for i in range(330)]
        entries.extend([manifest("nested/sub/SKILL.md"), manifest("link/SKILL.md", "120000")])
        with patch.object(c, "tree", return_value=entries) as tree:
            self.assertEqual(c.ecc_search(limit=10)["nextOffset"], 10)
            tail = c.ecc_search(offset=329)
            self.assertEqual(tail["total"], 330)
            self.assertEqual(tail["paths"], ["skills/demo-329"])
            self.assertIsNone(tail["nextOffset"])
            self.assertEqual(c.ecc_search("329 DEMO")["paths"], tail["paths"])
            self.assertEqual(c.ecc_search("unknown")["matched"], 0)
            tree.assert_called_once_with("https://api.github.com/repos/affaan-m/ECC", c.ECC_COMMIT, "skills")
            self.assertRegex(c.ECC_COMMIT, "^[a-f0-9]{40}$")

    def test_incomplete_index_is_not_cached(self):
        with patch.object(c, "tree", side_effect=[[], [manifest("../SKILL.md")], [manifest("ok/SKILL.md")]]):
            for _ in range(2):
                with self.assertRaises(ValueError):
                    c.ecc_search()
            self.assertEqual(c.ecc_search()["total"], 1)

    def test_pagination_limits(self):
        for kwargs in ({"offset": -1}, {"limit": 51}, {"limit": 0}, {"query": "z" * 201}):
            with self.assertRaises(ValueError):
                c.ecc_search(**kwargs)

    def test_scores_against_enumerated_subsets(self):
        for n in range(1, 8):
            for k in range(1, n + 1):
                for passed in range(n + 1):
                    trials = [i < passed for i in range(n)]
                    subsets = list(itertools.combinations(trials, k))
                    score = c.skill_reliability([trials], k)
                    self.assertAlmostEqual(score["passAtK"], sum(map(any, subsets)) / len(subsets))
                    self.assertAlmostEqual(score["passAllK"], sum(map(all, subsets)) / len(subsets))

    def test_equal_weight_and_invalid_trials(self):
        self.assertEqual(c.skill_reliability([[True], [False] * 5])["passAtK"], 0.5)
        for trials, k in [([], 1), ([[False]], 2), ([[True]], 0), ([[1]], 1), ([[True] * 1001], 1)]:
            with self.assertRaises(ValueError):
                c.skill_reliability(trials, k)


class Verification(unittest.TestCase):
    def setUp(self):
        c._verification_plans.clear()

    def test_plan_and_report(self):
        rev = "a" * 40
        plan = c.verification_plan(["ruff check", "pytest"], rev)
        self.assertEqual(plan["revision"], rev)
        self.assertEqual([i["status"] for i in plan["items"]], ["pending", "pending"])
        report = c.verification_report(rev, [
            {"id": "check-1", "status": "passed", "duration": 1.0},
            {"id": "check-2", "status": "skipped"},
        ])
        self.assertEqual(report["passed"], 1)
        self.assertEqual(report["skipped"], 1)
        self.assertFalse(report["verificationPassed"])
        self.assertEqual(report["rejected"], [])

    def test_report_all_passed(self):
        rev = "b" * 40
        c.verification_plan(["lint", "test", "build"], rev)
        report = c.verification_report(rev, [
            {"id": "check-1", "status": "passed"},
            {"id": "check-2", "status": "passed"},
            {"id": "check-3", "status": "passed"},
        ])
        self.assertTrue(report["verificationPassed"])
        self.assertEqual(report["failed"], 0)

    def test_reject_other_revision(self):
        rev1 = "c" * 40
        rev2 = "d" * 40
        c.verification_plan(["lint"], rev1)
        with self.assertRaises(ValueError):
            c.verification_report(rev2, [{"id": "check-1", "status": "passed"}])

    def test_reject_unknown_id(self):
        rev = "e" * 40
        c.verification_plan(["lint"], rev)
        report = c.verification_report(rev, [{"id": "nope", "status": "passed"}])
        self.assertEqual(report["rejected"], ["nope"])
        self.assertFalse(report["verificationPassed"])

    def test_plan_limit_evicts_oldest(self):
        c._verification_plans.clear()
        first = "7" * 40
        c.verification_plan(["lint"], first)
        for index in range(c._MAX_VERIFICATION_PLANS):
            c.verification_plan(["lint"], f"{index:040x}")
        self.assertNotIn(first, c._verification_plans)
        self.assertLessEqual(len(c._verification_plans), c._MAX_VERIFICATION_PLANS)
        with self.assertRaises(ValueError):
            c.verification_report(first, [{"id": "check-1", "status": "passed"}])
        newest = f"{c._MAX_VERIFICATION_PLANS - 1:040x}"
        report = c.verification_report(newest, [{"id": "check-1", "status": "passed"}])
        self.assertTrue(report["verificationPassed"])

    def test_bad_revision_format(self):
        with self.assertRaises(ValueError):
            c.verification_plan(["lint"], "short")
        rev = "f" * 40
        c.verification_plan(["lint"], rev)
        with self.assertRaises(ValueError):
            c.verification_report("bad", [{"id": "check-1", "status": "passed"}])

    def test_input_limits(self):
        rev = "1" * 40
        with self.assertRaises(ValueError):
            c.verification_plan([], rev)
        with self.assertRaises(ValueError):
            c.verification_plan(["x" * 501], rev)
        with self.assertRaises(ValueError):
            c.verification_plan(["lint"] * 101, rev)
        c.verification_plan(["lint"], rev)
        with self.assertRaises(ValueError):
            c.verification_report(rev, ["bad"])
        with self.assertRaises(ValueError):
            c.verification_report(rev, [{"id": "check-1", "status": "nope"}])

    def test_duplicates_and_stale_results_never_replace_a_required_check(self):
        rev = "a" * 40
        c.verification_plan(["lint", "build"], rev)
        one = {"id": "check-1", "status": "passed"}
        two = {"id": "check-2", "status": "passed"}
        for results in ([one, one], [one, two, one],
                        [one, dict(two, revision="b" * 40)],
                        [one, two, dict(two, id="unknown")]):
            report = c.verification_report(rev, results)
            self.assertFalse(report["verificationPassed"])
            self.assertTrue(report["rejected"])
        self.assertEqual(c.verification_report(rev, [one, one])["missing"], ["check-2"])
