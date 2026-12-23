import asyncio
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
        assert len((await c.list_tools()).tools) == 10
        before = await c.call_tool("skill_read", {"name": "find-skills"})
        assert not before.isError
        res = await c.call_tool(
            "skill_import",
            {
                "sourceId": "skills-sh",
                "name": "find-skills",
                "path": "vercel-labs/skills/find-skills",
                "query": "find-skills",
            },
        )
        after = await c.call_tool("skill_read", {"name": "find-skills"})
        print(
            "existing import refused",
            res.isError,
            "unchanged",
            before.content == after.content,
        )
        assert (
            before.content == after.content
            and not res.isError
            and "already present" in res.content[0].text
        )


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--allow-import",
        action="store_true",
        required=True,
        help="Allow writes to the configured skill library",
    )
    parser.parse_args()
    asyncio.run(check())
