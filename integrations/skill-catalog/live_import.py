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

        async def request(tool, **args):
            result = await c.call_tool(tool, args)
            if result.isError:
                raise RuntimeError(result.content[0].text[:140])
            return result.structuredContent or json.loads(result.content[0].text)

        name = "mcp-builder"
        source = "anthropic-skills"
        entry = (await request("skill_search", sourceId=source, query=name))["matches"][
            source
        ][0]
        assert (
            entry["name"] == name
            and entry["path"] == "skills/mcp-builder"
            and entry["url"].startswith(
                "https://raw.githubusercontent.com/anthropics/skills/"
            )
        )
        bundle = await request(
            "skill_bundle", repository="anthropics/skills", path=entry["path"]
        )
        args = {
            "repository": bundle["repository"],
            "path": bundle["path"],
            "commit": bundle["commit"],
        }
        print("verified files", bundle["files"], flush=True)
        inspect = await request("skill_inspect", **args, limit=16000)
        print("chars", inspect["total"], flush=True)
        for i in range(2):
            receipt = await request(
                "skill_import",
                sourceId=source,
                name=name,
                path=entry["path"],
                query=name,
            )
            print(receipt["status"], flush=True)
            if i:
                assert receipt["status"] == "already present"
        result = await request("skill_read", name=name)
        assert (
            result["name"] == name
            and result["instructions"].strip() == inspect["text"].strip()
        )
        print("instructions read", len(result["instructions"]))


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
