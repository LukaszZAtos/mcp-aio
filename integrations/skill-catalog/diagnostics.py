"""Read-only preflight. Never return credentials, exception text or project paths."""

import re
import uuid
from urllib.error import HTTPError, URLError

import hub

CATALOG = {"source_list", "source_add", "skill_browse", "skill_import", "skill_read"}


GATES = {"read_only", "standing", "temporary", "elevation_required", "profile_policy"}


def advertised(*, observe=None):
    gates = set()
    names, seen, params = set(), set(), {}
    for _ in range(32):
        page = hub.rpc("tools/list", params)
        gate = page.get("_aioWriteGate")
        gates.add(gate if isinstance(gate, str) and gate in GATES else "unknown")
        if not isinstance(page["tools"], list):
            raise ValueError()
        for item in page["tools"]:
            name = item["name"]
            if not isinstance(name, str) or not name:
                raise ValueError()
            names.add(name)
            if observe is not None:
                observe(name, item.get("title"))
        cursor = page.get("nextCursor")
        if cursor is None:
            return names, gates.pop() if len(gates) == 1 else "unknown"
        if not isinstance(cursor, str) or not cursor or cursor in seen:
            raise ValueError()
        seen.add(cursor)
        params = {"cursor": cursor}
    raise ValueError()


def project_state(workspace, revision):
    overview = hub.call("env_overview")
    if overview["roots"]["workspace"] != workspace:
        return "workspace_mismatch"
    if "workspace" in (overview.get("unavailable") or []):
        return "workspace_unavailable"
    if overview["workspaceTopLevel"] == []:
        return "empty_workspace"
    if not isinstance(overview["workspaceTopLevel"], list):
        raise ValueError()
    git = hub.call("git_log", limit=1)
    if git["isRepo"] is not True:
        return "no_repository"
    if git["commits"] == []:
        return "no_head"
    head = git["commits"][0]["hash"]
    if not re.fullmatch("[0-9a-f]{40}", head):
        raise ValueError()
    return "match" if head == revision.lower() else "revision_mismatch"


def remediation_for(status: str, missing: list[str] | None = None) -> str | None:
    if status == "catalog_available":
        return None
    missing_list = ", ".join(missing or [])
    mapping = {
        "invalid_target": "Pass an absolute server workspace path together with a full 40-hex Git SHA.",
        "missing_tools": (
            f"Switch to a token or MCP profile exposing missing tool(s): {missing_list}."
            if missing_list
            else "Switch to a token or MCP profile exposing the required catalog tools."
        ),
        "workspace_mismatch": "Select the configured server workspace or refresh project settings before retrying.",
        "workspace_unavailable": "Verify the workspace root is mounted and readable on the MCP-AIO server.",
        "empty_workspace": "Populate the workspace root or point the server at a non-empty project.",
        "no_repository": "Initialize a Git repository in the selected workspace or choose a Git-backed project.",
        "no_head": "Create an initial Git commit so HEAD resolves to a 40-hex SHA.",
        "revision_mismatch": "Workspace HEAD changed; re-read project status and confirm the current SHA before writing.",
        "configuration": "Create a private connection.json (mode 0600) with a trusted HTTPS MCP endpoint.",
        "authentication": "Rotate or refresh the MCP-AIO bearer token and retry.",
        "forbidden": "Request a token with sufficient scopes for catalog and workspace access.",
        "rate_limit": "Wait for the rate-limit window to reset before retrying.",
        "http_error": "Check MCP-AIO server health and logs, then retry.",
        "unreachable": "Verify network connectivity and that https://your-server.example is reachable.",
        "invalid_response": "Confirm the server URL points to a compatible MCP-AIO JSON-RPC endpoint.",
    }
    return mapping.get(status, "Inspect MCP-AIO connection status and retry.")


def connection_check(workspace: str = "", revision: str = "") -> dict:
    """Check catalog visibility and the progressive write gate. No gate value authorizes a specific operation. Optionally compare an exact server workspace and full Git SHA together. Never writes or runs host commands."""
    result = {"attempt": str(uuid.uuid4()), "project": "not_checked", "host": "not_checked", "writeGate": "unknown"}
    if (workspace or revision) and not (
        workspace.startswith("/") and re.fullmatch("[0-9a-fA-F]{40}", revision)
    ):
        return dict(result, status="invalid_target", remediation=remediation_for("invalid_target"))
    try:
        names, result["writeGate"] = advertised()
        required = CATALOG | ({"env_overview", "git_log"} if workspace else set())
        result["missing"] = sorted(required - names)
        result["available"] = sorted(required & names)
        if workspace and {"env_overview", "git_log"} <= names:
            result["project"] = project_state(workspace, revision)
            if result["project"] != "match":
                status = result["project"]
                return dict(result, status=status, remediation=remediation_for(status, result["missing"]))
        status = "missing_tools" if result["missing"] else "catalog_available"
    except hub.ConfigurationError:
        status = "configuration"
    except HTTPError as exc:
        status = {401: "authentication", 403: "forbidden", 429: "rate_limit"}.get(
            exc.code, "http_error"
        )
    except (TimeoutError, URLError, OSError):
        status = "unreachable"
    except (RuntimeError, ValueError, KeyError, TypeError, IndexError, AttributeError):
        status = "invalid_response"
    return dict(result, status=status, remediation=remediation_for(status, result.get("missing")))
