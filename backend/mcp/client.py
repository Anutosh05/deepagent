import httpx
from langchain_mcp_adapters.client import MultiServerMCPClient

MCP_URL = "http://127.0.0.1:8001/mcp"


def local_client(**kwargs):
    # Only the lab's loopback transport is independent of system proxy settings.
    return httpx.AsyncClient(trust_env=False, **kwargs)


def make_client(*, retry=False):
    # ToolRetryMiddleware retries exceptions. The adapter normally turns an MCP
    # execution error into an ordinary tool message for the model to handle.
    return MultiServerMCPClient({"orders": {"transport": "streamable_http", "url": MCP_URL,
                                            "httpx_client_factory": local_client}},
                                handle_tool_errors=not retry)

async def discover_tools(*, retry=False):
    return await make_client(retry=retry).get_tools()


async def inspect_protocol():
    from mcp import ClientSession
    from mcp.client.streamable_http import streamablehttp_client
    async with streamablehttp_client(MCP_URL, httpx_client_factory=local_client) as (read, write, _):
        async with ClientSession(read, write) as session:
            await session.initialize()
            resources = await session.list_resources()
            prompts = await session.list_prompts()
            return {"resources": resources.model_dump(mode="json"),
                    "prompts": prompts.model_dump(mode="json")}
