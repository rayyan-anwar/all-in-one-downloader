import ipaddress

import pytest

from backend import app as api


@pytest.fixture()
def client():
    api.APP.config.update(TESTING=True)
    return api.APP.test_client()


def test_health_is_public(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json["status"] == "ok"


def test_rejects_unsupported_hosts(client):
    response = client.post("/api/info", json={"url": "https://example.org/video.mp4"})
    assert response.status_code == 400
    assert "not currently supported" in response.json["error"]


def test_rejects_non_http_schemes(client):
    response = client.post("/api/info", json={"url": "file:///etc/passwd"})
    assert response.status_code == 400


def test_blocks_private_dns_results(monkeypatch):
    monkeypatch.setattr(api.socket, "getaddrinfo", lambda *args: [
        (None, None, None, None, ("127.0.0.1", 0))
    ])
    with pytest.raises(ValueError, match="non-public"):
        api.validate_url("https://youtube.com/watch?v=abcdefghijk")


def test_accepts_public_dns_result(monkeypatch):
    monkeypatch.setattr(api.socket, "getaddrinfo", lambda *args: [
        (None, None, None, None, ("142.250.72.14", 0))
    ])
    assert api.validate_url("https://youtube.com/watch?v=abcdefghijk").startswith("https://")


def test_api_key_required_when_configured(client, monkeypatch):
    monkeypatch.setattr(api, "API_TOKEN", "test-secret")
    response = client.post("/api/jobs", json={"url": "https://youtube.com/watch?v=abcdefghijk"})
    assert response.status_code == 401
    assert client.post(
        "/api/jobs",
        json={"url": "https://youtube.com/watch?v=abcdefghijk"},
        headers={"X-API-Key": "test-secret"},
    ).status_code == 202
