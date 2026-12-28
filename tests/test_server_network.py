from fastapi.testclient import TestClient

from backend.api.app import create_app
from backend.server_config import HOST, PORT, same_origin, trusted_host


def test_network_host_validation():
    assert (HOST, PORT) == ("0.0.0.0", 7986)
    for host in ("127.0.0.1:7986", "localhost:7986", "192.168.1.6:7986", "10.2.3.4:7986", "[::1]:7986"):
        assert trusted_host(host)
    for host in ("example.com:7986", "192.168.1.6.evil.example", "192.168.1.6@evil.example", "", "8.8.8.8:7986"):
        assert not trusted_host(host)
    assert same_origin("http://192.168.1.6:7986", "192.168.1.6:7986")
    assert not same_origin("http://192.168.1.6:8000", "192.168.1.6:7986")


def test_lan_requests_and_cross_origin_rejection(tmp_path):
    with TestClient(create_app(tmp_path / "profiles.sqlite"), base_url="http://192.168.1.6:7986") as client:
        assert client.get("/api/presets", headers={"Origin": "http://192.168.1.6:7986"}).status_code == 200
        assert client.get("/api/presets", headers={"Origin": "http://evil.example"}).status_code == 403
        assert client.get("/api/presets", headers={"Host": "evil.example"}).status_code == 403
