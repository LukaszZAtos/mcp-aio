import json
import os
import pathlib
import stat
import urllib.request as u
from urllib.parse import urlsplit

root = (
    pathlib.Path(
        os.environ.get(
            "MCP_AIO_SKILLS_HOME", pathlib.Path.home() / ".local/share/mcp-aio-skills"
        )
    )
    .expanduser()
    .absolute()
)


class ConfigurationError(RuntimeError):
    pass


def connection(*, console=False):
    config = root / "connection.json"
    try:
        if config.is_symlink() or not config.is_file() or config.stat().st_mode & 0o077:
            raise ConfigurationError(
                "Create a private connection.json (mode 0600) in MCP_AIO_SKILLS_HOME."
            )
        settings = json.loads(config.read_text())
        endpoint = settings["url"]
        url = urlsplit(endpoint)
        if (
            url.scheme != "https"
            or not url.hostname
            or url.username is not None
            or url.password is not None
            or url.fragment
            or url.query
        ):
            raise ConfigurationError(
                "Configure a trusted HTTPS MCP endpoint without credentials, query or fragment."
            )
        token_path = settings.get("tokenFile", "catalog.key")
        if console and "consoleTokenFile" in settings:
            token_path = settings["consoleTokenFile"]
        token_file = pathlib.Path(token_path).expanduser()
        if not token_file.is_absolute():
            token_file = root / token_file
        info = token_file.lstat()
        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_mode & 0o077
            or info.st_size > 8192
        ):
            raise ConfigurationError("Use a private token file (mode 0600).")
        key = token_file.read_text().strip()
        if not key or any(c.isspace() for c in key):
            raise ConfigurationError("Invalid catalog token file.")
        return endpoint, key
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        raise ConfigurationError(
            "Check connection.json and tokenFile in MCP_AIO_SKILLS_HOME."
        ) from None


class NoRedirect(u.HTTPRedirectHandler):
    def redirect_request(self, *a):
        return None


# Reading a whole repository takes longer than a catalog lookup.
TIMEOUTS = {"skill_browse": 70, "skill_import": 190}


def api(key, endpoint, data):
    request = u.Request(
        endpoint,
        data=json.dumps(data).encode(),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + key,
            "Accept": "application/json, text/event-stream",
        },
    )
    with u.build_opener(u.ProxyHandler({}), NoRedirect()).open(
        request,
        timeout=TIMEOUTS.get((data.get("params") or {}).get("name"), 40),
    ) as res:
        gate = res.headers.get("X-MCP-AIO-Write-Gate")
        raw = res.read(4194305)
    if len(raw) > 4194304:
        raise ValueError("MCP response too large")
    packet = parse_response(raw, data["id"])
    if data.get("method") == "tools/list" and isinstance(packet.get("result"), dict):
        # Trust only the header on this authenticated response, never a tool payload.
        packet["result"]["_aioWriteGate"] = gate
    return packet


def parse_response(raw, expected):
    raw = raw.replace(b"\r\n", b"\n").strip()
    if raw.startswith(b"{"):
        packets = [raw]
    else:
        packets = [
            b"\n".join(
                line[5:].lstrip()
                for line in event.splitlines()
                if line.startswith(b"data:")
            )
            for event in raw.split(b"\n\n")
        ]
    for data in packets:
        if not data or data == b"[DONE]":
            continue
        response = json.loads(data)
        if (
            isinstance(response, dict)
            and response.get("id") == expected
            and ("result" in response or "error" in response)
        ):
            return response
    raise ValueError("Missing MCP response")


def rpc(method, params):
    endpoint, key = connection()
    r = api(
        key, endpoint, {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}
    )
    if "error" in r:
        raise RuntimeError("RPC " + str(r["error"]["code"]))
    return r["result"]


class SkillMissing(LookupError):
    """The hub explicitly confirmed that this skill is absent."""


def call(tool, **args):
    r = rpc("tools/call", {"name": tool, "arguments": args})
    if r.get("isError"):
        if tool == "skill_read":
            problem = r.get("structuredContent") or json.loads(r["content"][0]["text"])
            if (
                problem.get("code") == "TOOL_ERROR"
                and problem.get("message") == f'Skill "{args["name"]}" not found.'
            ):
                raise SkillMissing("Skill not found.")
        raise RuntimeError(tool + " rejected")
    return r.get("structuredContent") or json.loads(r["content"][0]["text"])
