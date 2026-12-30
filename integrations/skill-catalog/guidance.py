"""Private, operator-managed guidance overlays. MCP only exposes reads."""

import argparse
import fcntl
import json
import os
import stat
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt

import hub
from learning import Label, Revision, SUGGESTIONS

MAX_HISTORY = 200


class Scope(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    project: Label
    skill: Label
    revision: Revision


class Snapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: StrictInt
    created: datetime
    action: Literal["approve", "rollback"]
    restoredFrom: StrictInt | None
    guidance: dict[str, str]


class Ledger(BaseModel):
    model_config = ConfigDict(extra="forbid")
    scope: Scope
    versions: list[Snapshot] = Field(max_length=MAX_HISTORY)


def private(path, directory):
    info = path.lstat()
    kind = stat.S_ISDIR if directory else stat.S_ISREG
    if (
        not kind(info.st_mode)
        or info.st_uid != os.getuid()
        or info.st_mode & 0o077
        or (not directory and info.st_nlink != 1)
    ):
        raise ValueError("Guidance storage must be private and owner-controlled.")


def location(scope, create=False):
    if scope.project != os.environ.get("MCP_AIO_LEARNING_PROJECT"):
        raise ValueError("A matching project-bound adapter is required.")
    base = hub.root
    if base.resolve() != base:
        raise ValueError("Invalid guidance home.")
    try:
        private(base, True)
    except FileNotFoundError:
        if not create:
            return None
        base.mkdir(parents=True, exist_ok=True, mode=0o700)
        private(base, True)
    for part in ("guidance", scope.project, scope.skill):
        base = base / part
        if create:
            base.mkdir(mode=0o700, exist_ok=True)
        try:
            private(base, True)
        except FileNotFoundError:
            return None
    return base / (scope.revision + ".json")


def load(scope, path):
    if path is not None:
        try:
            private(path, False)
            if path.stat().st_size > 1_000_000:
                raise ValueError()
            ledger = Ledger.model_validate_json(path.read_bytes())
        except FileNotFoundError:
            pass
        except (ValueError, OSError):
            raise ValueError("Cannot verify guidance history.") from None
        else:
            if ledger.scope != scope or not ledger.versions:
                raise ValueError("Guidance scope or history mismatch.")
            previous = {}
            for number, item in enumerate(ledger.versions, 1):
                target = item.restoredFrom
                if item.version != number or any(
                    SUGGESTIONS.get(k) != v for k, v in item.guidance.items()
                ):
                    raise ValueError("Invalid guidance version or template.")
                if item.action == "rollback":
                    if target is None or not 0 <= target < number:
                        raise ValueError("Invalid rollback reference.")
                    expected = ledger.versions[target - 1].guidance if target else {}
                    if item.guidance != expected:
                        raise ValueError("Invalid rollback content.")
                elif (
                    target is not None
                    or len(item.guidance) != len(previous) + 1
                    or not previous.items() <= item.guidance.items()
                ):
                    raise ValueError("Invalid approval content.")
                previous = item.guidance
            return ledger
    return Ledger(scope=scope, versions=[])


def read(scope):
    return load(scope, location(scope))


@contextmanager
def directory_lock(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield fd
    finally:
        os.close(fd)


def update(scope, expected, *, category=None, restore=None):
    if (category is None) == (restore is None):
        raise ValueError("Choose exactly one change.")
    path = location(scope, create=True)
    with directory_lock(path.parent) as directory:
        ledger = load(scope, path)
        current = len(ledger.versions)
        if current != expected:
            raise ValueError("Version changed. Review the current guidance again.")
        previous = ledger.versions[-1].guidance if current else {}
        if restore is not None:
            if type(restore) is not int or not 0 <= restore <= current:
                raise ValueError("Unknown version.")
            content = ledger.versions[restore - 1].guidance if restore else {}
        else:
            if category not in SUGGESTIONS:
                raise ValueError("Unknown suggestion.")
            content = {**previous, category: SUGGESTIONS[category]}
        if content == previous:
            return current
        if current >= MAX_HISTORY:
            raise ValueError("History full. Archive it before making further changes.")
        ledger.versions.append(Snapshot(
            version=current + 1,
            created=datetime.now(timezone.utc),
            action="rollback" if restore is not None else "approve",
            restoredFrom=restore,
            guidance=content,
        ))
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
            try:
                tmp.write(ledger.model_dump_json().encode())
                tmp.flush()
                os.fsync(tmp.fileno())
                os.replace(tmp.name, path)
                os.fsync(directory)
            finally:
                Path(tmp.name).unlink(missing_ok=True)
        return current + 1


class History(BaseModel):
    versions: list[Snapshot]
    nextBefore: int | None


def register_guidance(server):
    @server.tool()
    def skill_guidance(project: Label, skill: Label, revision: Revision) -> dict[str, int | dict[str, str]]:
        """Read the operator-approved checklist for this exact bound project, skill and revision. Version 0 means no approvals."""
        ledger = read(Scope(project=project, skill=skill, revision=revision))
        return {
            "version": len(ledger.versions),
            "guidance": ledger.versions[-1].guidance if ledger.versions else {},
        }

    @server.tool()
    def skill_guidance_history(
        project: Label, skill: Label, revision: Revision, before: StrictInt | None = None,
    ) -> History:
        """Read up to ten approved versions, newest first. Pass the last version as before for older records."""
        ledger = read(Scope(project=project, skill=skill, revision=revision))
        if before is not None and before < 1:
            raise ValueError("Invalid history cursor.")
        rows = [v for v in reversed(ledger.versions) if before is None or v.version < before]
        return History(versions=rows[:10], nextBefore=rows[9].version if len(rows) > 10 else None)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project")
    parser.add_argument("skill")
    parser.add_argument("revision")
    parser.add_argument("--expect", type=int)
    changes = parser.add_mutually_exclusive_group()
    changes.add_argument("--approve", choices=sorted(SUGGESTIONS))
    changes.add_argument("--restore", type=int)
    args = parser.parse_args()
    try:
        scope = Scope(project=args.project, skill=args.skill, revision=args.revision)
        if args.approve is None and args.restore is None:
            ledger = read(scope)
            print(json.dumps({
                "scope": scope.model_dump(),
                "current": len(ledger.versions),
                "history": ledger.model_dump(mode="json")["versions"],
                "available": SUGGESTIONS,
            }, indent=2))
            return
        if args.expect is None:
            parser.error("Specify the reviewed version with --expect.")
        version = update(scope, args.expect, category=args.approve, restore=args.restore)
        print(json.dumps({"version": version}))
    except (OSError, ValueError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
