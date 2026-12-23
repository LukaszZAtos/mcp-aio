"""Portable configuration and a real stdio handshake without live credentials."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

import hub


class Configuration(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name)
        self.enterContext(patch.object(hub, "root", home))
        self.config = home / "connection.json"
        self.key = home / "catalog.key"
        self.key.write_text("test-only\n")
        self.key.chmod(0o600)
        self.config.write_text(json.dumps({"url": "https://example.invalid/mcp"}))
        self.config.chmod(0o600)

    def test_scoped_config(self):
        self.assertEqual(hub.connection(), ("https://example.invalid/mcp", "test-only"))

    def test_private_files(self):
        for path in (self.config, self.key):
            path.chmod(0o644)
            with self.assertRaises(hub.ConfigurationError):
                hub.connection()
            path.chmod(0o600)

    def test_reject_unsafe_endpoint(self):
        for url in (
            "http://example.invalid/mcp",
            "https://name@example.invalid/mcp",
            "https://example.invalid/mcp?q=1",
        ):
            self.config.write_text(json.dumps({"url": url}))
            with self.assertRaises(hub.ConfigurationError):
                hub.connection()

    def test_missing_secret(self):
        self.key.unlink()
        with self.assertRaises(hub.ConfigurationError):
            hub.connection()


class Adapter(unittest.IsolatedAsyncioTestCase):
    async def test_stdio_without_hub(self):
        with tempfile.TemporaryDirectory() as home:
            settings = StdioServerParameters(
                command=str(Path(__file__).with_name("start").resolve()),
                env={"MCP_AIO_SKILLS_HOME": home},
            )
            async with (
                stdio_client(settings) as (read, write),
                ClientSession(read, write) as client,
            ):
                await client.initialize()
                self.assertEqual(
                    {t.name for t in (await client.list_tools()).tools},
                    {
                        "connection_check",
                        "source_list",
                        "source_add",
                        "skill_search",
                        "skill_import",
                        "repo_browse",
                        "repo_import",
                        "skill_read",
                        "skill_bundle",
                        "skill_cached",
                        "skill_inspect",
                        "skill_from_url",
                        "ecc_search",
                        "skill_reliability",
                        "skill_compare",
                        "skill_recommend",
                        "skill_resolve",
                        "mcp_recommend",
                        "task_discover",
                        "verification_review",
                        "verification_plan",
                        "verification_report",
                        "skill_improvement",
                        "skill_outcomes",
                        "skill_learning_clear",
                        "skill_guidance",
                        "skill_guidance_history",
                    },
                )
                discovery = next(t for t in (await client.list_tools()).tools if t.name == "task_discover")
                self.assertEqual(set(discovery.outputSchema["required"]), {"skills", "servers"})
                self.assertTrue(discovery.annotations.readOnlyHint)
                self.assertFalse((await client.call_tool("skill_cached", {})).isError)
                self.assertTrue((await client.call_tool("source_list", {})).isError)
                scores = await client.call_tool(
                    "skill_reliability", {"trials": [[True, False, True]], "k": 2}
                )
                self.assertFalse(scores.isError)
                self.assertEqual(scores.structuredContent["passAtK"], 1)
                self.assertAlmostEqual(scores.structuredContent["passAllK"], 1 / 3)
                invalid = await client.call_tool("skill_reliability", {"trials": [[1]]})
                self.assertTrue(invalid.isError)
                sha = "a" * 40
                result = await client.call_tool("verification_review", {
                    "revision": sha, "required": ["tests", "build"],
                    "results": [{"name": "tests", "revision": sha, "status": "passed"}],
                })
                self.assertFalse(result.isError)
                self.assertFalse(result.structuredContent["ready"])
                self.assertEqual(result.structuredContent["missing"], ["build"])
                comparison = await client.call_tool("skill_compare", {
                    "baselineRef": sha, "candidateRef": "b" * 40,
                    "tasks": [{"task": "test", "baseline": [True], "candidate": [False]}],
                })
                self.assertFalse(comparison.isError)
                self.assertEqual(comparison.structuredContent["regressed"], ["test"])
                for revision in ["main", "abc", "", "a" * 41]:
                    invalid = await client.call_tool("verification_review", {
                        "revision": revision, "required": ["tests"], "results": []
                    })
                    self.assertTrue(invalid.isError)
                for payload in [
                    {"task": ""},
                    {"task": "pytest", "limit": 11},
                    {"task": "pytest", "evidence": [{"path": "invalid"}]},
                ]:
                    self.assertTrue((await client.call_tool("skill_recommend", payload)).isError)
