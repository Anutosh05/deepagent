import os
import pytest
from backend.config import SessionConfig
from backend.models import create_model

@pytest.mark.live
@pytest.mark.skipif(not os.getenv("LAB_GEMINI_KEY"), reason="Set LAB_GEMINI_KEY for paid live test")
def test_gemini():
    model = create_model(SessionConfig(mode="gemini", api_key=os.environ["LAB_GEMINI_KEY"]))
    assert model.invoke("Reply with hello.").content
