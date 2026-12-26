"""Smoke test a disposable local SwapNexus deployment (stdlib only).

Creates a randomly named synthetic driver. Use an isolated Compose project
or temporary local database; do not run against a real or public database.
"""
import argparse
import http.cookiejar
import json
import secrets
import subprocess
import time
import urllib.error
import urllib.request

ORIGIN = "http://127.0.0.1:8080"
BASE = ORIGIN + "/api"
COOKIE_JAR = http.cookiejar.CookieJar()
OPENER = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(COOKIE_JAR))


def request(path, expected, body=None, method="GET", client=OPENER):
    payload = None if body is None else json.dumps(body).encode()
    headers = {"Accept": "application/json"}
    if method != "GET":
        headers.update({
            "Content-Type": "application/json",
            "Origin": ORIGIN,
            "X-SwapNexus-Request": "1",
        })
    req = urllib.request.Request(BASE + path, data=payload, headers=headers, method=method)
    try:
        with client.open(req, timeout=15) as response:
            status, raw = response.status, response.read()
    except urllib.error.HTTPError as exc:
        status, raw = exc.code, exc.read()
    if status != expected:
        raise AssertionError(f"{method} {path}: expected {expected}, got {status}")
    return json.loads(raw)


def wait_ready():
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        try:
            request("/health", 200)
            return
        except (OSError, ValueError, AssertionError):
            time.sleep(2)
    raise RuntimeError("Backend health did not become ready")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--restart-backend", action="store_true",
                        help="Restart the backend in this disposable Compose project")
    args = parser.parse_args()
    wait_ready()
    with urllib.request.urlopen(ORIGIN + "/", timeout=15) as response:
        if response.status != 200 or "text/html" not in response.headers.get("Content-Type", ""):
            raise AssertionError("Frontend HTML unavailable")
    request("/network", 401)
    username = "smoke_" + secrets.token_hex(6)
    password = secrets.token_urlsafe(24)
    user = request("/auth/signup", 201, {
        "name": "Synthetic CI driver", "username": username, "password": password
    }, "POST")["user"]
    assert user["role"] == "driver"
    assert request("/auth/me", 200)["user"]["id"] == user["id"]
    request("/auth/logout", 200, {}, "POST")
    request("/network", 401)
    assert request("/auth/login", 200, {
        "username": username, "password": password
    }, "POST")["user"]["id"] == user["id"]
    stations = request("/network", 200)["stations"]
    assert len(stations) == 10
    services = request("/service-status", 200)
    assert services["backend"] == services["sqlite"] == services["ml"] == "connected"
    assert services["authRequired"] is True
    request("/stations/reset", 403, {}, "POST")
    if args.restart_backend:
        subprocess.run(["docker", "compose", "restart", "backend"], check=True, timeout=60)
        wait_ready()
        assert request("/auth/me", 200)["user"]["id"] == user["id"]
        request("/network", 200)
    request("/auth/logout", 200, {}, "POST")
    request("/auth/me", 401)
    print("PASS: frontend proxy, signup/login/logout, role enforcement, SQLite, ML health"
          + (", backend restart persistence" if args.restart_backend else ""))


if __name__ == "__main__":
    main()
