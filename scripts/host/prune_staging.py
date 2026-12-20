"""Remove abandoned updater pairs before the single host supervisor starts."""
import json
import re
import shutil
import stat
import time
from pathlib import Path


def prune(root, now, *, apply=False):
    state = json.loads((root / 'state.json').read_text())
    protected = {value for key, value in state.items() if key.endswith('Sha')}
    protected.add((root / 'current').resolve().name)
    temp = root / 'tmp'
    if temp.is_symlink() or not temp.is_dir() or not shutil.rmtree.avoids_symlink_attacks:
        return 0
    count = 0
    for archive in temp.glob('*.tgz'):
        sha = archive.stem
        if not re.fullmatch('[a-f0-9]{40}', sha) or sha in protected:
            continue
        source = temp / (sha + '-src')
        try:
            tar, tree = archive.lstat(), source.lstat()
        except FileNotFoundError:
            continue
        if not stat.S_ISREG(tar.st_mode) or not stat.S_ISDIR(tree.st_mode):
            continue
        if max(tar.st_mtime, tree.st_mtime) >= now - 86400:
            continue
        if apply:
            shutil.rmtree(source)
            archive.unlink()
        count += 1
    return count


if __name__ == '__main__':
    import sys
    apply = sys.argv[1:] == ['--apply']
    root = Path('/var/lib/mcp-aio-updates')
    if (root / 'state.json').is_file():
        print('Updater staging pairs', 'removed' if apply else 'eligible', prune(root, time.time(), apply=apply))
