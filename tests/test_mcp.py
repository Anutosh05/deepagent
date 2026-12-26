"""Integration tests need run_mcp_server.py on port 8001."""
import os
import pytest
from backend.mcp.client import discover_tools
from backend.mcp.manual import invoke_tool

@pytest.mark.skipif(os.getenv("LAB_MCP_TEST") != "1", reason="Start local MCP server and set LAB_MCP_TEST=1")
@pytest.mark.asyncio
async def test_mcp_discovery_and_read():
    tools = await discover_tools()
    assert "get_order" in [t.name for t in tools]
    result = await invoke_tool("get_order", {"order_id": "ORD-100"})
    assert "ORD-100" in str(result)
