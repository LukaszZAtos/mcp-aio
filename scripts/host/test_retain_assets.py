import json
from pathlib import Path
import tempfile
import time
import unittest

from retain_assets import publish, WEEK


class Retention(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.public = self.root / 'public'
        self.public.mkdir()
        sha = 'a' * 40
        self.state = self.root / 'state.json'
        self.state.write_text(json.dumps(dict(currentSha=sha, lastSuccessSha=sha)))
        self.src = self.root / 'versions' / sha / 'console/dist/assets'
        self.src.mkdir(parents=True)
        self.entry = self.src / 'index-12345678.js'
        self.entry.write_text('one')
        self.now = time.time() + 1

    def test_rollover(self):
        (self.src / 'hidden.js.map').write_text('private')
        publish(self.root, self.public, self.now)
        old = self.public / self.entry.name
        self.assertEqual(list(self.public.glob("*.*js*")), [old])
        self.entry.rename(self.src / 'index-abcdefgh.js')
        publish(self.root, self.public, self.now + 100)
        self.assertTrue(old.exists())
        publish(self.root, self.public, self.now + WEEK + 101)
        self.assertFalse(old.exists())
        self.assertEqual((self.public / 'index-abcdefgh.js').read_text(), 'one')

    def test_fail_closed(self):
        publish(self.root, self.public, self.now)
        self.entry.write_text('two')
        with self.assertRaises(ValueError):
            publish(self.root, self.public, self.now + WEEK * 2)
        self.entry.unlink()
        self.entry.symlink_to(self.state)
        with self.assertRaises(OSError):
            publish(self.root, self.public, self.now)
        self.assertEqual((self.public / self.entry.name).read_text(), 'one')

    def test_unconfirmed(self):
        self.state.write_text(json.dumps(dict(currentSha='a'*40, lastSuccessSha='b'*40)))
        with self.assertRaises(ValueError):
            publish(self.root, self.public, self.now)
        self.assertFalse(list(self.public.iterdir()))

    def test_rollback_resets_retirement(self):
        old = self.public / self.entry.name
        old.write_text('one')
        alternate = self.src / 'index-abcdefgh.js'
        self.entry.rename(alternate)
        publish(self.root, self.public, self.now)
        alternate.rename(self.entry)
        publish(self.root, self.public, self.now + 1)
        self.entry.rename(alternate)
        publish(self.root, self.public, self.now + WEEK + 2)
        self.assertTrue(old.exists())
