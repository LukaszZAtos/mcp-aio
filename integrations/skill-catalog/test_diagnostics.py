import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

from diagnostics import CATALOG, connection_check


class Diagnostics(unittest.TestCase):
    def setUp(self):
        self.rpc = self.enterContext(patch("hub.rpc"))
        self.tool = self.enterContext(patch("hub.call"))
        self.rpc.return_value = {"tools": [{"name": t} for t in CATALOG]}
        self.sha = "a" * 40

    def test_pagination(self):
        self.rpc.side_effect = [{"tools": [], "nextCursor": "second"}, self.rpc.return_value]
        self.assertEqual(connection_check()["status"], "catalog_available")
        self.rpc.assert_called_with("tools/list", {"cursor": "second"})
        self.rpc.side_effect = None
        self.rpc.return_value = {"tools": [], "nextCursor": "repeat"}
        self.assertEqual(connection_check()["status"], "invalid_response")

    def test_scope_and_invalid_target(self):
        self.assertEqual(connection_check("/app", "short")["status"], "invalid_target")
        self.rpc.assert_not_called()
        result = connection_check("/app", self.sha)
        self.assertEqual(result["missing"], ["env_overview", "git_log"])
        self.assertEqual(result["status"], "missing_tools")
        self.tool.assert_not_called()

    def test_project(self):
        self.rpc.return_value["tools"].extend([{"name": "git_log"}, {"name": "env_overview"}])
        for path, files, head, expected in [
            ("/other", ["private"], self.sha, "workspace_mismatch"),
            ("/app", [], self.sha, "empty_workspace"),
            ("/app", ["private"], "b" * 40, "revision_mismatch"),
            ("/app", ["private"], self.sha, "match"),
        ]:
            self.tool.reset_mock()
            self.tool.side_effect = [
                {"roots": {"workspace": path}, "workspaceTopLevel": files},
                {"isRepo": True, "commits": [{"hash": head}]},
            ]
            report = connection_check("/app", self.sha)
            self.assertEqual(report["project"], expected)
            self.assertNotIn("private", str(report))
            if expected in ("workspace_mismatch", "empty_workspace"):
                self.tool.assert_called_once_with("env_overview")
            else:
                self.tool.assert_called_with("git_log", limit=1)

    def test_redacted_errors(self):
        for code, expected in [(401, "authentication"), (403, "forbidden"), (429, "rate_limit")]:
            self.rpc.side_effect = HTTPError("private", code, "private", {}, None)
            result = connection_check()
            self.assertEqual(result["status"], expected)
            self.assertIsInstance(result["remediation"], str)
            self.assertTrue(len(result["remediation"]) > 0)
            self.assertNotIn("private", str(result))
        self.rpc.side_effect = URLError("private")
        unreachable = connection_check()
        self.assertEqual(unreachable["status"], "unreachable")
        self.assertIsInstance(unreachable["remediation"], str)

    def test_remediation_absent_when_healthy(self):
        result = connection_check()
        self.assertEqual(result["status"], "catalog_available")
        self.assertIsNone(result["remediation"])

    def test_write_gate_is_advisory_and_never_promotes_access(self):
        for gate in ("read_only", "standing", "temporary", "elevation_required", "profile_policy"):
            self.rpc.return_value["_aioWriteGate"] = gate
            self.assertEqual(connection_check()["writeGate"], gate)
        self.rpc.return_value["_aioWriteGate"] = "unexpected private content"
        self.assertEqual(connection_check()["writeGate"], "unknown")
        self.rpc.side_effect = [
            {"tools": [], "nextCursor": "second", "_aioWriteGate": "temporary"},
            {"tools": [], "_aioWriteGate": "elevation_required"},
        ]
        self.assertEqual(connection_check()["writeGate"], "unknown")
        self.tool.assert_not_called()

    def test_header_overrides_payload(self):
        import hub
        with patch("hub.u.build_opener") as opener:
            response = opener.return_value.open.return_value.__enter__.return_value
            response.read.return_value = b'{"id":1,"result":{"tools":[],"_aioWriteGate":"standing"}}'
            for headers, expected in [({}, None), ({"X-MCP-AIO-Write-Gate": "read_only"}, "read_only")]:
                response.headers = headers
                packet = hub.api("test", "https://example.invalid/mcp", {"method": "tools/list", "id": 1})
                self.assertEqual(packet["result"]["_aioWriteGate"], expected)
