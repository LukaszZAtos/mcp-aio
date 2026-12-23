import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from learning import LearningSession, Observation

REV = "a" * 40
OTHER = "b" * 40


def sample(n, task=None, outcome="regression"):
    return Observation(run=f"run-{n}", task=task or f"task-{n}", outcome=outcome)


class Learning(unittest.TestCase):
    def setUp(self):
        self.session = LearningSession("one")

    def record(self, rows, skill="qa", revision=REV, retain=True):
        return self.session.review("one", skill, revision, rows, retain)

    def test_repeat_and_retries_do_not_inflate_evidence(self):
        self.record([sample(1), sample(1)])
        report = self.record([sample(2, "task-1")])
        self.assertEqual(report.runs, 2)
        self.assertFalse(report.proposals)
        report = self.record([sample(3), sample(4, outcome="passed")])
        self.assertEqual(report.passed, 1)
        self.assertEqual(report.proposals[0].distinctTasks, 2)
        self.assertEqual(report.proposals[0].failures, 3)
        self.assertTrue(report.reviewRequired)
        for label in ("task-1", "run-1"):
            self.assertNotIn(label, report.model_dump_json())

    def test_no_mixing_or_preview_writes(self):
        self.record([sample(1)])
        self.assertEqual(self.record([sample(2)], retain=False).runs, 1)
        self.assertEqual(self.record([sample(3)], revision=OTHER).runs, 1)
        self.assertEqual(self.record([sample(4)], skill="docs").runs, 1)
        self.assertEqual(self.record([sample(1)]).runs, 1)
        with self.assertRaises(ValueError):
            self.session.review("two", "qa", REV, [sample(5)], True)
        with self.assertRaises(ValueError):
            self.session.clear("two", "qa", REV)
        self.assertEqual(self.session.clear("one", "qa", REV), 1)
        self.assertEqual(self.session.clear("one", "qa", REV), 0)
        self.assertEqual(self.session.clear("one", "qa", OTHER), 1)
        self.assertEqual(self.session.clear("one", "docs", REV), 1)

    def test_atomic_conflict_and_capacity(self):
        self.record([sample(1)])
        with self.assertRaises(ValueError):
            self.record([sample(2), sample(1, outcome="passed")])
        self.assertEqual(self.session.clear("one", "qa", REV), 1)
        for i in range(4):
            self.record([sample(n) for n in range(500)], skill=f"qa-{i}")
        self.assertEqual(self.record([sample(1)], skill="qa-0").runs, 500)
        with self.assertRaises(ValueError):
            self.record([sample(1)])
        self.assertEqual(self.session.clear("one", "qa", REV), 0)

    def test_no_lost_updates(self):
        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(lambda n: self.record([sample(n)]), range(32)))
        self.assertEqual(self.session.clear("one", "qa", REV), 32)

    def test_strict_input(self):
        with self.assertRaises(ValueError):
            LearningSession("../unsafe")
        for rows in ([], [sample(0)] * 501):
            with self.assertRaises(ValueError):
                self.record(rows)
        for changes in ({"task": "free text"}, {"outcome": "unknown"}, {"log": "extra"}):
            with self.assertRaises(ValueError):
                Observation.model_validate({**sample(1).model_dump(), **changes})


class Adapter(unittest.IsolatedAsyncioTestCase):
    async def test_real_stdio_opt_in_isolation_and_restart(self):
        with tempfile.TemporaryDirectory() as home:
            for project in ("", "one", "one"):
                settings = StdioServerParameters(
                    command=str(Path(__file__).with_name("start").resolve()),
                    env={"MCP_AIO_SKILLS_HOME": home, "MCP_AIO_LEARNING_PROJECT": project},
                )
                async with (
                    stdio_client(settings) as (read, write),
                    ClientSession(read, write) as client,
                ):
                    await client.initialize()
                    scope = dict(project="one", skill="qa", revision=REV)
                    args = dict(**scope, observations=[sample(1).model_dump()])
                    preview = await client.call_tool("skill_improvement", args)
                    self.assertEqual(preview.structuredContent["mode"], "preview")
                    args["retain"] = True
                    result = await client.call_tool("skill_improvement", args)
                    if not project:
                        self.assertTrue(result.isError)
                        continue
                    self.assertEqual(result.structuredContent["runs"], 1)
                    args["observations"] = [sample(2).model_dump()]
                    other = await client.call_tool("skill_improvement", dict(args, project="two"))
                    self.assertTrue(other.isError)
                    report = await client.call_tool("skill_improvement", args)
                    self.assertEqual(len(report.structuredContent["proposals"]), 1)
                    pair = dict(project="one", skill="qa", baselineRef=REV, candidateRef=OTHER)
                    self.assertTrue((await client.call_tool("skill_outcomes", pair)).isError)
                    successes = [sample(n + 2, f"task-{n}", "passed").model_dump() for n in (1, 2)]
                    saved = await client.call_tool("skill_improvement", dict(
                        args, revision=OTHER, observations=successes))
                    self.assertFalse(saved.isError)
                    comparison = await client.call_tool("skill_outcomes", pair)
                    self.assertEqual(comparison.structuredContent["improved"], ["task-1", "task-2"])
                    self.assertEqual(comparison.structuredContent["mode"], "session")
                    cleared = await client.call_tool("skill_learning_clear", scope)
                    self.assertEqual(cleared.structuredContent["removed"], 2)
                    await client.call_tool("skill_improvement", args)
            self.assertEqual(os.listdir(home), [])
