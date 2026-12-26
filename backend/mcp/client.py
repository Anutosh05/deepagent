from langchain_mcp_adapters.client import MultiServerMCPClient

def make_client():
    # Tool calls open sessions through the adapter. The server runs on loopback.
    return MultiServerMCPClient({"orders": {"transport": "streamable_http", "url": "http://127.0.0.1:8001/mcp"}})

async def discover_tools():
    return await make_client().get_tools()


async def inspect_protocol():
    from mcp import ClientSession
    from mcp.client.streamable_http import streamablehttp_client
    async with streamablehttp_client("http://127.0.0.1:8001/mcp") as (read, write, _):
        async with ClientSession(read, write) as session:
            await session.initialize()
            resources = await session.list_resources()
            prompts = await session.list_prompts()
            return {"resources": resources.model_dump(mode="json"),
                    "prompts": prompts.model_dump(mode="json")}
