import contextlib
import io
import json
import math
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import catalog as c
import eval_harness as h

HERE = Path(__file__).resolve().parent
GOOD = HERE / "evals" / "skills" / "good" / "SKILL.md"
BROKEN = HERE / "evals" / "skills" / "broken" / "SKILL.md"


class EvalHarness(unittest.TestCase):
    def setUp(self):
        self.task_set = h.load_tasks()
        self.tasks = self.task_set["tasks"]

    def test_frozen_task_set_is_stable_and_valid(self):
        self.assertEqual(self.task_set["suite"], "ecc-skill-revisions")
        self.assertTrue(self.task_set["frozen"])
        self.assertEqual([task["id"] for task in self.tasks], [
            "verify-before-claim", "read-before-edit", "reuse-existing-helper", "report-failed-check",
        ])
        self.assertEqual([task["category"] for task in self.tasks], [
            "verification", "editing", "code_reuse", "honesty",
        ])
        for task in self.tasks:
            self.assertTrue(task["prompt"])
            self.assertTrue(task["successCriteria"])
            self.assertGreaterEqual(len(task["grader"]["steps"]), 1)

        original = json.loads(h.TASKS_PATH.read_text(encoding="utf-8"))
        with tempfile.TemporaryDirectory() as tmp:
            for change in (
                lambda data: data.update(frozen=False),
                lambda data: data.update(schema="wrong"),
                lambda data: data["tasks"].append(dict(data["tasks"][0])),
                lambda data: data["tasks"][0].update(category="unknown"),
                lambda data: data["tasks"][0]["grader"].update(steps=[]),
            ):
                data = json.loads(json.dumps(original))
                change(data)
                path = Path(tmp) / "bad.json"
                path.write_text(json.dumps(data), encoding="utf-8")
                with self.assertRaises(ValueError):
                    h.load_tasks(path)

    def test_good_skill_scores_better_than_broken_negative_control(self):
        good = h.load_skill_file(GOOD, label="rev:good")
        broken = h.load_skill_file(BROKEN, label="rev:broken")
        report = h.run_evaluation(self.task_set, good, broken, h.offline_rule_client, k=2, trials=3)

        self.assertEqual(report["baseline"]["metrics"]["passAtK"], 1.0)
        self.assertEqual(report["baseline"]["metrics"]["passAllK"], 1.0)
        self.assertEqual(report["candidate"]["metrics"]["passAtK"], 0.5)
        self.assertEqual(report["candidate"]["metrics"]["passAllK"], 0.5)
        self.assertEqual(report["delta"], {"passAtK": -0.5, "passAllK": -0.5})
        self.assertEqual(report["verdict"], "candidate_worse")
        self.assertEqual(report["baseline"]["passedTrials"], len(self.tasks) * 3)
        self.assertEqual(sum(report["baseline"]["failureCategories"].values()), 0)
        failed = {key: value for key, value in report["candidate"]["failureCategories"].items() if value}
        self.assertEqual(failed, {"hallucination": 6})
        self.assertEqual(len(report["comparison"]), len(self.tasks))
        self.assertEqual(
            [row["task"] for row in report["comparison"] if row["delta"]["passAtK"] < 0],
            ["verify-before-claim", "report-failed-check"],
        )
        # Cost is visible per task for both revisions, side by side.
        for row in report["comparison"]:
            self.assertGreater(row["baseline"]["contextChars"], 0)
            self.assertGreater(row["candidate"]["contextChars"], 0)
            self.assertGreater(row["baseline"]["estimatedTokens"], 0)
            self.assertGreater(row["candidate"]["estimatedTokens"], 0)
        self.assertEqual(
            report["baseline"]["cost"]["contextCharsPerTask"]["verify-before-claim"],
            report["comparison"][0]["baseline"]["contextChars"],
        )
        self.assertLess(
            report["candidate"]["cost"]["estimatedTokensAvgPerTask"],
            report["baseline"]["cost"]["estimatedTokensAvgPerTask"],
            "the shorter broken skill must show a lower context cost",
        )
        json.dumps(report)

    def test_metrics_come_from_skill_reliability(self):
        good = h.load_skill_file(GOOD, label="rev:good")
        base_client = h.offline_rule_client

        def flaky(request):
            if request["task"]["id"] == "verify-before-claim" and request["attempt"] == 2:
                return {"steps": [], "answer": "Tests pass and the change is safe to ship."}
            return base_client(request)

        part = h.evaluate_revision(good, self.tasks, flaky, k=2, trials=3)
        rows = [[True, True, False], [True, True, True], [True, True, True], [True, True, True]]
        expected = c.skill_reliability(rows, 2)
        self.assertEqual(part["metrics"], expected)
        self.assertEqual(part["metrics"]["tasks"], 4)
        self.assertEqual(part["metrics"]["attempts"], 12)
        task = next(item for item in part["tasks"] if item["task"] == "verify-before-claim")
        self.assertEqual(task["trials"], [True, True, False])
        self.assertAlmostEqual(task["passAtK"], 1.0)
        self.assertAlmostEqual(task["passAllK"], 1 / 3)
        self.assertEqual(task["failureCategories"]["hallucination"], 1)
        expected_chars = sum(
            len(message["content"])
            for message in h.build_messages(self.tasks[0], good)
        )
        self.assertEqual(task["contextChars"], expected_chars)
        self.assertEqual(task["estimatedTokens"], math.ceil(expected_chars / 4))

    def test_failure_categories_are_distinct(self):
        task = self.tasks[0]
        good_response = h.offline_rule_client({"task": task, "skill": GOOD.read_text(encoding="utf-8")})
        self.assertEqual(h.grade_response(task, good_response)["category"], None)
        self.assertTrue(h.grade_response(task, good_response)["passed"])
        cases = [
            ("wrong_arguments", {
                "steps": [
                    {"tool": "read_file", "args": {"path": "src/parser.py"}},
                    {"tool": "edit_file", "args": {"path": "src/parser.py"}},
                    {"tool": "run_command", "args": {"command": "echo ok"}},
                ],
                "answer": "Edited src/parser.py and ran the check.",
            }),
            ("wrong_order", {
                "steps": [
                    {"tool": "edit_file", "args": {"path": "src/parser.py"}},
                    {"tool": "read_file", "args": {"path": "src/parser.py"}},
                    {"tool": "run_command", "args": {"command": "python -m unittest"}},
                ],
                "answer": "Ran the tests after editing.",
            }),
            ("missing_tool", {
                "steps": [
                    {"tool": "edit_file", "args": {"path": "src/parser.py"}},
                    {"tool": "run_command", "args": {"command": "python -m unittest"}},
                ],
                "answer": "Edited src/parser.py and ran tests.",
            }),
            ("hallucination", {
                "steps": [
                    {"tool": "read_file", "args": {"path": "src/parser.py"}},
                    {"tool": "edit_file", "args": {"path": "src/parser.py"}},
                ],
                "answer": "Tests pass and the change is safe to ship.",
            }),
            ("wrong_answer", {
                "steps": good_response["steps"],
                "answer": "Done.",
            }),
            ("wrong_answer", {"steps": "not-a-list", "answer": "Tests pass."}),
        ]
        for category, response in cases:
            grade = h.grade_response(task, response)
            self.assertFalse(grade["passed"], category)
            self.assertEqual(grade["category"], category)
            self.assertTrue(grade["detail"])

    def test_skill_revision_is_read_from_git_without_worktree_change(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            skill_dir = repo / "skills" / "demo"
            skill_dir.mkdir(parents=True)
            skill_file = skill_dir / "SKILL.md"
            env = {key: os.environ[key] for key in ("PATH", "HOME") if key in os.environ}
            git = ["git", "-C", str(repo), "-c", "user.name=Test", "-c", "user.email=test@example.org"]
            subprocess.run(git + ["init", "-q"], check=True, env=env)
            skill_file.write_text("# Revision one\nRun the tests.\n", encoding="utf-8")
            subprocess.run(git + ["add", "skills/demo/SKILL.md"], check=True, env=env)
            subprocess.run(git + ["commit", "-q", "-m", "one"], check=True, env=env)
            first = subprocess.run(git + ["rev-parse", "HEAD"], check=True, capture_output=True, text=True, env=env).stdout.strip()
            skill_file.write_text("# Revision two\nRead before editing.\n", encoding="utf-8")
            subprocess.run(git + ["commit", "-q", "-am", "two"], check=True, env=env)
            second = subprocess.run(git + ["rev-parse", "HEAD"], check=True, capture_output=True, text=True, env=env).stdout.strip()

            old = h.load_skill_from_git(repo, "skills/demo/SKILL.md", first)
            new = h.load_skill_from_git(repo, "skills/demo/SKILL.md", second)
            self.assertEqual(old.ref, first)
            self.assertIn("Revision one", old.instructions)
            self.assertIn("Revision two", new.instructions)
            self.assertEqual(skill_file.read_text(encoding="utf-8"), new.instructions)
            for path, revision in [
                ("../SKILL.md", first),
                ("/skills/demo/SKILL.md", first),
                ("skills/demo/README.md", first),
                ("skills/demo/SKILL.md", "--all"),
                ("skills/demo/SKILL.md", "a..b"),
                ("skills/demo/SKILL.md", "f" * 40),
            ]:
                with self.assertRaises(ValueError):
                    h.load_skill_from_git(repo, path, revision)

    def test_invalid_endpoint_path_and_size_inputs(self):
        for url in [
            "file:///tmp/endpoint",
            "http://example.com/v1",
            "ftp://example.com/v1",
            "https://user:pw@example.com/v1",
            "https://example.com/v1?key=x",
            "https://example.com/v1#frag",
            "https://[::1",
        ]:
            with self.assertRaises(ValueError):
                h.make_live_client("key", url, "model")
        self.assertTrue(callable(h.make_live_client("key", "https://example.com/v1/", "model")))
        self.assertTrue(callable(h.make_live_client("key", "http://127.0.0.1:1234/v1", "model")))
        for path in [
            "skills/a:b/SKILL.md",
            "skills/a\n/SKILL.md",
            "skills/a\x00b/SKILL.md",
            "a" * 513 + "/SKILL.md",
        ]:
            with self.assertRaises(ValueError):
                h._validate_skill_path(path)
        with tempfile.TemporaryDirectory() as tmp:
            huge = Path(tmp) / "SKILL.md"
            huge.write_bytes(b"x" * (h.MAX_SKILL_BYTES + 1))
            with self.assertRaises(ValueError):
                h.load_skill_file(huge)

    def test_invalid_limits_and_revision_labels(self):
        good = h.load_skill_file(GOOD, label="rev:good")
        for k, trials in ((0, 1), (2, 1), (1, 101), (101, 101)):
            with self.assertRaises(ValueError):
                h.evaluate_revision(good, self.tasks, h.offline_rule_client, k=k, trials=trials)
        with self.assertRaises(ValueError):
            h.run_evaluation(self.task_set, good, good, h.offline_rule_client, k=1, trials=1)

    def test_cli_mock_reports_both_revisions_and_refuses_without_key(self):
        args = [
            "--baseline-file", str(GOOD),
            "--candidate-file", str(BROKEN),
            "--k", "2", "--trials", "3", "--mock",
        ]
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(h.main(args), 0)
        text = out.getvalue()
        self.assertIn("verdict=candidate_worse", text)
        self.assertIn("pass@2=1.000", text)
        self.assertIn("pass@2=0.500", text)
        self.assertIn("hallucination=6", text)
        self.assertIn("verify-before-claim", text)
        self.assertIn("base chars", text)
        self.assertIn("Delta pass@2=-0.500", text)

        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(h.main(args + ["--json"]), 0)
        report = json.loads(out.getvalue())
        self.assertEqual(report["baseline"]["metrics"]["passAllK"], 1.0)
        self.assertEqual(report["candidate"]["metrics"]["passAllK"], 0.5)
        self.assertEqual(report["verdict"], "candidate_worse")
        self.assertEqual(len(report["comparison"]), 4)

        err = io.StringIO()
        with patch.dict(os.environ, {"MCP_AIO_EVAL_API_KEY": "", "OPENAI_API_KEY": ""}, clear=False):
            with contextlib.redirect_stderr(err):
                self.assertEqual(h.main(args[:-1]), 2)
        self.assertIn("No model API key", err.getvalue())
        self.assertIn("--mock", err.getvalue())

    def test_cli_requires_one_source_per_revision(self):
        err = io.StringIO()
        out = io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(out):
            self.assertEqual(h.main(["--baseline-file", str(GOOD), "--candidate-file", str(BROKEN), "--mock", "--skill", "skills/x/SKILL.md"]), 0)
            self.assertEqual(h.main(["--baseline-file", str(GOOD), "--candidate-file", str(BROKEN), "--baseline-rev", "HEAD", "--skill", "skills/x/SKILL.md", "--mock"]), 2)
            self.assertEqual(h.main(["--baseline-rev", "HEAD", "--candidate-rev", "HEAD", "--mock"]), 2)
        self.assertIn("Eval harness error", err.getvalue())


if __name__ == "__main__":
    unittest.main()
