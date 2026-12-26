from backend.mcp.client import make_client

async def invoke_tool(name: str, arguments: dict):
    tools = await make_client().get_tools()
    tool = next((t for t in tools if t.name == name), None)
    if tool is None:
        raise ValueError("Unknown MCP tool")
    # Direct invocation bypasses agent approval middleware. Limit the manual tester to reads.
    if name not in {"get_order", "list_orders", "search_documents"}:
        raise ValueError("Manual tester permits read-only tools")
    return await tool.ainvoke(arguments)
