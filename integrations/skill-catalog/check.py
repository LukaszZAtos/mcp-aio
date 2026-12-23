import asyncio
import json
import os
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def check():
    async with (
        stdio_client(
            StdioServerParameters(
                command=str(Path(__file__).resolve().with_name("start")),
                env={
                    k: os.environ[k]
                    for k in ("MCP_AIO_SKILLS_HOME",)
                    if k in os.environ
                },
            )
        ) as (r, w),
        ClientSession(r, w) as c,
    ):
        await c.initialize()
        print("Tools:", [x.name for x in (await c.list_tools()).tools])
        for name, args in [
            ("source_list", {}),
            (
                "skill_from_url",
                {
                    "url": "https://github.com/vercel-labs/skills/blob/main/skills/find-skills/SKILL.md"
                },
            ),
            ("skill_search", {"query": "pdf"}),
            (
                "skill_bundle",
                {"repository": "anthropics/skills", "path": "skills/pdf"},
            ),
            (
                "skill_bundle",
                {"repository": "openai/skills", "path": "skills/.curated/pdf"},
            ),
            ("skill_cached", {"query": "pdf"}),
            ("skill_bundle", {"repository": "../bad", "path": "../foo"}),
        ]:
            result = await c.call_tool(name, args)
            data = result.structuredContent or (
                json.loads(result.content[0].text)
                if not result.isError and name != "source_list"
                else {}
            )
            print(
                name,
                result.isError,
                list(data.keys()),
                data.get("files"),
                data.get("unavailable"),
                flush=True,
            )
            if name == "skill_cached":
                assert len(data["receipts"]) >= 2
            if name == "skill_from_url":
                assert data["files"] >= 1
            if name == "skill_search":
                assert all(
                    data["matches"].get(s)
                    for s in ("skills-sh", "openai-curated", "anthropic-skills")
                )
            assert result.isError == bool(args.get("repository") == "../bad")


asyncio.run(check())
