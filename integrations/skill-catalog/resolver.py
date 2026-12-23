"""Read-only skill discovery. Task forwarding is an explicit per-call choice."""

import json
import re
import urllib.request as u
from urllib.error import HTTPError
from urllib.parse import urlsplit

import hub

SLUG = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
SOURCE_ERRORS = (OSError, RuntimeError, ValueError, TypeError, KeyError, IndexError, AttributeError)


def _console_json(payload=None):
    endpoint, key = hub.connection(console=True)
    url = urlsplit(endpoint)
    if url.path.rstrip("/") != "/mcp":
        raise ValueError("Unsupported console endpoint")
    req = u.Request(
        url._replace(path="/api/skills/resolve" if payload is not None else "/api/mcp-catalog",
                     query="" if payload is not None else "limit=100").geturl(),
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
    )
    opener = u.build_opener(u.ProxyHandler({}), hub.NoRedirect())
    with opener.open(req, timeout=8) as response:
        if response.headers.get_content_type() != "application/json":
            raise ValueError("Unexpected console response")
        raw = response.read(262145)
    if len(raw) > 262144:
        raise ValueError("Console response too large")
    return json.loads(raw)


def console_matches(task, limit):
    result = _console_json({"task": task, "limit": limit})
    if result.get("ok") is not True or not isinstance(result.get("matches"), list):
        raise ValueError("Invalid console result")
    matches = []
    for row in result["matches"][:limit]:
        source, slug, reason = row["source"], row["slug"], row["matchType"]
        if source not in ("hub", "local") or reason not in ("exact_phrase", "file_pattern", "keyword_match"):
            raise ValueError("Invalid console match")
        if source == "local":
            if not slug.startswith("local:"):
                raise ValueError("Invalid local skill")
            slug = slug[6:]
        if not SLUG.fullmatch(slug):
            raise ValueError("Invalid skill slug")
        matches.append((source, slug, reason))
    return matches


def installed():
    result = hub.call("skill_list")
    rows = result["skills"]
    if not isinstance(rows, list) or result.get("isError") or result.get("ok") is False:
        raise ValueError("Invalid inventory")
    names = {
        row["slug"] for row in rows
        if isinstance(row, dict) and isinstance(row.get("slug"), str) and SLUG.fullmatch(row["slug"])
    }
    complete = result.get("count") == len(rows) == len(names)
    return names, "ok" if complete else "partial"


def collect(task, limit, use_console, ecc_names):
    status = {"console": "disabled"}
    triggered = []
    if use_console:
        try:
            triggered = console_matches(task, limit)
            status["console"] = "ok"
        except HTTPError as exc:
            status["console"] = "denied" if exc.code in (401, 403) else "unavailable"
        except SOURCE_ERRORS:
            status["console"] = "unavailable"
    try:
        hub_names, status["hub"] = installed()
    except SOURCE_ERRORS:
        hub_names, status["hub"] = set(), "unavailable"
    try:
        external = set(ecc_names())
        status["ecc"] = "ok"
    except SOURCE_ERRORS:
        external, status["ecc"] = set(), "unavailable"
    return triggered, hub_names, external, status
