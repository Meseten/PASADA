"""The auth endpoints answer the app on this computer, not the whole LAN.

Before, every machine on the office Wi-Fi could guess passwords against
/token, claim the first-run account before the office did, or probe which
accounts exist. The app window always connects over loopback, so those calls
are refused unless they come from this machine.
"""

from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import main


def _request(host):
    return SimpleNamespace(client=SimpleNamespace(host=host))


def test_loopback_hosts_are_allowed():
    # Every loopback alias is accepted, so the app window and the two-instance
    # lab tests (127.0.0.2 / 127.0.0.3) keep working.
    for host in ("127.0.0.1", "127.0.0.2", "::1", "localhost"):
        main.require_local_client(_request(host))


def test_test_client_host_is_allowed():
    # Only a test transport reports this host name, so the suite still runs.
    main.require_local_client(_request("testclient"))


@pytest.mark.parametrize("host", ["192.168.1.20", "10.9.9.9", "203.0.113.5", "", "not-an-ip"])
def test_lan_host_is_refused(host):
    with pytest.raises(HTTPException) as exc:
        main.require_local_client(_request(host))
    assert exc.value.status_code == 403
    assert "this computer" in exc.value.detail


def test_missing_client_is_refused():
    with pytest.raises(HTTPException) as exc:
        main.require_local_client(SimpleNamespace(client=None))
    assert exc.value.status_code == 403
