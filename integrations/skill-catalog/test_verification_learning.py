import unittest
from unittest.mock import patch

import catalog as c
from learning import LearningSession


class VerificationLearning(unittest.TestCase):
    def setUp(self):
        self.session = LearningSession("demo")
        self.enterContext(patch.object(c, "learning_session", self.session))
        self.enterContext(patch.object(c, "_verification_plans", {}))
        self.rev = "a" * 40
        self.ref = "b" * 40

    def plan(self, run="trial1", ref=None):
        scope = c.SkillRun(project="demo", skill="qa", skillRevision=ref or self.ref,
                           run=run, task="build")
        plan = c.verification_plan(["private command"], self.rev, scope)
        return plan["planId"], dict(id=plan["items"][0]["id"], revision=self.rev, status="passed")

    def test_isolated_on_same_code_revision(self):
        old, first = self.plan()
        new, second = self.plan("trial2", "c" * 40)
        c.verification_plan(["other"], self.rev)
        self.assertNotEqual(first["id"], second["id"])
        for rows in ([], [first], [second, second], [dict(second, revision=self.ref)],
                     [dict(id=second["id"], status="passed")]):
            result = c.verification_report(self.rev, rows, new, True)
            self.assertFalse(result["verificationPassed"])
            self.assertNotIn("observation", result)
        self.assertEqual(self.session.samples, {})
        c.verification_report(self.rev, [first], old, True)
        second["status"] = "failed"
        result = c.verification_report(self.rev, [second], new, True)
        self.assertEqual(result["observation"]["outcome"], "failed_check")
        self.assertNotIn("private command", str(result))
        self.assertEqual(c.skill_outcomes("demo", "qa", self.ref, "c"*40).regressed, ["build"])

    def test_preview_skip_and_replay(self):
        plan, row = self.plan()
        for status, expected in (("skipped", "skipped_check"), ("passed", "passed")):
            report = c.verification_report(self.rev, [dict(row, status=status)], plan)
            self.assertEqual(report["observation"]["outcome"], expected)
            self.assertEqual(report["skillRevision"], self.ref)
        self.assertFalse(self.session.samples)
        for _ in range(2):
            c.verification_report(self.rev, [row], plan, True)
        self.assertEqual(sum(map(len, self.session.samples.values())), 1)
        with self.assertRaises(ValueError):
            c.verification_report(self.rev, [dict(row, status="failed")], plan, True)

    def test_no_inferred_scope(self):
        plan, row = self.plan()
        with self.assertRaises(ValueError):
            c.verification_report(self.ref, [row], plan)
        c.verification_plan(["lint"], self.rev)
        with self.assertRaises(ValueError):
            c.verification_report(self.rev, [], retain=True)
        with patch.object(c, "learning_session", LearningSession(None)):
            with self.assertRaises(ValueError):
                c.verification_report(self.rev, [row], plan, True)
        with patch.object(c, "learning_session", LearningSession("other")):
            with self.assertRaises(ValueError):
                self.plan()


class VerificationStdio(unittest.IsolatedAsyncioTestCase):
    async def test_report_to_comparison(self):
        import json
        import tempfile
        from pathlib import Path
        from mcp import ClientSession, StdioServerParameters
        from mcp.client.stdio import stdio_client

        with tempfile.TemporaryDirectory() as home:
            settings = StdioServerParameters(
                command=str(Path(__file__).with_name("start").resolve()),
                env={"MCP_AIO_SKILLS_HOME": home, "MCP_AIO_LEARNING_PROJECT": "demo"},
            )
            async with stdio_client(settings) as (read, write), ClientSession(read, write) as client:
                await client.initialize()

                async def call(name, **kwargs):
                    result = await client.call_tool(name, kwargs)
                    self.assertFalse(result.isError)
                    return result.structuredContent or json.loads(result.content[0].text)

                rev = "a" * 40
                for run, ref, status in [("before", "b"*40, "passed"), ("after", "c"*40, "skipped")]:
                    plan = await call("verification_plan", revision=rev, commands=["test"],
                                      skillRun=dict(project="demo", skill="qa", skillRevision=ref,
                                                    task="build", run=run))
                    result = await call("verification_report", revision=rev, planId=plan["planId"],
                                        results=[dict(id=plan["items"][0]["id"], revision=rev,
                                                      status=status)], retain=True)
                    self.assertTrue(result["retained"])
                    self.assertEqual(result["verificationPassed"], status == "passed")
                comparison = await call("skill_outcomes", project="demo", skill="qa",
                                        baselineRef="b"*40, candidateRef="c"*40)
                self.assertEqual(comparison["regressed"], ["build"])
            self.assertFalse(list(Path(home).iterdir()))
