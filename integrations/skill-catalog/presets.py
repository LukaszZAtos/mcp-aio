"""Read-only, local ranking of reviewed MCP server preset metadata."""

from pathlib import Path
from typing import Annotated, Literal
from urllib.error import HTTPError

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, TypeAdapter

import diagnostics
import resolver
from ranking import tokens

Identifier = Annotated[str, Field(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")]
Transport = Literal["stdio", "streamable-http", "sse"]

ALIASES = {
    "postgresql": "postgres", "postgresie": "postgres", "githuba": "github",
    "githubie": "github", "gitlabie": "gitlab", "slacku": "slack",
    "przegladarka": "browser", "przegladarce": "browser", "przegladarki": "browser",
    "przegladarkowe": "browser", "metryki": "metrics", "logi": "logs",
    "bledy": "errors", "alerty": "alerts", "powiadomienia": "notifications",
    "pliki": "files", "plikow": "files", "plikach": "files",
    "dokumentacja": "docs", "dokumentacji": "docs", "bibliotek": "libraries",
    "wyszukiwanie": "search", "baza": "database",
    "bazy": "database", "bazie": "database", "schemat": "schema",
}
PHRASES = {
    "github": ("pull request", "pull requests", "github actions"),
    "gitlab": ("merge request", "merge requests"),
    "playwright": ("end to end",),
    "brave-search": ("web search", "szukaj w sieci", "wyszukaj w sieci"),
    "exa-search": ("semantic search", "wyszukiwanie semantyczne"),
}


class Preset(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: Identifier
    category: Identifier
    transport: Transport
    tags: list[Identifier]
    requiresCredentials: StrictBool


class Match(BaseModel):
    id: Identifier
    category: Identifier
    transport: Transport
    requiresCredentials: StrictBool
    matchedTerms: list[str]
    availability: Literal["unknown", "missing"]


class Report(BaseModel):
    source: Literal["bundled", "console"]
    console: Literal["disabled", "ok", "denied", "unavailable"]
    profile: Literal["disabled", "ok", "denied", "unavailable"]
    visibleHints: list[str]
    inventoryProvided: bool
    alreadyAvailable: list[str]
    recommendations: list[Match]


def catalog(use_console):
    items = TypeAdapter(list[Preset]).validate_json(Path(__file__).with_name("presets.json").read_bytes())
    if not items or len({p.id for p in items}) != len(items):
        raise ValueError("Invalid bundled catalog.")
    if not use_console:
        return items, "disabled"
    try:
        # Never pass the task, tool inventory or secret names to the console.
        result = resolver._console_json()
        rows = result["items"]
        if result.get("ok") is not True or not isinstance(rows, list) or result["total"] != len(rows):
            raise ValueError("Incomplete catalog")
        by_id = {row["id"]: row for row in rows}
        if len(by_id) != len(rows) or set(by_id) != {p.id for p in items}:
            raise ValueError("Catalog changed. Refresh the reviewed snapshot.")
        for item in items:
            row = by_id[item.id]
            secrets = row["requiredSecrets"]
            if not isinstance(secrets, list) or any(type(s["required"]) is not bool for s in secrets):
                raise ValueError("Invalid requirements")
            if (item.transport != row["transport"] or item.category != row["category"]
                    or item.tags != row["tags"]
                    or item.requiresCredentials != any(s["required"] for s in secrets)):
                raise ValueError("Preset metadata changed")
        return items, "ok"
    except HTTPError as exc:
        return items, "denied" if exc.code in (401, 403) else "unavailable"
    except resolver.SOURCE_ERRORS:
        return items, "unavailable"


def profile_hints(candidates):
    # The bridge uses a sanitized server slug and a bracketed display title.
    # Neither is proof of identity. Never remove recommendations on this basis.
    aliases = {"postgresql": "postgres", "jira (atlassian)": "jira",
               "brave search": "brave-search", "exa search": "exa-search"}
    found = set()

    def observe(name, title):
        if not name.startswith("bridge_") or not isinstance(title, str) or not title.startswith("["):
            return
        label, separator, tool = title[1:].partition("] ")
        if not separator or not tool.strip():
            return
        label = label.lower()
        preset = aliases.get(label, label)
        if preset not in candidates:
            return
        slug = label.replace(" (", "_").rstrip(")").replace(" ", "_")
        prefix = f"bridge_{slug}_"
        if name.startswith(prefix) and len(name) > len(prefix):
            found.add(preset)

    try:
        diagnostics.advertised(observe=observe)
        return "ok", sorted(found)
    except HTTPError as exc:
        return ("denied" if exc.code in (401, 403) else "unavailable"), []
    except resolver.SOURCE_ERRORS:
        return "unavailable", []


def register_presets(server):
    server.tool()(mcp_recommend)


def mcp_recommend(
    task: str, available: list[Identifier] | None = None, limit: StrictInt = 5,
    transport: Transport | None = None, useConsole: StrictBool = False,
    inspectProfile: StrictBool = False,
) -> Report:
    """Recommend server presets for an English or Polish task. Pass a complete list of available preset IDs to omit them. Without inventory, availability is unknown. Set inspectProfile only without available for unverified tools/list hints. Optional console metadata verification sends no task. Never installs, starts or authorizes a server."""
    if not 0 < len(task.strip()) <= 500 or not 1 <= limit <= 10:
        raise ValueError("Provide a short task and a limit of 1–10.")
    if available is not None and len(available) > 500:
        raise ValueError("Provide up to 500 preset IDs.")
    if inspectProfile and available is not None:
        raise ValueError("Choose either available or inspectProfile.")
    items, status = catalog(useConsole)
    inventory = set(available or [])
    phrase = " " + " ".join(tokens(task)) + " "
    terms = {ALIASES.get(term, term) for term in phrase.split()}
    terms.update(tag for item in items for tag in item.tags
                 if "-" in tag and " " + tag.replace("-", " ") + " " in phrase)
    named_hosts = terms & {"github", "gitlab"}
    ranked = []
    covered = set()
    for item in items:
        if transport and item.transport != transport:
            continue
        direct = item.id in terms or " " + item.id.replace("-", " ") + " " in phrase
        hints = {p for p in PHRASES.get(item.id, ()) if " " + p + " " in phrase}
        if named_hosts and item.id in {"github", "gitlab"} and not direct:
            continue
        shared = set(item.tags) & terms - {"local", "team"}
        if not (direct or hints or shared):
            continue
        reasons = sorted(shared | hints | ({item.id} if direct else set()))
        score = 10 * direct + 5 * bool(hints) + len(shared)
        if direct or hints:
            covered.update(shared)
        ranked.append((-score, item.id, item, reasons, bool(direct or hints)))
    matches = []
    present = []
    for _, name, item, reasons, specific in sorted(ranked):
        if not specific and covered.issuperset(reasons):
            continue
        if name in inventory:
            present.append(name)
        elif len(matches) < limit:
            matches.append(Match(
                id=name, category=item.category, transport=item.transport,
                requiresCredentials=item.requiresCredentials, matchedTerms=reasons,
                availability="missing" if available is not None else "unknown",
            ))
    profile, hints = "disabled", []
    if inspectProfile:
        profile, hints = profile_hints({m.id for m in matches})
    return Report(profile=profile, visibleHints=hints,
                  source="console" if status == "ok" else "bundled", console=status,
                  inventoryProvided=available is not None, alreadyAvailable=present, recommendations=matches)
