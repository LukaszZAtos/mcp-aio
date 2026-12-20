"""Publish verified release chunks to a root-owned Caddy directory on Linux."""
import json
import os
from pathlib import Path
import re
import stat
import tempfile
import time
from contextlib import ExitStack

CHUNK = re.compile(r'[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.(js|css)')
WEEK = 7 * 86400


def read_file(directory, name, limit):
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open(name, flags, dir_fd=directory), 'rb') as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError('Expected single-link regular file')
        data = stream.read(limit + 1)
        if not 0 < len(data) <= limit:
            raise ValueError('Invalid file size')
        return data


def publish(updates, public, now):
    # Pin every component, including the version, across concurrent cleanup.
    with ExitStack() as stack:
        def directory(name, parent=None):
            fd = os.open(name, os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
            stack.callback(os.close, fd)
            return fd

        root = directory(updates)
        state = json.loads(read_file(root, 'state.json', 65536))
        sha = state['currentSha']
        if not re.fullmatch('[a-f0-9]{40}', sha) or sha != state['lastSuccessSha']:
            raise ValueError('No confirmed release')
        source = root
        for part in ('versions', sha, 'console', 'dist', 'assets'):
            source = directory(part, source)
        chunks = {}
        remaining = 64 << 20
        for name in os.listdir(source):
            if CHUNK.fullmatch(name):
                data = read_file(source, name, min(remaining, 16 << 20))
                remaining -= len(data)
                target = public / name
                if target.exists() and target.read_bytes() != data:
                    raise ValueError('Conflicting chunk hash')
                chunks[target] = data
        if not any(p.match('index-*.js') for p in chunks):
            raise ValueError('Missing entry bundle')

    for target, data in chunks.items():
        if not target.exists():
            with tempfile.NamedTemporaryFile(dir=public, delete=False) as out:
                temp = Path(out.name)
                try:
                    out.write(data)
                    out.flush()
                    temp.chmod(0o644)
                    temp.replace(target)
                finally:
                    temp.unlink(missing_ok=True)
    # Track retirement separately so serving unchanged files keeps stable ETags.
    retired = public / '.retired'
    retired.mkdir(mode=0o700, exist_ok=True)
    for path in public.iterdir():
        if not CHUNK.fullmatch(path.name):
            continue
        marker = retired / (path.name + '.stamp')
        if path in chunks:
            marker.unlink(missing_ok=True)
        elif not marker.exists():
            marker.touch()
            os.utime(marker, (now, now))
        elif marker.stat().st_mtime <= now - WEEK:
            path.unlink()
            marker.unlink()


if __name__ == '__main__':
    publish(Path('/var/lib/private/mcp-aio-updates'),
            Path('/srv/mcp-aio-static/live/assets'), time.time())
