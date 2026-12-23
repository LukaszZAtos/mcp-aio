"""Read-only skill discovery. Task forwarding is an explicit per-call choice."""

import json
from concurrent.futures import ThreadPoolExecutor, wait
from http.client import HTTPException
from threading import BoundedSemaphore
import re
import urllib.request as u
from urllib.error import HTTPError
from urllib.parse import urlsplit

import hub

SLUG = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
SOURCE_ERRORS = (HTTPException, OSError, RuntimeError, ValueError, TypeError, KeyError, IndexError, AttributeError)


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


# Bound both running and queued reads. A stalled provider cannot occupy
# another provider's slots. Never enqueue task text for later retries.
INVENTORY_WAIT = 8.0
_SLOTS = {key: BoundedSemaphore(2) for key in ("hub", "ecc", "console")}
_POOL = ThreadPoolExecutor(max_workers=6, thread_name_prefix="inventory")


def _submit(source, fn, *args):
    slot = _SLOTS[source]
    if not slot.acquire(blocking=False):
        return None
    try:
        job = _POOL.submit(fn, *args)
    except RuntimeError:
        slot.release()
        raise
    job.add_done_callback(lambda _: slot.release())
    return job


def collect(task, limit, use_console, ecc_names):
    status = {"console": "disabled"}
    triggered, hub_names, external = [], set(), set()
    jobs = {"hub": _submit("hub", installed),
            "ecc": _submit("ecc", lambda: set(ecc_names()))}
    if use_console:
        jobs["console"] = _submit("console", console_matches, task, limit)
    done, _ = wait([job for job in jobs.values() if job is not None], timeout=INVENTORY_WAIT)
    for source, job in jobs.items():
        if job is None:
            status[source] = "busy"
            continue
        if job not in done:
            job.cancel()
            status[source] = "timeout"
            continue
        try:
            value = job.result()
            status[source] = "ok"
            if source == "hub":
                hub_names, status[source] = value
            elif source == "ecc":
                external = value
            else:
                triggered = value
        except HTTPError as exc:
            status[source] = "denied" if exc.code in (401, 403) else "unavailable"
        except TimeoutError:
            status[source] = "timeout"
        except SOURCE_ERRORS:
            status[source] = "unavailable"
    return triggered, hub_names, external, status
