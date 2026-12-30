import pytest

from backend import app as api


@pytest.fixture()
def client(monkeypatch):
    api.APP.config.update(TESTING=True)
    monkeypatch.setattr(api, "request_windows", {})
    return api.APP.test_client()


def test_health_is_public(client, monkeypatch):
    monkeypatch.setattr(api.shutil, "which", lambda name: f"/usr/bin/{name}" if name in ("ffmpeg", "ffprobe", "deno") else None)
    monkeypatch.setattr(api.importlib.util, "find_spec", lambda _name: object())
    monkeypatch.setattr(api, "bgutil_http_server_available", lambda: True)
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json["status"] == "ok"
    assert response.json["ffmpeg"] is True
    assert response.json["ffprobe"] is True
    assert response.json["deno"] is True
    assert response.json["yt_dlp_ejs"] is True
    assert response.json["curl_cffi"] is True
    assert response.json["bgutil_http_server"] is True
    assert response.json["youtube_po_token_provider"] == api.BGUTIL_PROVIDER_CONFIG
    assert response.json["youtube_player_clients"] == "yt-dlp-default"


def test_health_fails_when_a_media_dependency_is_missing(client, monkeypatch):
    monkeypatch.setattr(api.shutil, "which", lambda name: "/usr/bin/ffmpeg" if name == "ffmpeg" else None)
    monkeypatch.setattr(api.importlib.util, "find_spec", lambda _name: None)
    response = client.get("/api/health")
    assert response.status_code == 503
    assert response.json["status"] == "degraded"


def test_download_api_does_not_require_a_visitor_key(client, monkeypatch):
    monkeypatch.setattr(api, "validate_url", lambda value: value)
    monkeypatch.setattr(api, "MAX_ACTIVE_JOBS", 0)
    response = client.post("/api/jobs", json={"url": "https://youtube.com/watch?v=abcdefghijk"})
    assert response.status_code == 429
    assert "busy" in response.json["error"].lower()


def test_rejects_unsupported_hosts(client):
    response = client.post("/api/info", json={"url": "https://example.org/video.mp4"})
    assert response.status_code == 400
    assert "not currently supported" in response.json["error"]


def test_rejects_non_http_schemes(client):
    response = client.post("/api/info", json={"url": "file:///etc/passwd"})
    assert response.status_code == 400


def test_rejects_custom_ports(monkeypatch):
    monkeypatch.setattr(api.socket, "getaddrinfo", lambda *args: [
        (None, None, None, None, ("142.250.72.14", 0))
    ])
    with pytest.raises(ValueError, match="Custom ports"):
        api.validate_url("https://youtube.com:8443/watch?v=abcdefghijk")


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

@pytest.mark.parametrize("host", [
    "www.instagram.com", "instagr.am",
    "www.tiktok.com", "vm.tiktok.com", "vt.tiktok.com", "m.tiktok.com",
    "www.facebook.com", "m.facebook.com", "fb.watch",
    "x.com", "t.co", "mobile.twitter.com",
    "vimeo.com", "player.vimeo.com",
    "dailymotion.com", "dai.ly", "geo.dailymotion.com",
])
def test_accepts_supported_social_video_hosts(host, monkeypatch):
    monkeypatch.setattr(api.socket, "getaddrinfo", lambda *args: [
        (None, None, None, None, ("142.250.72.14", 0))
    ])
    assert api.validate_url(f"https://{host}/some-public-media").startswith("https://")


def test_download_creation_is_rate_limited(client, monkeypatch):
    monkeypatch.setattr(api, "validate_url", lambda value: value)
    monkeypatch.setattr(api, "MAX_ACTIVE_JOBS", 0)
    for _ in range(5):
        response = client.post("/api/jobs", json={"url": "https://youtube.com/watch?v=abcdefghijk"})
        assert response.status_code == 429
        assert "busy" in response.json["error"].lower()
    limited = client.post("/api/jobs", json={"url": "https://youtube.com/watch?v=abcdefghijk"})
    assert limited.status_code == 429
    assert "limit" in limited.json["error"].lower()


def test_rate_limit_storage_has_a_hard_key_cap(monkeypatch):
    monkeypatch.setattr(api, "request_windows", {})
    monkeypatch.setattr(api, "MAX_RATE_KEYS", 2)
    with api.APP.test_request_context("/"):
        api.request.environ["REMOTE_ADDR"] = "192.0.2.1"
        api.rate_limited("test", 10, 60)
    with api.APP.test_request_context("/"):
        api.request.environ["REMOTE_ADDR"] = "192.0.2.2"
        api.rate_limited("test", 10, 60)
    with api.APP.test_request_context("/"):
        api.request.environ["REMOTE_ADDR"] = "192.0.2.3"
        api.rate_limited("test", 10, 60)
    assert len(api.request_windows) <= 2


def test_ytdlp_ejs_dependency_is_installed():
    assert api.importlib.util.find_spec("yt_dlp_ejs") is not None


def test_mp3_fallback_is_capped_at_360p():
    assert api.MP3_FORMAT_SELECTOR == "bestaudio/best[height<=360]"


def test_ytdlp_uses_bgutil_po_token_provider():
    options = api.ydl_options()
    assert options["extractor_args"]["youtubepot-bgutilhttp"]["base_url"] == "http://127.0.0.1:4416"
    assert "youtube" not in options["extractor_args"]  # Keep yt-dlp's maintained default client set.
    assert api.ydl_options()["extractor_args"]["youtubepot-bgutilhttp"]["base_url"] == "http://127.0.0.1:4416"


def test_video_selector_never_exceeds_requested_maximum_height():
    selector = api.video_format_selector("720")
    assert "bestvideo[height<=720]" in selector
    assert "best[height<=720]" in selector
    assert not selector.endswith("/best")


def test_video_selector_supports_2k_and_4k_caps():
    for quality in ("1440", "2160"):
        selector = api.video_format_selector(quality)
        assert f"bestvideo[height<={quality}]" in selector
        assert f"best[height<={quality}]" in selector



def test_youtube_access_error_is_specific_and_does_not_offer_bypass():
    assert "not caused by your link or selected quality" in api.YOUTUBE_ACCESS_ERROR
    assert "cannot bypass" in api.YOUTUBE_ACCESS_ERROR


@pytest.mark.parametrize("url", [
    "https://youtube.com/watch?v=abcdefghijk",
    "https://www.youtube.com/watch?v=abcdefghijk",
    "https://m.youtube.com/watch?v=abcdefghijk",
    "https://music.youtube.com/watch?v=abcdefghijk",
    "https://youtu.be/abcdefghijk",
    "https://www.youtube-nocookie.com/embed/abcdefghijk",
])
def test_detects_youtube_hosts(url):
    assert api.is_youtube_url(url)


def test_does_not_classify_unrelated_host_as_youtube():
    assert not api.is_youtube_url("https://notyoutube.com/video")


def test_info_cache_round_trip_uses_bounded_local_fallback(monkeypatch):
    monkeypatch.setattr(api, "_redis_checked", True)
    monkeypatch.setattr(api, "_redis_client", None)
    monkeypatch.setattr(api, "_local_info_cache", {})
    payload = {"title": "sample", "formats": []}
    api.set_cached_info("https://youtube.com/watch?v=abcdefghijk", payload)
    assert api.get_cached_info("https://youtube.com/watch?v=abcdefghijk") == payload
    assert api.get_cached_info("https://youtube.com/watch?v=anotherid") is None


def test_info_cache_key_does_not_expose_raw_url():
    key = api.info_cache_key("https://youtube.com/watch?v=abcdefghijk")
    assert key.startswith("aio:media-info:v1:")
    assert "abcdefghijk" not in key


def test_job_history_paginates_and_is_scoped_to_requester(client, monkeypatch):
    monkeypatch.setattr(api, "prune_jobs", lambda: None)
    monkeypatch.setattr(api, "jobs", {
        "one": {"id": "one", "status": "complete", "created": 3, "owner": "127.0.0.1"},
        "two": {"id": "two", "status": "queued", "created": 2, "owner": "127.0.0.1"},
        "three": {"id": "three", "status": "complete", "created": 1, "owner": "192.0.2.5"},
    })
    response = client.get("/api/jobs?page=1&per_page=1")
    assert response.status_code == 200
    assert response.json["total"] == 2
    assert response.json["pages"] == 2
    assert [item["id"] for item in response.json["items"]] == ["one"]
    assert "owner" not in response.json["items"][0]


def test_job_history_rejects_invalid_pagination(client):
    response = client.get("/api/jobs?page=bad")
    assert response.status_code == 400
