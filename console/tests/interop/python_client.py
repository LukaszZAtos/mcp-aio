#!/usr/bin/env python3
"""Official Python MCP SDK client for the interoperability suite.

Runs the same scenario as the TypeScript client against the built HTTP server
in both protocol versions (2026-07-28 modern, 2025-11-25 legacy) or against
the built stdio entry point. Prints a JSON report so the Node runner can keep
going with the next combination when one fails.
"""
from __future__ import annotations

import argparse
import asyncio
import contextlib
import importlib.metadata
import json
import logging
import os
import platform
import shutil
import sys
import tempfile
import time
import urllib.request
from contextlib import AsyncExitStack
from pathlib import Path
from typing import Any

import httpx2
from mcp import Client
from mcp.client.stdio import StdioServerParameters
from mcp.client.streamable_http import streamable_http_client

MODERN = "2026-07-28"
LEGACY = "2025-11-25"
SLOW_MS = 4000
CANCEL_LIMIT_MS = 2000


def result_text(result: Any) -> str:
    parts: list[str] = []
    for item in getattr(result, "content", None) or []:
        text = getattr(item, "text", None)
        if isinstance(text, str):
            parts.append(text)
    return "\n".join(parts)


def resource_text(result: Any) -> str:
    parts: list[str] = []
    for item in getattr(result, "contents", None) or []:
        text = getattr(item, "text", None)
        if isinstance(text, str):
            parts.append(text)
    return "\n".join(parts)


async def slow_stats(origin: str, request_id: str) -> dict[str, int]:
    def read() -> dict[str, int]:
        with urllib.request.urlopen(f"{origin}/stats/{request_id}", timeout=2) as response:
            return json.loads(response.read().decode("utf-8"))

    try:
        return await asyncio.to_thread(read)
    except Exception:
        return {"hits": 0, "aborts": 0, "completes": 0}


async def wait_for_slow(
    origin: str,
    request_id: str,
    predicate: Any,
    timeout: float,
    label: str,
) -> dict[str, int]:
    deadline = asyncio.get_running_loop().time() + timeout
    last: dict[str, int] = {"hits": 0, "aborts": 0, "completes": 0}
    while asyncio.get_running_loop().time() < deadline:
        last = await slow_stats(origin, request_id)
        if predicate(last):
            return last
        await asyncio.sleep(0.03)
    raise TimeoutError(f"timed out after {timeout} s waiting for {label}; stats={last}")


def make_http_client(token: str) -> httpx2.AsyncClient:
    return httpx2.AsyncClient(
        headers={"Authorization": f"Bearer {token}"},
        timeout=httpx2.Timeout(30.0, read=120.0),
    )


def build_http_client(url: str, token: str, protocol: str) -> tuple[httpx2.AsyncClient, AsyncExitStack, Any]:
    http_client = make_http_client(token)
    transport = streamable_http_client(url, http_client=http_client, terminate_on_close=False)
    mode = "legacy" if protocol == LEGACY else "auto"
    stack = AsyncExitStack()
    client_cm = Client(transport, mode=mode, read_timeout_seconds=30.0)
    return http_client, stack, client_cm


async def close_quietly(awaitable: Any, timeout: float = 2.0) -> None:
    try:
        await asyncio.wait_for(awaitable, timeout=timeout)
    except BaseException:
        pass


async def run_http(args: argparse.Namespace) -> dict[str, Any]:
    expected_version = MODERN if args.protocol == MODERN else LEGACY
    result: dict[str, Any] = {
        "client": "python-sdk",
        "clientVersion": importlib.metadata.version("mcp"),
        "mode": "http",
        "protocolVersion": expected_version,
        "ok": False,
        "steps": [],
        "metrics": {},
        "python": platform.python_version(),
    }
    started = time.perf_counter()
    current_step = "connect"

    async def step(name: str, fn: Any) -> Any:
        nonlocal current_step
        current_step = name
        step_started = time.perf_counter()
        try:
            value = await fn()
        except BaseException as error:
            result["steps"].append(
                {
                    "name": name,
                    "ok": False,
                    "ms": round((time.perf_counter() - step_started) * 1000),
                    "error": f"{type(error).__name__}: {error}",
                }
            )
            current_step = name
            raise
        result["steps"].append({"name": name, "ok": True, "ms": round((time.perf_counter() - step_started) * 1000)})
        return value

    url = f"{args.url}?profile=full"
    http_client: httpx2.AsyncClient | None = None
    stack: AsyncExitStack | None = None
    client: Client | None = None
    try:
        async def do_connect() -> Any:
            nonlocal http_client, stack, client
            http_client, stack, client_cm = build_http_client(url, args.token, expected_version)
            client = await stack.enter_async_context(client_cm)
            version = client.protocol_version
            if version != expected_version:
                raise AssertionError(f"negotiated {version}, expected {expected_version}")
            return client

        await step("connect", do_connect)

        async def do_list_tools() -> Any:
            listed = await client.list_tools()
            names = {tool.name for tool in listed.tools}
            if len(names) < 10:
                raise AssertionError(f"expected a full profile tool list, got {len(names)} tools")
            for required in ("memory_set", "memory_get", "web_fetch"):
                if required not in names:
                    raise AssertionError(f"tools/list is missing {required}")
            return names

        await step("tools/list", do_list_tools)
        key = f"interop/python/{expected_version}/{int(time.time() * 1000)}"
        marker = f"python-interop-{expected_version}"

        async def do_calls() -> None:
            set_result = await client.call_tool("memory_set", {"key": key, "value": marker, "tags": ["interop"]})
            if set_result.is_error:
                raise AssertionError(f"memory_set failed: {result_text(set_result)[:300]}")
            get_result = await client.call_tool("memory_get", {"key": key})
            if get_result.is_error or marker not in result_text(get_result):
                raise AssertionError(f"memory_get did not return the saved value: {result_text(get_result)[:300]}")

        await step("tools/call x2", do_calls)

        async def do_read_resource() -> str:
            read = await client.read_resource("agentenv://manual")
            text = resource_text(read)
            if len(text) < 50:
                raise AssertionError(f"resource agentenv://manual returned {len(text)} chars")
            return text

        await step("resources/read", do_read_resource)

        async def do_cancel() -> None:
            request_id = f"py-cancel-{expected_version}"
            task = asyncio.create_task(
                client.call_tool("web_fetch", {"url": f"{args.slow_origin}/slow/{request_id}?ms={SLOW_MS}"})
            )
            await wait_for_slow(args.slow_origin, request_id, lambda s: s["hits"] >= 1, 3.0, f"slow hit {request_id}")
            if task.done():
                raise AssertionError("the slow tool finished before it could be cancelled")
            aborted_at = time.perf_counter()
            task.cancel()
            cancelled = False
            try:
                await asyncio.wait_for(task, timeout=2.0)
            except asyncio.CancelledError:
                cancelled = True
            except TimeoutError:
                raise AssertionError("call did not end within 2 s after cancelling the task")
            except BaseException:
                # A server-side cancellation error also ends the call; measure it below.
                cancelled = False
            cancel_ms = (time.perf_counter() - aborted_at) * 1000
            result["metrics"]["cancelSettledMs"] = round(cancel_ms)
            if not cancelled:
                # Some transports surface a cancellation error instead of CancelledError; the call still ended quickly.
                if cancel_ms > CANCEL_LIMIT_MS:
                    raise AssertionError(f"cancel took {cancel_ms:.0f} ms")
            if cancel_ms > CANCEL_LIMIT_MS:
                raise AssertionError(f"cancel took {cancel_ms:.0f} ms (limit {CANCEL_LIMIT_MS} ms)")
            stats = await wait_for_slow(
                args.slow_origin, request_id, lambda s: s["aborts"] >= 1, 2.5, f"server abort of {request_id}"
            )
            result["metrics"]["cancelUpstreamAbortMs"] = round((time.perf_counter() - aborted_at) * 1000)
            result["metrics"]["cancelStats"] = stats
            after = await client.list_tools()
            if not after.tools:
                raise AssertionError("tools/list returned no tools after cancellation")

        await step("cancel call", do_cancel)

        async def do_disconnect() -> None:
            nonlocal http_client, stack, client
            if expected_version == LEGACY:
                # Dropping the HTTP client under a live request makes the SDK's
                # transport log its expected teardown traceback; failures still
                # surface through the step result, not through that log.
                logging.getLogger("mcp.client.streamable_http").disabled = True
                request_id = f"py-drop-{expected_version}"
                task = asyncio.create_task(
                    client.call_tool("web_fetch", {"url": f"{args.slow_origin}/slow/{request_id}?ms={SLOW_MS}"})
                )
                await wait_for_slow(args.slow_origin, request_id, lambda s: s["hits"] >= 1, 3.0, f"slow hit {request_id}")
                if task.done():
                    raise AssertionError("the slow tool finished before the stream could be dropped")
                await asyncio.sleep(0.15)
                assert http_client is not None and stack is not None
                # Drop every open connection in the middle of the POST SSE stream.
                await http_client.aclose()
                try:
                    await asyncio.wait_for(task, timeout=1.5)
                except BaseException:
                    pass
                await close_quietly(stack.aclose(), 2.0)
                http_client = None
                stack = None
                client = None
            else:
                listen_cm = client.listen(tools_list_changed=True)
                subscription = await listen_cm.__aenter__()
                if not getattr(getattr(subscription, "honored", None), "tools_list_changed", False):
                    raise AssertionError(f"subscriptions/listen did not honor toolsListChanged: {subscription}")
                await asyncio.sleep(0.15)
                assert http_client is not None and stack is not None
                # Drop the HTTP client under the open SSE listen stream.
                await http_client.aclose()
                with contextlib.suppress(BaseException):
                    await asyncio.wait_for(listen_cm.__aexit__(None, None, None), 1.5)
                await close_quietly(stack.aclose(), 2.0)
                http_client = None
                stack = None
                client = None

        await step("disconnect mid-stream", do_disconnect)

        async def do_reconnect() -> None:
            nonlocal http_client, stack, client
            http_client, stack, client_cm = build_http_client(url, args.token, expected_version)
            client = await stack.enter_async_context(client_cm)
            version = client.protocol_version
            if version != expected_version:
                raise AssertionError(f"reconnected at {version}, expected {expected_version}")
            listed = await client.list_tools()
            if not listed.tools:
                raise AssertionError("tools/list returned no tools after reconnecting")
            if expected_version == MODERN:
                async with client.listen(tools_list_changed=True) as subscription:
                    if not getattr(subscription.honored, "tools_list_changed", False):
                        raise AssertionError(f"reconnected listen not honored: {subscription.honored}")

        await step("reconnect", do_reconnect)
        result["ok"] = True
    except BaseException as error:
        result["ok"] = False
        result["errorStage"] = current_step
        result["error"] = f"{type(error).__name__}: {error}"
    finally:
        if http_client is not None:
            with contextlib.suppress(BaseException):
                await http_client.aclose()
        if stack is not None:
            await close_quietly(stack.aclose(), 2.0)
        result["totalMs"] = round((time.perf_counter() - started) * 1000)
    return result


async def run_stdio(args: argparse.Namespace) -> dict[str, Any]:
    result: dict[str, Any] = {
        "client": "python-sdk",
        "clientVersion": importlib.metadata.version("mcp"),
        "mode": "stdio",
        "protocolVersion": LEGACY,
        "ok": False,
        "steps": [],
        "metrics": {},
        "python": platform.python_version(),
    }
    started = time.perf_counter()
    current_step = "connect"
    home = tempfile.mkdtemp(prefix="mcp-interop-stdio-py-")
    stack = AsyncExitStack()
    client: Client | None = None
    try:
        env = dict(os.environ)
        env["AGENT_ENV_HOME"] = home
        env["AGENT_ENV_WORKSPACE_DIR"] = args.workspace
        env["AGENT_ENV_PROFILE"] = "full"
        params = StdioServerParameters(
            command=args.node,
            args=[args.stdio_path],
            env=env,
            cwd=args.workspace,
        )

        def record(name: str, step_started: float, error: BaseException | None = None) -> None:
            entry: dict[str, Any] = {"name": name, "ok": error is None, "ms": round((time.perf_counter() - step_started) * 1000)}
            if error is not None:
                entry["error"] = f"{type(error).__name__}: {error}"
            result["steps"].append(entry)

        async def run_step(name: str, fn: Any) -> Any:
            nonlocal current_step
            current_step = name
            step_started = time.perf_counter()
            try:
                value = await fn()
            except BaseException as error:
                record(name, step_started, error)
                raise
            record(name, step_started)
            return value

        async def check_connect() -> None:
            nonlocal client
            client = await stack.enter_async_context(Client(params, mode="legacy", read_timeout_seconds=30.0))
            if client.protocol_version != LEGACY:
                raise AssertionError(f"stdio negotiated {client.protocol_version}, expected {LEGACY}")

        await run_step("initialize", check_connect)

        async def check_list() -> None:
            assert client is not None
            listed = await client.list_tools()
            names = {tool.name for tool in listed.tools}
            if "memory_set" not in names or "memory_get" not in names:
                raise AssertionError(f"stdio tools/list missing memory tools (got {len(names)})")

        await run_step("tools/list", check_list)
        key = f"interop/stdio/python/{int(time.time() * 1000)}"
        marker = "python-stdio-interop"

        async def check_calls() -> None:
            assert client is not None
            set_result = await client.call_tool("memory_set", {"key": key, "value": marker})
            if set_result.is_error:
                raise AssertionError(f"stdio memory_set failed: {result_text(set_result)[:300]}")
            get_result = await client.call_tool("memory_get", {"key": key})
            if get_result.is_error or marker not in result_text(get_result):
                raise AssertionError(f"stdio memory_get failed: {result_text(get_result)[:300]}")

        await run_step("tools/call x2", check_calls)

        async def check_resource() -> None:
            assert client is not None
            read = await client.read_resource("agentenv://manual")
            if len(resource_text(read)) < 50:
                raise AssertionError("stdio resource read returned too little text")

        await run_step("resources/read", check_resource)
        result["ok"] = True
    except BaseException as error:
        result["ok"] = False
        result["errorStage"] = current_step
        result["error"] = f"{type(error).__name__}: {error}"
    finally:
        await close_quietly(stack.aclose(), 3.0)
        shutil.rmtree(home, ignore_errors=True)
        result["totalMs"] = round((time.perf_counter() - started) * 1000)
    return result


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["http", "stdio"], required=True)
    parser.add_argument("--protocol", choices=[MODERN, LEGACY], default=LEGACY)
    parser.add_argument("--url", default="")
    parser.add_argument("--token", default="")
    parser.add_argument("--slow-origin", default="")
    parser.add_argument("--stdio-path", default="")
    parser.add_argument("--workspace", default="")
    parser.add_argument("--node", default=shutil.which("node") or "node")
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    if args.mode == "http":
        report = asyncio.run(run_http(args))
    else:
        report = asyncio.run(run_stdio(args))

    Path(args.out).write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(
        f"{report['client']} {report['mode']} {report['protocolVersion']}: "
        f"{'PASS' if report['ok'] else 'FAIL'} ({report.get('totalMs', 0)} ms)"
    )
    if not report["ok"]:
        print(f"  stage={report.get('errorStage')} error={report.get('error')}", file=sys.stderr)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
