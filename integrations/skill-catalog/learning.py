"""Opt-in, process-local observations. Never import instructions from a report."""

import os
import re
from threading import Lock
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool

LABEL = r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$"
Label = Annotated[str, Field(pattern=LABEL)]
Revision = Annotated[str, Field(pattern=r"^([0-9a-f]{40}|[0-9a-f]{64})$")]
Outcome = Literal[
    "passed", "failed_check", "missing_check", "stale_evidence", "skipped_check",
    "wrong_scope", "regression", "incomplete_search",
]
SUGGESTIONS = {
    "missing_check": "List required checks before starting and reconcile them with verification_review.",
    "stale_evidence": "Compare the tested revision with the target SHA immediately before reporting.",
    "skipped_check": "Report skipped checks separately and require a completed rerun before claiming success.",
    "wrong_scope": "Confirm the project binding and revision before reading project data.",
    "regression": "Add the failing cases to a fixed evaluation set and run skill_compare before promotion.",
    "incomplete_search": "Check stale and truncated sources and follow all result pages before reporting no matches.",
}


class Observation(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    run: Label
    task: Label
    outcome: Outcome


class Proposal(BaseModel):
    category: Outcome
    failures: int
    distinctTasks: int
    suggestion: str


class Review(BaseModel):
    mode: Literal["preview", "session"]
    revision: Revision
    runs: int
    passed: int
    counts: dict[str, int]
    proposals: list[Proposal]
    reviewRequired: bool = True


class LearningSession:
    def __init__(self, project):
        if project and not re.fullmatch(LABEL, project):
            raise ValueError("Invalid learning project configuration.")
        self.project = project
        self.lock = Lock()
        self.samples = {}

    def authorize(self, project, retain):
        if self.project and project != self.project:
            raise ValueError("Project does not match this adapter.")
        if retain and not self.project:
            raise ValueError("Session retention requires an explicitly configured project.")

    def review(self, project, skill, revision, observations, retain):
        self.authorize(project, retain)
        if not 1 <= len(observations) <= 500:
            raise ValueError("Submit 1 to 500 observations.")
        key = (project, skill, revision)
        with self.lock:
            previous = self.samples.get(key, {}) if retain else {}
            rows = previous.copy()
            for item in observations:
                if item.run in rows and rows[item.run] != item:
                    raise ValueError("Conflicting outcomes for one run.")
                rows[item.run] = item
            if retain:
                size = sum(map(len, self.samples.values())) + len(rows) - len(previous)
                if size > 2000:
                    raise ValueError("Session full. Clear observations before retrying.")
                self.samples[key] = rows

        counts = {}
        tasks = {}
        for item in rows.values():
            counts[item.outcome] = counts.get(item.outcome, 0) + 1
            tasks.setdefault(item.outcome, set()).add(item.task)
        return Review(
            mode="session" if retain else "preview",
            revision=revision,
            runs=len(rows),
            passed=counts.get("passed", 0),
            counts=counts,
            proposals=[
                Proposal(category=code, failures=counts[code], distinctTasks=len(tasks[code]), suggestion=text)
                for code, text in SUGGESTIONS.items()
                if len(tasks.get(code, ())) >= 2
            ],
        )

    def snapshot_pair(self, project, skill, baseline, candidate):
        self.authorize(project, True)
        with self.lock:
            return tuple(list(self.samples.get((project, skill, ref), {}).values())
                         for ref in (baseline, candidate))

    def clear(self, project, skill, revision):
        self.authorize(project, True)
        with self.lock:
            return len(self.samples.pop((project, skill, revision), {}))


def register_learning(server):
    session = LearningSession(os.environ.get("MCP_AIO_LEARNING_PROJECT"))

    @server.tool()
    def skill_improvement(
        project: Label, skill: Label, revision: Revision,
        observations: list[Observation], retain: StrictBool = False,
    ) -> Review:
        """Suggest edits for one project, skill and revision after a failure category occurs on two distinct tasks. Use opaque run/task IDs, no logs. Preview is stateless. Retain only with explicit consent in a project-bound process. No changes are applied."""
        return session.review(project, skill, revision, observations, retain)

    @server.tool()
    def skill_learning_clear(project: Label, skill: Label, revision: Revision) -> dict[str, int]:
        """Forget retained observations for this exact project, skill and revision in this process."""
        return {"removed": session.clear(project, skill, revision)}

    return session
