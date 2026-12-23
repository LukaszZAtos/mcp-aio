import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from urllib.error import HTTPError

import hub
import presets
import resolver
from presets import mcp_recommend as recommend


class Presets(TestCase):
    def test_inventory(self):
        with patch.object(resolver, "_console_json") as fetch:
            self.assertEqual(recommend("browser").recommendations[0].availability, "unknown")
            result = recommend("GitHub CI i testy w przeglądarce", ["github"])
            self.assertEqual(result.alreadyAvailable, ["github"])
            self.assertEqual([(r.id, r.availability) for r in result.recommendations],
                             [("playwright", "missing")])
            self.assertFalse(recommend("PostgreSQL database", ["postgres"]).recommendations)
            self.assertEqual(recommend("pliki", []).recommendations[0].availability, "missing")
            fetch.assert_not_called()

    def test_filter(self):
        self.assertEqual([m.id for m in recommend("Jira", transport="sse").recommendations], ["jira"])
        self.assertFalse(recommend("Jira", transport="streamable-http").recommendations)
        self.assertFalse(recommend("browser", transport="streamable-http").recommendations)
        self.assertEqual(len(recommend("git", limit=1).recommendations), 1)
        self.assertFalse(recommend("team local").recommendations)
        for kwargs in ({"limit": 11}, {"available": ["github"] * 501}):
            with self.assertRaises(ValueError):
                recommend("git", **kwargs)

    def test_denial(self):
        with patch.object(resolver, "_console_json", side_effect=HTTPError("", 403, "", {}, None)):
            r = recommend("browser", useConsole=True)
            self.assertEqual((r.source, r.console, r.recommendations[0].id),
                             ("bundled", "denied", "playwright"))

    def test_reviewed_fields_only(self):
        rows = [dict(p.model_dump(), command="PRIVATE", requiredSecrets=[
            dict(required=p.requiresCredentials, name="PRIVATE")]) for p in presets.catalog(False)[0]]
        result = dict(ok=True, total=len(rows), items=rows)
        with patch.object(resolver, "_console_json", return_value=result) as fetch:
            r = recommend("github", useConsole=True)
            fetch.assert_called_once_with()
            self.assertEqual(r.console, "ok")
            self.assertNotIn("PRIVATE", r.model_dump_json())
            rows[0]["tags"] = ["PRIVATE"]
            self.assertEqual(recommend("github", useConsole=True).console, "unavailable")
            rows.pop()
            self.assertEqual(recommend("github", useConsole=True).source, "bundled")

    def test_get(self):
        with patch.object(hub, "connection", return_value=("https://example.org/mcp", "dummy")) as key, \
                patch.object(resolver.u, "build_opener") as build:
            response = build.return_value.open.return_value.__enter__.return_value
            response.headers.get_content_type.return_value = "application/json"
            response.read.return_value = b"{}"
            recommend("private task", ["github"], useConsole=True)
            key.assert_called_once_with(console=True)
            req = build.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url, "https://example.org/api/mcp-catalog?limit=100")
            self.assertIsNone(req.data)

    def test_console_key(self):
        with TemporaryDirectory() as d, patch.object(hub, "root", Path(d)):
            for name, value in {"catalog.key": "default", "other": "separate",
                                "connection.json": json.dumps(dict(url="https://example.org/mcp",
                                                                   consoleTokenFile="other"))}.items():
                path = Path(d) / name
                path.write_text(value)
                path.chmod(0o600)
            self.assertEqual(hub.connection()[1], "default")
            self.assertEqual(hub.connection(console=True)[1], "separate")
            (Path(d) / "other").unlink()
            with self.assertRaises(hub.ConfigurationError):
                hub.connection(console=True)

    def test_bilingual_ranking_cases(self):
        cases = {
            "GitLab pull request": {"gitlab"},
            "GitHub merge request": {"github"},
            "GitHub CI": {"github"},
            "GitHub i GitLab pull request": {"github", "gitlab"},
            "wyszukaj błędy w Sentry": {"sentry"},
            "wyszukaj w sieci": {"brave-search"},
            "semantic search": {"exa-search"},
            "testy przeglądarkowe": {"playwright"},
            "PostgreSQL schema": {"postgres"},
            "Slack notifications": {"slack"},
            "API reference": {"context7"},
            "GitHub issues and Jira tickets": {"jira", "github"},
            "unrelated cooking recipe": set(),
        }
        for task, expected in cases.items():
            with self.subTest(task=task):
                self.assertEqual({m.id for m in recommend(task).recommendations}, expected)

    def test_scoped_visibility(self):
        pages = [
            {"tools": [{"name": "bridge_github_team_read", "title": "[GitHub Team] read"},
                       {"name": "bridge_gitlab_read", "title": "[GitHub] read"}],
             "nextCursor": "opaque+1"},
            {"tools": [{"name": "bridge_postgresql_read", "title": "[PostgreSQL] read"},
                       {"name": "bridge_github_issues", "title": "[GitHub] issues"},
                       {"name": "bridge_slack_private", "title": "[Slack] private"}]},
        ]
        with patch.object(hub, "rpc", side_effect=pages) as rpc:
            report = recommend("GitHub GitLab PostgreSQL", inspectProfile=True)
            self.assertEqual(report.profile, "ok")
            self.assertEqual(report.visibleHints, ["github", "postgres"])
            self.assertFalse(report.inventoryProvided)
            self.assertEqual({m.availability for m in report.recommendations}, {"unknown"})
            self.assertEqual(len(report.recommendations), 3)
            self.assertNotIn("private", report.model_dump_json())
            self.assertEqual([x.args for x in rpc.call_args_list],
                             [("tools/list", {}), ("tools/list", {"cursor": "opaque+1"})])

    def test_partial_pages_are_discarded(self):
        page = {"tools": [{"name": "bridge_github_read", "title": "[GitHub] read"}],
                "nextCursor": "again"}
        with patch.object(hub, "rpc", return_value=page):
            result = recommend("github", inspectProfile=True)
            self.assertEqual(result.profile, "unavailable")
            self.assertEqual(result.visibleHints, [])
            self.assertEqual(result.recommendations[0].availability, "unknown")

    def test_visibility_is_opt_in(self):
        with patch.object(hub, "rpc", side_effect=OSError("private")) as rpc:
            self.assertEqual(recommend("jira").profile, "disabled")
            rpc.assert_not_called()
            self.assertEqual(recommend("jira", inspectProfile=True).profile, "unavailable")
            with self.assertRaises(ValueError):
                recommend("jira", [], inspectProfile=True)
            rpc.assert_called_once()

    def test_denial_and_display_names(self):
        with patch.object(hub, "rpc", side_effect=HTTPError("", 403, "", {}, None)):
            self.assertEqual(recommend("jira", inspectProfile=True).profile, "denied")
        with patch.object(hub, "rpc", return_value={"tools": [
            {"name": "bridge_jira_atlassian_read", "title": "[Jira (Atlassian)] read"},
            {"name": "bridge_exa_search_find", "title": "[Exa Search] find"},
        ]}):
            report = recommend("Jira and semantic search", inspectProfile=True)
            self.assertEqual(report.visibleHints, ["exa-search", "jira"])
