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
