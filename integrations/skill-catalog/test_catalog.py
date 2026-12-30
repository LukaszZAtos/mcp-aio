import concurrent.futures
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import catalog as c

REAL_DOWNLOAD = c.download

SHA = "a" * 40
REPO = "example/demo"


def blob(path, data):
    return {
        "path": path,
        "type": "blob",
        "mode": "100644",
        "size": len(data),
        "sha": hashlib.sha1(
            b"blob " + str(len(data)).encode() + b"\0" + data
        ).hexdigest(),
    }


class TestCatalog(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name)
        self.files = {"demo/SKILL.md": b"guide", "demo/scripts/foo [v1] #1.py": b"data"}
        self.tree = [blob(k, v) for k, v in self.files.items()]
        self.get = self.enterContext(
            patch.object(c, "download", side_effect=self.download)
        )
        self.enterContext(patch.object(c, "root", self.root))

    def download(self, url, limit):
        from urllib.parse import unquote

        if "/commits/" in url:
            return json.dumps({"sha": SHA})
        if "/git/trees/" in url:
            return json.dumps({"tree": self.tree})
        return self.files[unquote(url.split(SHA + "/")[1])]

    def bundle(self):
        return c.skill_bundle(REPO, "demo", SHA)

    def test_offline_file_review(self):
        self.bundle()
        self.get.reset_mock()
        result = c.skill_inspect(REPO, "demo", SHA, limit=2)
        self.assertEqual((result["text"], result["nextOffset"]), ("gu", 2))
        self.assertEqual(c.skill_inspect(REPO, "demo", SHA, offset=2)["text"], "ide")
        self.assertEqual(c.skill_inspect(REPO, "demo", SHA, file="")["total"], 2)
        self.get.assert_not_called()

    def test_unlisted_file(self):
        self.bundle()
        for name in ("../catalog.key", "missing.txt"):
            with self.assertRaises(ValueError):
                c.skill_inspect(REPO, "demo", SHA, file=name)

    def test_receipt_recovery(self):
        r = self.bundle()
        next((self.root / "receipts").glob("*.json")).unlink()
        self.assertTrue(self.bundle()["cached"])
        self.assertEqual(c.skill_inspect(REPO, "demo", SHA)["text"], "guide")
        self.assertTrue(Path(r["cache"]).is_dir())

    def test_missing_cache_is_counted(self):
        r = self.bundle()
        Path(r["cache"]).rename(self.root / "moved")
        self.assertEqual(c.skill_cached()["invalid"], 1)
        self.assertFalse(self.bundle()["cached"])
        self.assertEqual(c.skill_cached()["invalid"], 0)

    def test_bad_receipt(self):
        self.bundle()
        p = next((self.root / "receipts").glob("*.json"))
        p.write_text("{}")
        self.assertEqual(c.skill_cached()["invalid"], 1)
        with self.assertRaises(ValueError):
            self.bundle()

    def test_retry_after_interruption(self):
        self.get.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            self.bundle()
        self.get.side_effect = self.download
        self.assertFalse(self.bundle()["cached"])

    def test_refresh_warnings(self):
        with patch.object(
            c,
            "checked",
            return_value={
                "entries": [{"name": "first"}],
                "count": 63,
                "refreshFailed": True,
            },
        ):
            r = c.skill_search("test", "sample", True)
            self.assertEqual(r["stale"], ["sample"])
            self.assertEqual(r["truncated"]["sample"]["total"], 63)

    def test_lookup_failure_stops_import(self):
        with (
            patch.object(c, "browse", return_value=[{"name": "x", "path": "one"}]),
            patch.object(c, "checked", side_effect=ValueError("offline")) as req,
        ):
            with self.assertRaises(ValueError):
                c.skill_import("s", "x", "one", "x")
            req.assert_called_once_with("skill_read", name="x")

    def test_oversize_lookup_stops_import(self):
        with (
            patch.object(c, "browse", return_value=[{"name": "x", "path": "one"}]),
            patch.object(c, "checked", return_value={"trimmed": True}) as req,
        ):
            with self.assertRaises(ValueError):
                c.skill_import("s", "x", "one", "x")
            req.assert_called_once_with("skill_read", name="x")

    def test_offline(self):
        r = self.bundle()
        self.get.reset_mock()
        self.assertTrue(self.bundle()["cached"])
        self.assertEqual(len(c.skill_cached()["receipts"]), 1)
        self.get.assert_not_called()
        self.assertFalse((Path(r["cache"]) / "SKILL.md").stat().st_mode & 0o111)

    def test_added(self):
        (Path(self.bundle()["cache"]) / "extra").write_bytes(b"unexpected")
        with self.assertRaises(ValueError):
            self.bundle()

    def test_changed(self):
        (Path(self.bundle()["cache"]) / "SKILL.md").write_bytes(b"other")
        with self.assertRaises(ValueError):
            self.bundle()

    def test_removed(self):
        (Path(self.bundle()["cache"]) / "SKILL.md").unlink()
        with self.assertRaises(ValueError):
            self.bundle()

    def test_symlink(self):
        (Path(self.bundle()["cache"]) / "linked").symlink_to(self.root)
        with self.assertRaises(ValueError):
            self.bundle()

    def test_parallel(self):
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            got = list(pool.map(lambda _: self.bundle(), range(4)))
        self.assertEqual(sum(not x["cached"] for x in got), 1)

    def test_incomplete(self):
        self.files["demo/SKILL.md"] = b"bad"
        with self.assertRaises(ValueError):
            self.bundle()
        self.assertEqual(list((self.root / "bundles").iterdir()), [])

    def test_invalid(self):
        for path in ["..", "demo/../bad", "/root", "a//b", "a/.git/x", "a\\b"]:
            with self.assertRaises(ValueError):
                c.skill_bundle(REPO, path)
        self.get.assert_not_called()

    def test_url(self):
        for url in [
            "https://other.invalid/example/demo/tree/main/demo",
            "https://github.com/example/demo/blob/main/bad",
            "http://github.com/example/demo/tree/main/demo",
            "https://github.com/example/demo/tree/main/demo#fragment",
            "https://github.com/example/demo/tree/main/demo?x=1",
            "https://user:pw@github.com/example/demo/tree/main/demo",
            "https://github.com:443/example/demo/tree/main/demo",
            "https://[::1",
        ]:
            with self.assertRaises(ValueError):
                c.skill_from_url(url)
        self.assertEqual(
            c.skill_from_url("https://github.com/example/demo/blob/main/demo/SKILL.md")[
                "path"
            ],
            "demo",
        )

    def test_ref_and_download_inputs(self):
        for ref in ["", "-x", ".hidden", "a..b", "a//b", "main/", "main.lock", "a@{x"]:
            with self.assertRaises(ValueError):
                c.valid_ref(ref)
        for ref in ["main", "HEAD", "feature/x", "v1.2.3"]:
            self.assertEqual(c.valid_ref(ref), None)
        for url in [
            "file:///etc/passwd",
            "http://api.github.com/repos/a/b",
            "https://evil.invalid/a/b",
            "https://user:pw@api.github.com/repos/a/b",
            "https://api.github.com/repos/a/b#frag",
        ]:
            with self.assertRaises(ValueError):
                REAL_DOWNLOAD(url, 100)
        for limit in (0, -1, 21 * 1024 * 1024, "100"):
            with self.assertRaises(ValueError):
                REAL_DOWNLOAD("https://api.github.com/repos/a/b", limit)

    def test_catalogs(self):
        def browse(s, q, r):
            if s == "9":
                raise ValueError("unavailable")
            return [{"name": str(i)} for i in range(19)]

        with (
            patch.object(
                c, "sources", return_value=[{"id": str(i)} for i in range(15)]
            ),
            patch.object(c, "browse", side_effect=browse),
        ):
            result = c.skill_search("test")
            self.assertIn("14", result["matches"])
            self.assertEqual(result["unavailable"], ["9"])
            self.assertEqual(result["nextOffsets"]["14"], 10)
            self.assertEqual(
                c.skill_search("test", "14", offset=10)["matches"]["14"][0]["name"],
                "10",
            )

    def test_no_overwrite(self):
        with (
            patch.object(c, "browse", return_value=[{"name": "one", "path": "exact"}]),
            patch.object(
                c,
                "checked",
                side_effect=[c.SkillMissing(), {"imported": {"name": "one"}}],
            ) as send,
        ):
            with self.assertRaises(ValueError):
                c.skill_import("source", "one", "wrong", "one")
            send.assert_not_called()
            c.skill_import("source", "one", "exact", "one")
            self.assertIs(send.call_args.kwargs["overwrite"], False)

    def test_limits(self):
        for update in (
            {"mode": "120000"},
            {"size": 21000000},
            {"type": "commit"},
            {"path": "demo/../bad"},
        ):
            self.tree = [
                blob("demo/SKILL.md", b"guide"),
                dict(blob("demo/other", b"ok"), **update),
            ]
            with self.assertRaises(ValueError):
                self.bundle()


class TestHub(unittest.TestCase):
    def test_events(self):
        from hub import parse_response

        packet = b': keepalive\r\n\r\nevent: message\r\ndata: {"id":1,\r\ndata: "result":{}}\r\n\r\ndata: {"method":"notice"}\r\n\r\n'
        self.assertEqual(parse_response(packet, 1)["result"], {})

    def test_wrong_response(self):
        from hub import parse_response

        with self.assertRaises(ValueError):
            parse_response(b'{"id":2,"result":{}}', 1)


class TestRepository(unittest.TestCase):
    def test_browse(self):
        reply = {"repo": "r", "commit": "c", "count": 1, "entries": [{"name": "one"}]}
        with patch.object(c, "checked", return_value=reply) as send:
            found = c.repo_browse("https://codeberg.org/a/b", " pdf ", "main", "skills")
            self.assertEqual(found["skills"][0]["name"], "one")
            send.assert_called_once_with(
                "skill_browse",
                repo="https://codeberg.org/a/b",
                ref="main",
                path="skills",
                query="pdf",
            )

    def test_import_never_overwrites(self):
        reply = {"installed": [], "unchanged": [], "skipped": [{"name": "one"}]}
        with patch.object(c, "checked", return_value=reply) as send:
            self.assertEqual(c.repo_import("a/b", "one")["skipped"][0]["name"], "one")
            send.assert_called_with(
                "skill_import", repo="a/b", overwrite=False, name="one"
            )
            c.repo_import("a/b", all=True)
            send.assert_called_with("skill_import", repo="a/b", overwrite=False, all=True)

    def test_refuses_unsafe_input(self):
        with patch.object(c, "checked") as send:
            for repo in (
                "http://example.com/a/b",
                "https://user:pw@example.com/a/b",
                "https://example.com/a/b?token=x",
                "file:///etc",
                "a/..",
                "--upload-pack=x",
            ):
                with self.assertRaises(ValueError):
                    c.repo_browse(repo)
            for args in ({}, {"name": "one", "all": True}, {"name": "x", "path": "../a"}):
                with self.assertRaises(ValueError):
                    c.repo_import("a/b", **args)
            send.assert_not_called()

    def test_missing_receipt(self):
        with patch.object(c, "checked", return_value={}):
            with self.assertRaises(ValueError):
                c.repo_import("a/b", "one")


class TestSourceIdentity(unittest.TestCase):
    def test_different_publisher(self):
        with (
            patch.object(
                c,
                "browse",
                return_value=[
                    {"name": "one", "path": "exact", "url": "https://example.com/one"}
                ],
            ),
            patch.object(
                c,
                "checked",
                return_value={
                    "skill": {
                        "name": "one",
                        "source": "same",
                        "sourceUrl": "https://example.org/one",
                    }
                },
            ) as request,
        ):
            with self.assertRaises(ValueError):
                c.skill_import("same", "one", "exact", "one")
            request.assert_called_once_with("skill_read", name="one")


class CatalogMirrors(unittest.TestCase):
    @staticmethod
    def entry(ref="main", repo="example/demo", path="skills/pdf"):
        return {
            "name": "pdf",
            "path": path,
            "url": f"https://raw.githubusercontent.com/{repo}/{ref}/{path}/SKILL.md",
        }

    def test_exact_identity_only(self):
        rows = {
            "first": [self.entry()],
            "second": [
                self.entry(repo="Example/Demo"),
                self.entry(repo="other/demo"),
                self.entry(path="skills/PDF"),
                self.entry(ref="v2"),
                dict(self.entry(), path="different"),
                dict(self.entry(), url=""),
            ],
        }
        with patch.object(c, "download") as download:
            stats = c.merge_matches(rows, [], False)
            download.assert_not_called()
        self.assertEqual(stats["merged"], 1)
        self.assertEqual(len(rows["second"]), 5)
        self.assertEqual(rows["first"][0]["mirrors"][0]["sourceId"], "second")

    def test_resolved_mirror_preserves_selection_and_pagination(self):
        def browse(sid, query, refresh):
            first = (
                dict(self.entry("HEAD"), path="example/demo/pdf")
                if sid == "skills-sh"
                else self.entry()
            )
            return [first, self.entry("v2")]

        with (
            patch.object(
                c, "sources", return_value=[{"id": "skills-sh"}, {"id": "direct"}]
            ),
            patch.object(c, "browse", side_effect=browse),
            patch.object(c, "download", return_value=json.dumps({"sha": SHA})),
        ):
            result = c.skill_search("pdf", limit=1, verifyRefs=True)
        self.assertEqual(result["matches"]["skills-sh"], [])
        match = result["matches"]["direct"][0]
        self.assertEqual(match["path"], "skills/pdf")
        self.assertEqual(match["resolvedCommit"], SHA)
        self.assertEqual(match["mirrors"][0]["path"], "example/demo/pdf")
        self.assertEqual(result["nextOffsets"], {"direct": 1, "skills-sh": 1})
        self.assertEqual(result["returnedByHub"], {"direct": 2, "skills-sh": 2})

    def test_different_revisions_and_outages(self):
        for other in (
            TimeoutError(),
            b"invalid",
            b'{"sha":"short"}',
            json.dumps({"sha": "b" * 40}),
        ):
            rows = {"one": [self.entry(SHA)], "two": [self.entry("other")]}
            with patch.object(c, "download", side_effect=[other]):
                stats = c.merge_matches(rows, [], True)
            self.assertEqual(stats["merged"], 0)
            self.assertEqual(stats["unresolved"], int(not isinstance(other, str)))

    def test_fresh_mirror_wins_and_requests_are_bounded(self):
        rows = {"old": [self.entry()], "new": [self.entry()]}
        c.merge_matches(rows, ["old"], False)
        self.assertEqual(rows["old"], [])
        self.assertEqual(rows["new"][0]["mirrors"][0]["sourceId"], "old")
        rows = {"source": [self.entry(f"v{i}") for i in range(12)]}
        with patch.object(c, "download", side_effect=TimeoutError()) as get:
            stats = c.merge_matches(rows, [], True)
        self.assertEqual(get.call_count, 6)
        self.assertEqual(stats["unresolved"], 12)
        self.assertEqual(len(rows["source"]), 12)

    def test_version_key_collisions_and_partial_coverage(self):
        def browse(sid, query, refresh):
            if sid == "broken":
                raise ValueError("Source timeout")
            return [
                {
                    "name": "deploy",
                    "path": f"skills/{sid}/deploy",
                    "description": "Deploy helper",
                    "url": f"https://raw.githubusercontent.com/{sid}/repo/main/skills/{sid}/deploy/SKILL.md",
                }
            ]

        with (
            patch.object(
                c,
                "sources",
                return_value=[{"id": "pub-a"}, {"id": "pub-b"}, {"id": "broken"}],
            ),
            patch.object(c, "browse", side_effect=browse),
        ):
            res = c.skill_search("deploy")
        self.assertEqual(res["coverage"], "partial")
        self.assertEqual(res["unavailable"], ["broken"])
        self.assertIn("versionKey", res["matches"]["pub-a"][0])
        self.assertIn("github:pub-a/repo:", res["matches"]["pub-a"][0]["versionKey"])
        self.assertEqual(len(res["nameCollisions"]), 1)
        self.assertEqual(res["nameCollisions"][0]["name"], "deploy")
        self.assertEqual(res["nameCollisions"][0]["sources"], ["pub-a", "pub-b"])

    def test_metadata_filters_before_pagination(self):
        rows = [
            {"name": "other", "license": "Apache-2.0", "language": "pl", "publisher": "example"},
            {"name": "first", "license": "MIT", "language": "pl", "publisher": "example"},
            {"name": "wrong-language", "license": "MIT", "language": "en", "publisher": "example"},
            {"name": "second", "license": "MIT", "language": "pl", "publisher": "example"},
        ]
        options = dict(sourceId="demo", license="mit", language="PL", publisher="Example", limit=1)
        with patch.object(c, "browse", return_value=rows):
            first = c.skill_search("test", **options)
            self.assertEqual(first["matches"]["demo"][0]["name"], "first")
            self.assertEqual(first["returnedByHub"]["demo"], 4)
            last = c.skill_search("test", offset=first["nextOffsets"]["demo"], **options)
            self.assertEqual(last["matches"]["demo"][0]["name"], "second")
            self.assertEqual(last["nextOffsets"], {})

    def test_incomplete_or_stale_pages_are_partial(self):
        for result in [{"count": 5}, {"refreshFailed": True}]:
            rows = c.Entries({"entries": [], **result})
            with patch.object(c, "browse", return_value=rows):
                self.assertEqual(c.skill_search("test", sourceId="demo")["coverage"], "partial")
