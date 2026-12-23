import json
import unittest
from email.message import Message
from unittest.mock import patch
from urllib.error import HTTPError

import catalog as c
import resolver as r


def inventory(*names):
    return {"count": len(names), "skills": [{"slug": slug, "description": "private text"} for slug in names]}


class Resolve(unittest.TestCase):
    def setUp(self):
        self.ecc = self.enterContext(patch.object(c, "_ecc_names", return_value=("python-testing", "mcp-server-patterns")))
        self.hub = self.enterContext(patch.object(r.hub, "call", return_value=inventory("python-testing", "find-skills")))
        self.console = self.enterContext(patch.object(r, "console_matches"))
    def test_discovery_uses_one_inventory_per_source(self):
        plan = c.task_discover("pytest GitHub CI i testy w przeglądarce", ["github"])
        self.assertEqual([m.source for m in plan.skills.matches], ["hub", "ecc"])
        self.assertEqual(plan.servers.alreadyAvailable, ["github"])
        self.assertEqual([m.id for m in plan.servers.recommendations], ["playwright"])
        self.assertEqual(plan.servers.recommendations[0].availability, "missing")
        self.console.assert_not_called()
        self.hub.assert_called_once_with("skill_list")
        self.ecc.assert_called_once_with()
        self.assertNotIn("private text", plan.model_dump_json())

    def test_discovery_offline_does_not_infer_missing_servers(self):
        self.hub.side_effect = self.ecc.side_effect = OSError("private failure")
        plan = c.task_discover("testy w przeglądarce")
        self.assertEqual(plan.skills.coverage, "unavailable")
        self.assertEqual(plan.servers.recommendations[0].availability, "unknown")
        self.assertNotIn("private failure", plan.model_dump_json())

    def test_discovery_regression(self):
        evidence = c.SkillEvidence(
            path="skills/python-testing", baselineRef="a"*40, candidateRef=c.ECC_COMMIT,
            tasks=[{"task":"task1", "baseline":[True], "candidate":[False]}],
        )
        plan = c.task_discover("pytest", evidence=[evidence])
        self.assertEqual([m.source for m in plan.skills.matches], ["hub"])
        self.assertEqual(plan.skills.withheld[0].regressedTasks, 1)

    def test_discovery_validates_before_network(self):
        with self.assertRaises(ValueError):
            c.task_discover("pytest", ["github"] * 501)
        self.hub.assert_not_called()
        self.ecc.assert_not_called()


    def test_default_does_not_forward_task_and_preserves_origins(self):
        result = c.skill_resolve("pytest private-input")
        self.console.assert_not_called()
        self.hub.assert_called_once_with("skill_list")
        self.ecc.assert_called_once_with()
        self.assertEqual(result.coverage, "complete")
        self.assertEqual([x.source for x in result.matches], ["hub", "ecc"])
        self.assertNotIn("private", result.model_dump_json())
        self.assertIsNone(result.matches[0].external)
        self.assertEqual(result.matches[1].external.path, "skills/python-testing")

    def test_prefer_console_and_collapse_same_source(self):
        self.console.return_value = [("local", "qa", "file_pattern"), ("hub", "python-testing", "keyword_match")]
        result = c.skill_resolve("pytest", useConsole=True)
        self.assertEqual([x.source for x in result.matches], ["local", "hub", "ecc"])
        self.assertEqual(c.skill_resolve("pytest", 1, useConsole=True).matches[0].slug, "qa")

    def test_permission_denied_is_not_an_empty_match(self):
        self.console.side_effect = HTTPError("https://example.invalid", 403, "private", {}, None)
        result = c.skill_resolve("pytest", useConsole=True)
        self.assertEqual(result.coverage, "partial")
        self.assertEqual(result.sources["console"], "denied")
        self.assertEqual(len(result.matches), 2)
        self.assertNotIn("private", result.model_dump_json())

    def test_sources_fail_independently(self):
        self.hub.side_effect = RuntimeError("private")
        result = c.skill_resolve("pytest")
        self.assertEqual(result.matches[0].source, "ecc")
        self.assertEqual(result.coverage, "partial")
        self.ecc.side_effect = ValueError("private")
        self.assertEqual(c.skill_resolve("pytest").coverage, "unavailable")
        self.hub.side_effect = None
        result = c.skill_resolve("pytest")
        self.assertEqual(result.matches[0].source, "hub")
        self.assertEqual(result.coverage, "partial")
        self.assertNotIn("private", result.model_dump_json())

    def test_untrusted_or_truncated_inventory_is_partial(self):
        self.hub.return_value = {**inventory("../bad", "find-skills"), "count": 10}
        result = c.skill_resolve("find-skills")
        self.assertEqual(result.coverage, "partial")
        self.assertEqual([x.slug for x in result.matches], ["find-skills"])

    def test_ecc_regression_does_not_override_an_independent_hub_install(self):
        item = c.SkillEvidence(
            path="skills/python-testing", baselineRef="a"*40, candidateRef=c.ECC_COMMIT,
            tasks=[{"task":"task1", "baseline":[True], "candidate":[False]}],
        )
        result = c.skill_resolve("pytest", evidence=[item])
        self.assertEqual([x.source for x in result.matches], ["hub"])
        self.assertEqual(result.withheld[0].regressedTasks, 1)
        self.ecc.side_effect = OSError()
        self.assertEqual(c.skill_resolve("pytest", evidence=[item]).sources["evidence"], "not_evaluated")


class Transport(unittest.TestCase):
    def setUp(self):
        self.connection = self.enterContext(patch.object(r.hub, "connection", return_value=("https://hub.invalid/mcp", "test-only")))
        self.open = self.enterContext(patch.object(r.u, "build_opener")).return_value.open
        response = self.open.return_value.__enter__.return_value
        response.headers = Message()
        response.headers["Content-Type"] = "application/json"
        self.response = response

    def test_console_contract(self):
        self.response.read.return_value = json.dumps({
            "ok": True, "task": "sensitive", "matches": [
                {"source": "local", "slug": "local:qa", "matchType": "file_pattern", "description": "private"}
            ],
        }).encode()
        self.assertEqual(r.console_matches("qa", 4), [("local", "qa", "file_pattern")])
        req = self.open.call_args.args[0]
        self.assertEqual(req.full_url, "https://hub.invalid/api/skills/resolve")
        self.assertEqual(json.loads(req.data), {"task": "qa", "limit": 4})

    def test_refuse_subpath_and_unsafe_content(self):
        self.connection.return_value = ("https://hub.invalid/tenant/mcp", "test-only")
        with self.assertRaises(ValueError):
            r.console_matches("qa", 4)
        self.open.assert_not_called()
        self.connection.return_value = ("https://hub.invalid/mcp", "test-only")
        for raw in [b"x"*262145, b"{}", b'{"ok":true,"matches":[{"source":"local","slug":"local:../bad","matchType":"file_pattern"}]}']:
            self.response.read.return_value = raw
            with self.assertRaises(ValueError):
                r.console_matches("qa", 4)
