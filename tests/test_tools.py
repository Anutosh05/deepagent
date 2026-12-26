from backend.tools.local import calculate, summarize_record

def test_calculator():
    # Breakpoint: tool input validation and execution.
    assert calculate.invoke({"a": 12, "b": 8}) == 96

def test_excerpt():
    assert len(summarize_record.invoke({"text": "a" * 500})) == 300
