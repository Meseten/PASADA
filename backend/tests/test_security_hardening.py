"""Security regression tests from the local penetration pass.

These pin the response headers, strict CORS preflight, hidden API schema, and
the bcrypt 72-byte password ceiling. They do not need a database: each case is
answered before any record is touched.
"""

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

import main


client = TestClient(main.app)


def test_lan_caller_cannot_reach_the_app_api():
    # Only the signed sync pull is answered on a LAN address. Everything the
    # app window uses, including auth and bearer-token routes, is loopback.
    remote = TestClient(main.app, client=("192.168.1.50", 55555))
    assert remote.get("/health").status_code == 403
    assert remote.get("/users").status_code == 403
    assert remote.post("/token", json={"username": "x", "password": "y"}).status_code == 403
    # The sync route still reaches its own signature gate, not this block.
    assert remote.get("/api/sync/pull", params={"since": "2000-01-01T00:00:00"}).status_code == 403


def test_health_carries_security_headers():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.headers["X-Content-Type-Options"] == "nosniff"
    assert res.headers["X-Frame-Options"] == "DENY"
    assert res.headers["Referrer-Policy"] == "no-referrer"
    assert res.headers["Cache-Control"] == "no-store"
    assert "frame-ancestors 'none'" in res.headers["Content-Security-Policy"]


def test_foreign_origin_gets_no_cors_headers():
    res = client.get("/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in res.headers
    assert "access-control-allow-private-network" not in res.headers


def test_foreign_preflight_is_refused():
    res = client.options(
        "/users",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert res.status_code == 403
    assert "access-control-allow-origin" not in res.headers


def test_app_origin_preflight_is_allowed():
    res = client.options(
        "/users",
        headers={
            "Origin": "http://tauri.localhost",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert res.status_code == 204
    assert res.headers["access-control-allow-origin"] == "http://tauri.localhost"
    assert res.headers["access-control-allow-private-network"] == "true"


def test_api_schema_is_hidden_by_default():
    # Re-enable only with PASADA_ENABLE_DOCS=1 on a development machine.
    assert client.get("/openapi.json").status_code == 404
    assert client.get("/docs").status_code == 404
    assert client.get("/redoc").status_code == 404


@pytest.mark.parametrize("password", ["short", "A" * 73])
def test_admin_create_rejects_passwords_outside_bcrypt_budget(password):
    with pytest.raises(ValidationError):
        main.UserCreate(
            first_name="A", last_name="B", username="USER", password=password,
            password_confirm=password, role="Clerk",
        )


@pytest.mark.parametrize("password", ["short", "A" * 73])
def test_password_models_share_the_same_budget(password):
    with pytest.raises(ValidationError):
        main.PasswordUpdate(new_password=password)
    with pytest.raises(ValidationError):
        main.AdminPasswordReset(username="USER", new_password=password)


def test_password_models_accept_a_72_byte_password():
    assert len(main.PasswordUpdate(new_password="A" * 72).new_password) == 72
    assert len(main.UserCreate(
        first_name="A", last_name="B", username="USER", password="A" * 72,
        role="Clerk",
    ).password) == 72
