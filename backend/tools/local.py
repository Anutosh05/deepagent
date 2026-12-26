from langchain_core.tools import tool
from backend.debugging.deep_trace import trace_worker

@tool
@trace_worker
def calculate(a: int, b: int) -> int:
    """Multiply two integers."""
    # Breakpoint: inspect arguments after model tool-call parsing.
    return a * b

@tool
@trace_worker
def summarize_record(text: str) -> str:
    """Return a short excerpt of a record."""
    return text[:300]

@tool
@trace_worker
def large_result(lines: int = 100) -> str:
    """Return synthetic lines to study context management."""
    return "\n".join(f"Record {i}: order processing sample." for i in range(min(max(lines, 1), 5000)))

def local_tools():
    return [calculate, summarize_record, large_result]
