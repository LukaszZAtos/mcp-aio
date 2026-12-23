import concurrent.futures
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import catalog as c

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
        ]:
            with self.assertRaises(ValueError):
                c.skill_from_url(url)
        self.assertEqual(
            c.skill_from_url("https://github.com/example/demo/blob/main/demo/SKILL.md")[
                "path"
            ],
            "demo",
        )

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
