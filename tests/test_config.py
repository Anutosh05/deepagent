from backend.config import SessionConfig

def test_secret_is_excluded():
    config = SessionConfig(api_key="secret-test")
    assert "api_key" not in config.model_dump()
    assert "secret-test" not in repr(config)
