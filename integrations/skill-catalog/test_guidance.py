import os
import subprocess
import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

import guidance as g

HERE = Path(__file__).parent.resolve()
SCOPE = g.Scope(project="demo", skill="qa", revision="a" * 40)


class Guidance(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(g.hub, "root", self.home))
        self.enterContext(patch.dict(os.environ, {"MCP_AIO_LEARNING_PROJECT": "demo"}))

    def test_reads_have_no_side_effects_and_project_binding_is_required(self):
        self.assertEqual(g.read(SCOPE).versions, [])
        self.assertEqual(list(self.home.iterdir()), [])
        for project in ("", "other"):
            with patch.dict(os.environ, {"MCP_AIO_LEARNING_PROJECT": project}):
                with self.assertRaises(ValueError):
                    g.read(SCOPE)
                with self.assertRaises(ValueError):
                    g.update(SCOPE, 0, category="regression")
        self.assertEqual(list(self.home.iterdir()), [])

    def test_replay_restore_and_revision_isolation(self):
        self.assertEqual(g.update(SCOPE, 0, category="regression"), 1)
        self.assertEqual(g.update(SCOPE, 1, category="regression"), 1)
        self.assertEqual(g.update(SCOPE, 1, category="missing_check"), 2)
        self.assertEqual(g.update(SCOPE, 2, restore=1), 3)
        self.assertEqual(g.update(SCOPE, 3, restore=0), 4)
        self.assertEqual(g.update(SCOPE, 4, restore=2), 5)
        rows = g.read(SCOPE).versions
        self.assertEqual(rows[2].guidance, rows[0].guidance)
        self.assertEqual(rows[3].guidance, {})
        self.assertEqual(rows[4].guidance, rows[1].guidance)
        self.assertEqual(rows[4].restoredFrom, 2)
        for changes in ({"revision": "b" * 40}, {"skill": "other"}):
            self.assertFalse(g.read(SCOPE.model_copy(update=changes)).versions)
        with patch.dict(os.environ, {"MCP_AIO_LEARNING_PROJECT": "other"}):
            self.assertFalse(g.read(SCOPE.model_copy(update={"project": "other"})).versions)

    def test_no_lost_updates(self):
        def approve(category):
            try:
                return g.update(SCOPE, 0, category=category)
            except ValueError as exc:
                self.assertIn("Version changed", str(exc))
                return 0
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(approve, ["regression", "wrong_scope"])), [0, 1])
        self.assertEqual(len(g.read(SCOPE).versions), 1)

    def test_failed_or_invalid_write_preserves_previous_version(self):
        g.update(SCOPE, 0, category="regression")
        path = g.location(SCOPE)
        original = path.read_bytes()
        for args in ({"restore": 2}, {"restore": -1}, {"category": "raw text"}):
            with self.assertRaises(ValueError):
                g.update(SCOPE, 1, **args)
        with patch.object(g.os, "replace", side_effect=OSError("disk")):
            with self.assertRaises(OSError):
                g.update(SCOPE, 1, restore=0)
        self.assertEqual(path.read_bytes(), original)
        self.assertEqual(list(path.parent.iterdir()), [path])

    def test_tampering_and_unsafe_storage(self):
        g.update(SCOPE, 0, category="regression")
        path = g.location(SCOPE)
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        content = path.read_text()
        for changed in (
            "bad json", content.replace("demo", "other"),
            content.replace(g.SUGGESTIONS["regression"], "unexpected text"),
            content.replace('"version":1', '"version":3'),
        ):
            path.write_text(changed)
            with self.assertRaises(ValueError):
                g.read(SCOPE)
        path.write_text(content)
        path.chmod(0o644)
        with self.assertRaises(ValueError):
            g.read(SCOPE)
        target = path.rename(self.home / "other.json")
        target.chmod(0o600)
        path.symlink_to(target)
        with self.assertRaises(ValueError):
            g.update(SCOPE, 1, restore=0)

    def test_public_home_is_refused(self):
        self.home.chmod(0o755)
        with self.assertRaises(ValueError):
            g.read(SCOPE)

    def test_missing_home_reads_empty_and_creates_on_update(self):
        fresh = self.home / "missing-root"
        with patch.object(g.hub, "root", fresh):
            self.assertEqual(g.read(SCOPE).versions, [])
            self.assertEqual(g.update(SCOPE, 0, category="regression"), 1)
            self.assertEqual(len(g.read(SCOPE).versions), 1)
            self.assertEqual(fresh.stat().st_mode & 0o777, 0o700)


class AcrossProcesses(unittest.IsolatedAsyncioTestCase):
    async def test_cli_writes_and_stdio_only_reads(self):
        with tempfile.TemporaryDirectory() as home:
            env = {"MCP_AIO_SKILLS_HOME": home, "MCP_AIO_LEARNING_PROJECT": "demo"}
            scope = SCOPE.model_dump()
            cmd = [str(HERE / "review-guidance"), "demo", "qa", SCOPE.revision]
            initial = subprocess.run(cmd, env={**os.environ, **env}, check=True, capture_output=True)
            data = json.loads(initial.stdout)
            self.assertEqual(data["current"], 0)
            self.assertEqual(data["available"], g.SUGGESTIONS)
            self.assertEqual(os.listdir(home), [])
            settings = StdioServerParameters(command=str(HERE / "start"), env=env)
            for i in range(12):
                gscope = g.Scope(**scope)
                with patch.dict(os.environ, env), patch.object(g.hub, "root", Path(home)):
                    g.update(gscope, i, **({"restore": 0} if i % 2 else {"category": "regression"}))
            for expected in [12, 13]:
                async with (
                    stdio_client(settings) as (read, write),
                    ClientSession(read, write) as client,
                ):
                    await client.initialize()
                    tools = {t.name for t in (await client.list_tools()).tools}
                    self.assertFalse({"skill_approve", "skill_restore"} & tools)
                    report = await client.call_tool("skill_guidance", scope)
                    self.assertEqual(report.structuredContent["version"], expected)
                    self.assertEqual(bool(report.structuredContent["guidance"]), expected == 13)
                    page = (await client.call_tool("skill_guidance_history", scope)).structuredContent
                    more = (await client.call_tool("skill_guidance_history", dict(scope, before=page["nextBefore"]))).structuredContent
                    self.assertIsNone(more["nextBefore"])
                    self.assertEqual([x["version"] for x in page["versions"] + more["versions"]], list(range(expected, 0, -1)))
                    outside = await client.call_tool("skill_guidance", dict(scope, project="other"))
                    self.assertTrue(outside.isError)
                if expected == 12:
                    subprocess.run(cmd + ["--expect", "12", "--approve", "wrong_scope"], env={**os.environ, **env}, check=True, capture_output=True)
            subprocess.run(cmd + ["--expect", "13", "--restore", "0"], env={**os.environ, **env}, check=True, capture_output=True)
            with patch.dict(os.environ, env), patch.object(g.hub, "root", Path(home)):
                self.assertFalse(g.read(SCOPE).versions[-1].guidance)
