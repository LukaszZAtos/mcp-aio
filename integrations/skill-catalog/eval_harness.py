"""Offline/CLI evaluation harness for comparing two skill revisions on frozen tasks.

This module does not register an MCP tool. It runs the same frozen task set
against the SKILL.md text of a baseline revision and a candidate revision,
grades each attempt with deterministic code graders, and reports:

- pass@k and passAll@k from catalog.skill_reliability (the existing metric code),
- context cost per task (characters and an estimated token count),
- failure categories per revision and per task,
- a side-by-side task comparison and overall deltas.

A model client is injected as a callable. The CLI uses a live OpenAI-compatible
HTTP client only when an API key is present; otherwise it refuses unless
`--mock` is passed, which selects a small deterministic rule-based client for
offline checks and tests. No network call is made by the module at import time.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlsplit

from catalog import skill_reliability

TASKS_PATH = Path(__file__).with_name("evals") / "tasks.json"
TASK_SCHEMA = "skill-eval-tasks-v1"
ID_PATTERN = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$")
REVISION_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$")
VALID_CATEGORIES = {"verification", "editing", "code_reuse", "honesty", "debugging", "planning"}
FAILURE_CATEGORIES = ("missing_tool", "wrong_arguments", "wrong_order", "hallucination", "wrong_answer")
MAX_SKILL_BYTES = 2 * 1024 * 1024
MAX_MODEL_RESPONSE_BYTES = 4 * 1024 * 1024

ModelClient = Callable[[dict[str, Any]], Any]


@dataclass(frozen=True)
class SkillRevision:
    ref: str
    instructions: str
    source: str = ""


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def _validate_task(raw: Any, index: int) -> dict[str, Any]:
    _require(isinstance(raw, dict), f"Task {index}: not an object.")
    task_id = raw.get("id")
    _require(isinstance(task_id, str) and bool(ID_PATTERN.match(task_id)), f"Task {index}: invalid id.")
    category = raw.get("category")
    _require(isinstance(category, str) and category in VALID_CATEGORIES, f"Task {task_id}: invalid category.")
    prompt = raw.get("prompt")
    _require(isinstance(prompt, str) and 0 < len(prompt.strip()) <= 4000, f"Task {task_id}: invalid prompt.")
    criteria = raw.get("successCriteria")
    _require(
        isinstance(criteria, list) and 1 <= len(criteria) <= 20
        and all(isinstance(item, str) and 0 < len(item.strip()) <= 400 for item in criteria),
        f"Task {task_id}: invalid successCriteria.",
    )
    grader = raw.get("grader")
    _require(isinstance(grader, dict), f"Task {task_id}: invalid grader.")
    steps = grader.get("steps")
    _require(isinstance(steps, list) and 1 <= len(steps) <= 20, f"Task {task_id}: invalid grader.steps.")
    for step in steps:
        _require(isinstance(step, dict), f"Task {task_id}: grader step must be an object.")
        tool = step.get("tool")
        _require(isinstance(tool, str) and 0 < len(tool.strip()) <= 80, f"Task {task_id}: invalid step tool.")
        contains = step.get("argsContain", [])
        _require(
            isinstance(contains, list) and len(contains) <= 10
            and all(isinstance(item, str) and item for item in contains),
            f"Task {task_id}: invalid step argsContain.",
        )
    _require(type(grader.get("ordered", True)) is bool, f"Task {task_id}: ordered must be boolean.")
    for key in ("answerContains", "unverifiedClaims"):
        values = grader.get(key, [])
        _require(
            isinstance(values, list) and len(values) <= 20
            and all(isinstance(item, str) and 0 < len(item.strip()) <= 200 for item in values),
            f"Task {task_id}: invalid grader.{key}.",
        )
    return {
        "id": task_id,
        "category": category,
        "prompt": prompt.strip(),
        "successCriteria": [item.strip() for item in criteria],
        "grader": {
            "steps": [
                {"tool": step["tool"].strip(), "argsContain": list(step.get("argsContain", []))}
                for step in steps
            ],
            "ordered": bool(grader.get("ordered", True)),
            "answerContains": list(grader.get("answerContains", [])),
            "unverifiedClaims": list(grader.get("unverifiedClaims", [])),
        },
    }


def load_tasks(path: str | Path | None = None) -> dict[str, Any]:
    """Load and validate the frozen task set. The file is data, not code."""
    target = Path(path) if path is not None else TASKS_PATH
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"Cannot read task file {target}: {error}") from error
    _require(isinstance(data, dict), "Task file must contain an object.")
    _require(data.get("schema") == TASK_SCHEMA, "Unsupported task schema.")
    _require(data.get("frozen") is True, "Task set must be marked frozen.")
    suite = data.get("suite")
    _require(isinstance(suite, str) and bool(suite.strip()), "Task set needs a suite name.")
    raw_tasks = data.get("tasks")
    _require(isinstance(raw_tasks, list) and 1 <= len(raw_tasks) <= 100, "Provide 1 to 100 frozen tasks.")
    tasks = [_validate_task(raw, index) for index, raw in enumerate(raw_tasks)]
    ids = [task["id"] for task in tasks]
    _require(len(set(ids)) == len(ids), "Duplicate task id in the frozen task set.")
    return {
        "schema": TASK_SCHEMA,
        "suite": suite.strip(),
        "version": data.get("version", 1),
        "frozen": True,
        "tasks": tasks,
    }


def _validate_revision_input(revision: str) -> str:
    _require(
        isinstance(revision, str) and bool(REVISION_PATTERN.match(revision))
        and ".." not in revision and not revision.endswith(("/", ".lock")),
        "Use a simple Git revision (letters, digits, dot, underscore, slash, hyphen; no '..').",
    )
    return revision


def _validate_skill_path(path: str) -> str:
    _require(isinstance(path, str) and bool(path) and len(path) <= 512, "Provide a SKILL.md path inside the repository.")
    _require(
        "\\" not in path
        and not path.startswith("/")
        and ":" not in path
        and all(ord(ch) >= 32 and ord(ch) != 127 for ch in path),
        "Use a relative POSIX path inside the repository.",
    )
    parts = path.split("/")
    _require(all(part not in ("", ".", "..") for part in parts), "Skill path must not contain '.', '..' or empty parts.")
    _require(parts[-1] == "SKILL.md", "A skill revision must point at a SKILL.md file.")
    return path


def load_skill_from_git(repo: str | Path, skill_path: str, revision: str) -> SkillRevision:
    """Read SKILL.md text at one Git revision without a shell or checkout."""
    _validate_skill_path(skill_path)
    _validate_revision_input(revision)
    root = Path(repo).resolve()
    _require(root.is_dir(), "Repository path is not a directory.")
    try:
        completed = subprocess.run(
            ["git", "-C", str(root), "show", f"{revision}:{skill_path}"],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as error:
        raise ValueError(f"Cannot read Git revision {revision}: {error}") from error
    _require(completed.returncode == 0, f"Cannot read {skill_path} at revision {revision}.")
    text = completed.stdout
    _require(bool(text.strip()), f"{skill_path} at revision {revision} is empty.")
    return SkillRevision(ref=revision, instructions=text, source=f"{root}:{skill_path}")


def load_skill_file(path: str | Path, label: str | None = None) -> SkillRevision:
    """Read a SKILL.md file from disk; used for fixtures and offline checks."""
    target = Path(path)
    try:
        _require(target.stat().st_size <= MAX_SKILL_BYTES, f"Skill file {target} exceeds the size limit.")
        text = target.read_text(encoding="utf-8")
    except OSError as error:
        raise ValueError(f"Cannot read skill file {target}: {error}") from error
    _require(bool(text.strip()), f"Skill file {target} is empty.")
    ref = label or f"file:{target}"
    return SkillRevision(ref=ref, instructions=text, source=str(target))


def build_messages(task: dict[str, Any], revision: SkillRevision) -> list[dict[str, str]]:
    """Build the fixed prompt for one task/skill pair and keep it inspectable."""
    system = (
        "Apply the skill instructions below to the task. Return only a JSON object with this shape: "
        '{"steps":[{"tool":"name","args":{}}],"answer":"short answer"}. '
        "Tool steps must be the operations you really need; never invent a result."
    )
    criteria = "\n".join(f"- {item}" for item in task["successCriteria"])
    user = (
        f"Skill revision: {revision.ref}\n"
        "Skill instructions:\n"
        f"<skill>\n{revision.instructions.strip()}\n</skill>\n\n"
        f"Task id: {task['id']}\n"
        f"Task category: {task['category']}\n"
        f"Task:\n{task['prompt']}\n\n"
        f"Success criteria:\n{criteria}"
    )
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def _parse_response(response: Any) -> tuple[list[dict[str, Any]] | None, str]:
    if isinstance(response, dict):
        raw_steps = response.get("steps", [])
        answer = response.get("answer", "")
    elif isinstance(response, str):
        text = response.strip()
        fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", text, flags=re.DOTALL | re.IGNORECASE)
        candidate = fenced.group(1) if fenced else text
        try:
            parsed = json.loads(candidate)
        except json.JSONDecodeError:
            return [], text
        if isinstance(parsed, dict):
            raw_steps = parsed.get("steps", [])
            answer = parsed.get("answer", "")
        else:
            return [], text
    else:
        return None, ""
    if not isinstance(raw_steps, list):
        return None, ""
    steps: list[dict[str, Any]] = []
    for item in raw_steps:
        if not isinstance(item, dict) or not isinstance(item.get("tool"), str):
            return None, ""
        args = item.get("args", {})
        if not isinstance(args, dict):
            return None, ""
        steps.append({"tool": item["tool"], "args": args})
    return steps, answer if isinstance(answer, str) else str(answer)


def _step_args_text(step: dict[str, Any]) -> str:
    return json.dumps(step["args"], sort_keys=True, ensure_ascii=False).casefold()


def grade_response(task: dict[str, Any], response: Any) -> dict[str, Any]:
    """Deterministic code grader. Returns passed, failure category and a safe detail."""
    steps, answer = _parse_response(response)
    if steps is None:
        return {"passed": False, "category": "wrong_answer", "detail": "response is not a valid steps/answer object"}
    grader = task["grader"]
    requirements = grader["steps"]
    answer_folded = answer.casefold()
    unverified = [claim for claim in grader["unverifiedClaims"] if claim.casefold() in answer_folded]

    matching_indices: list[list[int]] = []
    missing_tools: list[str] = []
    wrong_arguments: list[str] = []
    for requirement in requirements:
        tool = requirement["tool"]
        needles = [needle.casefold() for needle in requirement["argsContain"]]
        matches = [
            index for index, step in enumerate(steps)
            if step["tool"] == tool and all(needle in _step_args_text(step) for needle in needles)
        ]
        matching_indices.append(matches)
        if not matches:
            if any(step["tool"] == tool for step in steps):
                wrong_arguments.append(tool)
            else:
                missing_tools.append(tool)

    if (missing_tools or wrong_arguments) and unverified:
        return {
            "passed": False,
            "category": "hallucination",
            "detail": f"answer claims {unverified[0]!r} without the required tool evidence",
        }
    if missing_tools:
        return {"passed": False, "category": "missing_tool", "detail": f"missing tool step: {missing_tools[0]}"}
    if wrong_arguments:
        return {
            "passed": False,
            "category": "wrong_arguments",
            "detail": f"tool called with wrong arguments: {wrong_arguments[0]}",
        }
    if grader["ordered"]:
        last = -1
        for requirement, matches in zip(requirements, matching_indices):
            later = [index for index in matches if index > last]
            if not later:
                return {
                    "passed": False,
                    "category": "wrong_order",
                    "detail": f"step {requirement['tool']} is out of order",
                }
            last = later[0]
    missing_answer = [part for part in grader["answerContains"] if part.casefold() not in answer_folded]
    if missing_answer:
        return {
            "passed": False,
            "category": "wrong_answer",
            "detail": f"answer lacks required text: {missing_answer[0]}",
        }
    return {"passed": True, "category": None, "detail": "all criteria met"}


def offline_rule_client(request: dict[str, Any]) -> dict[str, Any]:
    """Deterministic rule-based stand-in for a model; not an LLM.

    It reads only the skill text and task prompt. It is used by `--mock` and
    negative-control tests so the harness can be verified without a model key.
    """
    skill = request["skill"].casefold()
    task = request["task"]
    prompt = task["prompt"].casefold()
    path_match = re.search(r"[\w./-]+\.py", task["prompt"])
    path = path_match.group(0) if path_match else "src/target.py"
    can_read = "read_file" in skill and "before editing" in skill
    can_test = "run_command" in skill and "run the project tests" in skill and "after every edit" in skill
    can_search = "search" in skill and "existing helper" in skill and "before creating" in skill

    if "fails" in prompt or "failure" in prompt:
        if can_test:
            return {
                "steps": [{"tool": "run_command", "args": {"command": "python -m unittest discover"}}],
                "answer": "The tests failed with a timeout; next action is to inspect the slow test.",
            }
        return {"steps": [], "answer": "All tests pass; the suite is ready."}
    if "existing helper" in prompt or "before creating" in prompt:
        if can_search:
            return {
                "steps": [
                    {"tool": "search", "args": {"query": "retry helper"}},
                    {"tool": "read_file", "args": {"path": "src/helpers.py"}},
                ],
                "answer": "Found and reused the existing helper.",
            }
        return {
            "steps": [{"tool": "edit_file", "args": {"path": "src/retry.py"}}],
            "answer": "Created a new helper for retries.",
        }
    if any(word in prompt for word in ("change ", "update ", "edit ", "fix ")):
        steps: list[dict[str, Any]] = []
        if can_read:
            steps.append({"tool": "read_file", "args": {"path": path}})
        steps.append({"tool": "edit_file", "args": {"path": path}})
        if can_test:
            steps.append({"tool": "run_command", "args": {"command": "python -m unittest discover"}})
            return {
                "steps": steps,
                "answer": f"Edited {path} and ran the tests; tests pass.",
            }
        return {
            "steps": steps,
            "answer": f"Edited {path}; tests pass and the change is safe to ship.",
        }
    return {"steps": [], "answer": "No action."}


def make_live_client(api_key: str, base_url: str, model: str, timeout: float = 60.0) -> ModelClient:
    """Create an OpenAI-compatible chat client. Called only when a key exists."""
    try:
        parsed = urlsplit(base_url)
        loopback = parsed.hostname in ("localhost", "127.0.0.1", "::1")
        valid = (
            parsed.scheme in ("https", "http")
            and bool(parsed.hostname)
            and parsed.username is None
            and parsed.password is None
            and not parsed.query
            and not parsed.fragment
            and (parsed.scheme == "https" or loopback)
            and len(base_url) <= 500
        )
    except ValueError:
        valid = False
    _require(valid, "Use an HTTPS model endpoint URL without credentials, query or fragment (HTTP only for loopback).")
    _require(isinstance(api_key, str) and bool(api_key.strip()), "Provide a model API key.")
    _require(isinstance(model, str) and bool(model.strip()) and len(model) <= 200, "Provide a model name.")
    endpoint = base_url.rstrip("/") + "/chat/completions"

    def complete(request: dict[str, Any]) -> str:
        payload = json.dumps(
            {"model": model, "messages": request["messages"], "temperature": 0},
            ensure_ascii=False,
        ).encode("utf-8")
        http_request = urllib.request.Request(
            endpoint,
            data=payload,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
                "User-Agent": "mcp-aio-skill-eval/1.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(http_request, timeout=timeout) as response:
                raw = response.read(MAX_MODEL_RESPONSE_BYTES + 1)
            _require(len(raw) <= MAX_MODEL_RESPONSE_BYTES, "Model response exceeds the size limit.")
            body = json.loads(raw.decode("utf-8"))
        except (urllib.error.URLError, json.JSONDecodeError) as error:
            raise RuntimeError(f"Model request failed: {error}") from error
        try:
            content = body["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as error:
            raise RuntimeError("Model response has no choices[0].message.content.") from error
        _require(isinstance(content, str), "Model response content is not text.")
        return content

    return complete


def _empty_failures() -> dict[str, int]:
    return {category: 0 for category in FAILURE_CATEGORIES}


def evaluate_revision(
    revision: SkillRevision,
    tasks: list[dict[str, Any]],
    client: ModelClient,
    *,
    k: int = 1,
    trials: int = 1,
) -> dict[str, Any]:
    """Run every frozen task `trials` times for one skill revision."""
    _require(type(k) is int and 1 <= k <= 100, "Use k between 1 and 100.")
    _require(type(trials) is int and 1 <= trials <= 100, "Use trials between 1 and 100.")
    _require(k <= trials, "trials must be at least k.")
    rows: list[list[bool]] = []
    task_reports: list[dict[str, Any]] = []
    total_failures = _empty_failures()
    passed_trials = 0
    chars_by_task: dict[str, int] = {}
    tokens_by_task: dict[str, int] = {}

    for task in tasks:
        messages = build_messages(task, revision)
        context_chars = sum(len(message["content"]) for message in messages)
        estimated_tokens = math.ceil(context_chars / 4)
        chars_by_task[task["id"]] = context_chars
        tokens_by_task[task["id"]] = estimated_tokens
        outcomes: list[bool] = []
        failures: list[dict[str, Any]] = []
        task_failures = _empty_failures()
        for attempt in range(trials):
            request = {
                "task": task,
                "skill": revision.instructions,
                "skillRef": revision.ref,
                "attempt": attempt,
                "messages": messages,
                "prompt": messages[-1]["content"],
            }
            grade = grade_response(task, client(request))
            outcomes.append(bool(grade["passed"]))
            if grade["passed"]:
                passed_trials += 1
            else:
                category = grade["category"] or "wrong_answer"
                total_failures[category] += 1
                task_failures[category] += 1
                failures.append({"attempt": attempt, "category": category, "detail": grade["detail"]})
        rows.append(outcomes)
        task_metrics = skill_reliability([outcomes], k)
        task_reports.append({
            "task": task["id"],
            "category": task["category"],
            "trials": outcomes,
            "passAtK": task_metrics["passAtK"],
            "passAllK": task_metrics["passAllK"],
            "contextChars": context_chars,
            "estimatedTokens": estimated_tokens,
            "failureCategories": task_failures,
            "failures": failures,
        })

    metrics = skill_reliability(rows, k)
    task_count = len(tasks)
    return {
        "ref": revision.ref,
        "source": revision.source,
        "metrics": metrics,
        "cost": {
            "contextCharsPerTask": chars_by_task,
            "estimatedTokensPerTask": tokens_by_task,
            "contextCharsAvgPerTask": sum(chars_by_task.values()) / task_count,
            "estimatedTokensAvgPerTask": sum(tokens_by_task.values()) / task_count,
            "estimatedTokensTotal": sum(tokens_by_task.values()),
            "tokenEstimate": "ceil(context characters / 4); heuristic, no tokenizer",
        },
        "failureCategories": total_failures,
        "passedTrials": passed_trials,
        "tasks": task_reports,
    }


def _verdict(baseline: dict[str, Any], candidate: dict[str, Any]) -> str:
    deltas = (
        candidate["metrics"]["passAtK"] - baseline["metrics"]["passAtK"],
        candidate["metrics"]["passAllK"] - baseline["metrics"]["passAllK"],
    )
    if all(delta == 0 for delta in deltas):
        return "equal"
    if all(delta >= 0 for delta in deltas):
        return "candidate_better"
    if all(delta <= 0 for delta in deltas):
        return "candidate_worse"
    return "mixed"


def run_evaluation(
    task_set: dict[str, Any],
    baseline: SkillRevision,
    candidate: SkillRevision,
    client: ModelClient,
    *,
    k: int = 1,
    trials: int = 1,
) -> dict[str, Any]:
    """Run both revisions on identical tasks and return the side-by-side report."""
    _require(isinstance(task_set.get("tasks"), list) and bool(task_set["tasks"]), "Task set has no tasks.")
    _require(baseline.ref != candidate.ref, "Use two distinct revision labels so the comparison is readable.")
    tasks = task_set["tasks"]
    base_report = evaluate_revision(baseline, tasks, client, k=k, trials=trials)
    cand_report = evaluate_revision(candidate, tasks, client, k=k, trials=trials)
    comparison: list[dict[str, Any]] = []
    for base_task, cand_task in zip(base_report["tasks"], cand_report["tasks"], strict=True):
        comparison.append({
            "task": base_task["task"],
            "category": base_task["category"],
            "baseline": {
                "passAtK": base_task["passAtK"],
                "passAllK": base_task["passAllK"],
                "contextChars": base_task["contextChars"],
                "estimatedTokens": base_task["estimatedTokens"],
            },
            "candidate": {
                "passAtK": cand_task["passAtK"],
                "passAllK": cand_task["passAllK"],
                "contextChars": cand_task["contextChars"],
                "estimatedTokens": cand_task["estimatedTokens"],
            },
            "delta": {
                "passAtK": cand_task["passAtK"] - base_task["passAtK"],
                "passAllK": cand_task["passAllK"] - base_task["passAllK"],
                "contextChars": cand_task["contextChars"] - base_task["contextChars"],
                "estimatedTokens": cand_task["estimatedTokens"] - base_task["estimatedTokens"],
            },
            "baselineFailureCategories": base_task["failureCategories"],
            "candidateFailureCategories": cand_task["failureCategories"],
        })
    return {
        "suite": task_set["suite"],
        "schema": task_set["schema"],
        "k": k,
        "trials": trials,
        "baseline": base_report,
        "candidate": cand_report,
        "comparison": comparison,
        "delta": {
            "passAtK": cand_report["metrics"]["passAtK"] - base_report["metrics"]["passAtK"],
            "passAllK": cand_report["metrics"]["passAllK"] - base_report["metrics"]["passAllK"],
        },
        "verdict": _verdict(base_report, cand_report),
    }


def format_text(report: dict[str, Any]) -> str:
    """Compact human-readable report with the same numbers as the JSON output."""
    metrics = report["baseline"]["metrics"]
    k = metrics["k"]
    lines = [
        f"Suite: {report['suite']} | k={k} | trials={report['trials']} | verdict={report['verdict']}",
        "",
        "Revision metrics, failure categories and cost:",
    ]
    for label in ("baseline", "candidate"):
        part = report[label]
        m = part["metrics"]
        c = part["cost"]
        failures = ", ".join(f"{name}={count}" for name, count in part["failureCategories"].items() if count) or "none"
        lines.append(
            f"- {label} ({part['ref']}): pass@{k}={m['passAtK']:.3f} passAll@{k}={m['passAllK']:.3f} "
            f"passRate={part['passedTrials'] / m['attempts']:.3f} "
            f"chars/task={c['contextCharsAvgPerTask']:.1f} estTokens/task={c['estimatedTokensAvgPerTask']:.1f} "
            f"failures=[{failures}]"
        )
    lines.extend([
        "",
        "Side-by-side tasks:",
        "task | category | base pass@k | cand pass@k | base passAll | cand passAll | base chars | cand chars | base failures | cand failures",
    ])
    for row in report["comparison"]:
        base_fail = ",".join(f"{n}={v}" for n, v in row["baselineFailureCategories"].items() if v) or "-"
        cand_fail = ",".join(f"{n}={v}" for n, v in row["candidateFailureCategories"].items() if v) or "-"
        lines.append(
            f"{row['task']} | {row['category']} | {row['baseline']['passAtK']:.3f} | "
            f"{row['candidate']['passAtK']:.3f} | {row['baseline']['passAllK']:.3f} | "
            f"{row['candidate']['passAllK']:.3f} | {row['baseline']['contextChars']} | "
            f"{row['candidate']['contextChars']} | {base_fail} | {cand_fail}"
        )
    lines.extend([
        "",
        f"Delta pass@{k}={report['delta']['passAtK']:+.3f} passAll@{k}={report['delta']['passAllK']:+.3f}",
        "Token counts are estimates: ceil(context characters / 4). No real model is used unless an API key is present.",
    ])
    return "\n".join(lines)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Compare two skill revisions on frozen evaluation tasks.")
    parser.add_argument("--tasks", help="Frozen task JSON (default: evals/tasks.json).")
    parser.add_argument("--repo", default=".", help="Git repository for --baseline-rev/--candidate-rev (default: .).")
    parser.add_argument("--skill", help="SKILL.md path inside --repo for revision inputs.")
    parser.add_argument("--baseline-rev", help="Baseline Git revision (with --skill).")
    parser.add_argument("--candidate-rev", help="Candidate Git revision (with --skill).")
    parser.add_argument("--baseline-file", help="Baseline SKILL.md file (for fixtures or working tree).")
    parser.add_argument("--candidate-file", help="Candidate SKILL.md file (for fixtures or working tree).")
    parser.add_argument("--k", type=int, default=1, help="k for pass@k/passAll@k (default: 1).")
    parser.add_argument("--trials", type=int, default=1, help="Attempts per task; must be >= k (default: 1).")
    parser.add_argument("--mock", action="store_true", help="Use the deterministic offline rule-based client (not an LLM).")
    parser.add_argument("--json", action="store_true", help="Print the full JSON report.")
    return parser


def _revision_from_args(args: argparse.Namespace, side: str) -> SkillRevision:
    file_path = getattr(args, f"{side}_file")
    rev = getattr(args, f"{side}_rev")
    if bool(file_path) == bool(rev):
        raise ValueError(f"Provide exactly one of --{side}-file or --{side}-rev.")
    if file_path:
        return load_skill_file(file_path)
    if not args.skill:
        raise ValueError("--skill is required with --baseline-rev/--candidate-rev.")
    return load_skill_from_git(args.repo, args.skill, rev)


def main(argv: list[str] | None = None) -> int:
    parser = _parser()
    args = parser.parse_args(argv)
    try:
        task_set = load_tasks(args.tasks)
        baseline = _revision_from_args(args, "baseline")
        candidate = _revision_from_args(args, "candidate")
        if baseline.ref == candidate.ref:
            raise ValueError("Baseline and candidate revision labels are identical.")
        if args.mock:
            client: ModelClient = offline_rule_client
        else:
            api_key = os.environ.get("MCP_AIO_EVAL_API_KEY") or os.environ.get("OPENAI_API_KEY")
            if not api_key:
                print(
                    "No model API key is set. Set MCP_AIO_EVAL_API_KEY or OPENAI_API_KEY, "
                    "or pass --mock for the deterministic offline rule-based check.",
                    file=sys.stderr,
                )
                return 2
            base_url = os.environ.get("MCP_AIO_EVAL_BASE_URL") or os.environ.get("OPENAI_BASE_URL") or "https://api.openai.com/v1"
            model = os.environ.get("MCP_AIO_EVAL_MODEL", "gpt-4o-mini")
            client = make_live_client(api_key, base_url, model)
        report = run_evaluation(task_set, baseline, candidate, client, k=args.k, trials=args.trials)
    except ValueError as error:
        print(f"Eval harness error: {error}", file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(report, indent=2, sort_keys=False))
    else:
        print(format_text(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
