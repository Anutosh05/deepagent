from mcp.server.fastmcp import FastMCP
from backend.persistence import connect

mcp = FastMCP("Order management lab", host="127.0.0.1", port=8001)

@mcp.tool()
def get_order(order_id: str) -> dict:
    """Look up an order by its order ID."""
    # Breakpoint here in run_mcp_server.py to inspect the server side.
    with connect() as db:
        row = db.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        return dict(row) if row else {"error": "Order not found"}

@mcp.tool()
def list_orders() -> list[dict]:
    """List sample orders."""
    with connect() as db:
        return [dict(r) for r in db.execute("SELECT * FROM orders ORDER BY id")]

@mcp.tool()
def search_documents(query: str) -> list[str]:
    """Search the local sample knowledge base."""
    docs = ["Orders may be cancelled before shipping.", "Shipping normally takes three days.",
            "Support tickets are recorded in the local database."]
    return [d for d in docs if query.lower() in d.lower()]

@mcp.tool()
def create_ticket(subject: str, request_id: str) -> dict:
    """Create a support ticket. Reuse request_id to avoid duplicate writes."""
    with connect() as db:
        db.execute("INSERT OR IGNORE INTO tickets(subject,request_id) VALUES (?,?)", (subject, request_id))
        row = db.execute("SELECT * FROM tickets WHERE request_id=?", (request_id,)).fetchone()
        return dict(row)

@mcp.resource("lab://policies/orders")
def order_policy() -> str:
    """Read the sample order policy resource."""
    return "Orders may be cancelled before shipping."

@mcp.prompt()
def review_order(order_id: str) -> str:
    """Provide a reusable order review prompt."""
    return f"Review the status of order {order_id} using the order tools."

@mcp.tool()
def fail_once(key: str) -> str:
    """Fail once for a given key to demonstrate retry behavior."""
    if key not in _seen:
        _seen.add(key)
        raise ValueError("Simulated transient failure")
    return "Recovered"

_seen: set[str] = set()

def main():
    mcp.run(transport="streamable-http")
