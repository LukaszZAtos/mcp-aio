import json
import tempfile
import time
import unittest
from pathlib import Path

from prune_staging import prune


class Staging(unittest.TestCase):
    def test_only_old_unprotected_pairs(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            temp = root / 'tmp'
            temp.mkdir()
            (root / 'state.json').write_text(json.dumps({'pendingSha': 'b'*40}))
            (root / 'current').symlink_to('versions/' + 'c'*40)
            for sha in ['a'*40, 'b'*40, 'c'*40, 'd'*40, 'other']:
                (temp / (sha+'.tgz')).touch()
                source = temp / (sha+'-src')
                if sha == 'd'*40:
                    source.symlink_to(root)
                else:
                    source.mkdir()
            now = time.time()
            self.assertEqual(prune(root, now, apply=True), 0)
            self.assertEqual(prune(root, now+90000), 1)
            self.assertEqual(len(list(temp.iterdir())), 10)
            self.assertEqual(prune(root, now+90000, apply=True), 1)
            self.assertFalse((temp / ('a'*40+'.tgz')).exists())
            self.assertFalse((temp / ('a'*40+'-src')).exists())
            self.assertEqual(len(list(temp.iterdir())), 8)
