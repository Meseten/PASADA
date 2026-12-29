import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import pytest
from datetime import datetime
import time as _time
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text as _sql_text
from sqlalchemy.orm import sessionmaker
from passlib.context import CryptContext
from concurrent.futures import ThreadPoolExecutor

from main import app, get_db
from database import Base, User, FranchiseRecord, AuditLog, get_pht_now

TEST_DB_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "test_api.db"))
SQLALCHEMY_DATABASE_URL = f"sqlite:///{TEST_DB_PATH}"

# FIX: Removed StaticPool. SQLAlchemy will now correctly handle threaded writes to the physical file.
engine = create_engine(
    SQLALCHEMY_DATABASE_URL, 
    connect_args={"check_same_thread": False, "timeout": 30}
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()

# The override is installed by an autouse module fixture BELOW, and removed
# again at module teardown. It used to be installed at import time with no
# restore — a permanent leak into every later module in the same pytest
# process, which silently retargeted test_two_database_sync's "production
# database" step at this module's disposable test file (no-such-table).
client = TestClient(app)

@pytest.fixture(scope="module", autouse=True)
def _use_test_db_and_clean_override():
    previous = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = override_get_db
    yield
    if previous is None:
        app.dependency_overrides.pop(get_db, None)
    else:
        app.dependency_overrides[get_db] = previous

@pytest.fixture(scope="module", autouse=True)
def setup_and_teardown_db():
    if os.path.exists(TEST_DB_PATH):
        try:
            os.remove(TEST_DB_PATH)
        except OSError:
            pass
        
    Base.metadata.create_all(bind=engine)
    
    # Seed initial test user directly to bypass any HTTP overhead
    db = TestingSessionLocal()
    pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
    test_user = User(
        first_name="TEST",
        last_name="ADMIN",
        username="TEST ADMIN",
        password_hash=pwd_context.hash("password123"),
        role="Admin"
    )
    db.add(test_user)
    db.commit()
    db.close()
    
    yield  
    
    engine.dispose()
    if os.path.exists(TEST_DB_PATH):
        try:
            os.remove(TEST_DB_PATH)
        except OSError:
            pass

def get_auth_token():
    response = client.post("/token", json={"username": "TEST ADMIN", "password": "password123"})
    return response.json()["access_token"]

# --- 1. SYSTEM & HEALTH TESTS ---
def test_health_endpoint():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "online"}

def test_system_network_status():
    token = get_auth_token()
    response = client.get("/system/network", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200
    assert "local_ip" in response.json()

def test_system_network_requires_auth():
    # 25010 Security: network info (IP + connected peers) must not be readable
    # by unauthenticated callers on the LAN.
    response = client.get("/system/network")
    assert response.status_code in (401, 403)

# --- ROUTE DATA (Route Info card prefill) ---
def test_get_route_data_defaults_to_unset():
    # A route with nothing saved yet reports no values. The ML engine's
    # 5000 / 5.0 are internal defaults and must NOT be shown as if the
    # office entered them.
    token = get_auth_token()
    response = client.get("/route_data/NO_SUCH_ROUTE_XYZ", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200
    body = response.json()
    assert body == {"exists": False, "daily_boardings": None,
                    "population": None, "road_length_km": None}

def test_get_route_data_roundtrip():
    # Save via POST, read back via GET: exactly what the dashboard's
    # Route Info inputs display.
    token = get_auth_token()
    post = client.post(
        "/route_data/RT_ROUNDTRIP",
        json={"daily_boardings": 1800, "population": 7321, "road_length_km": 4.2},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert post.status_code == 200
    got = client.get("/route_data/RT_ROUNDTRIP", headers={"Authorization": f"Bearer {token}"})
    assert got.status_code == 200
    body = got.json()
    assert body["exists"] is True
    assert body["daily_boardings"] == 1800
    assert body["population"] == 7321
    assert body["road_length_km"] == 4.2


def test_boardings_save_leaves_census_figures_alone():
    # The dashboard now sends only the boarding count. Saving it must not wipe
    # the population and road length already on record.
    token = get_auth_token()
    client.post("/route_data/RT_KEEP_CENSUS",
                json={"daily_boardings": 900, "population": 4000, "road_length_km": 3.0},
                headers={"Authorization": f"Bearer {token}"})
    client.post("/route_data/RT_KEEP_CENSUS",
                json={"daily_boardings": 1200},
                headers={"Authorization": f"Bearer {token}"})
    body = client.get("/route_data/RT_KEEP_CENSUS",
                      headers={"Authorization": f"Bearer {token}"}).json()
    assert body["daily_boardings"] == 1200
    assert body["population"] == 4000
    assert body["road_length_km"] == 3.0

def test_get_route_data_requires_auth():
    response = client.get("/route_data/BATODA")
    assert response.status_code in (401, 403)

# --- 2. AUTHENTICATION & USER TESTS ---
def test_login_success():
    response = client.post("/token", json={"username": "TEST ADMIN", "password": "password123"})
    assert response.status_code == 200
    data = response.json()
    assert "access_token" in data
    assert data["role"] == "Admin"

def test_login_invalid_credentials():
    response = client.post("/token", json={"username": "TEST ADMIN", "password": "wrongpassword"})
    assert response.status_code == 400
    # May nakalagay na bilang ng natitirang attempts bago mag-lock
    assert "Incorrect credentials" in response.json()["detail"]

def test_login_rate_limit_and_lockout():
    """5 sunod-sunod na maling password = naka-lock ang account sa 15 minuto.
    Habang naka-lock, 429 ang sagot kahit TAMANG password pa ang ibigay.
    """
    from main import _login_attempts, _login_lock, LOGIN_MAX_ATTEMPTS, LOGIN_LOCKOUT_SECONDS

    assert LOGIN_MAX_ATTEMPTS == 5
    assert LOGIN_LOCKOUT_SECONDS == 15 * 60

    victim = "TEST ADMIN"
    # Linisin ang shared counter bago magsimula (gagamitin din ito ng ibang tests)
    with _login_lock:
        _login_attempts.pop(victim, None)

    # 1. Bago umabot sa limit: 400 pa rin ang maling password, may remaining count
    for i in range(LOGIN_MAX_ATTEMPTS - 1):
        r = client.post("/token", json={"username": victim, "password": "wrongpass"})
        assert r.status_code == 400, f"Attempt {i + 1} should still be 400"
        assert str(LOGIN_MAX_ATTEMPTS - (i + 1)) in r.json()["detail"]

    # 2. Ika-5 maling attempt: nag-lock na (429)
    r = client.post("/token", json={"username": victim, "password": "wrongpass"})
    assert r.status_code == 429
    assert "locked" in r.json()["detail"].lower()

    # 3. Kahit TAMANG password, 429 pa rin habang may lock — hindi dapat kayang
    #    lampasan ng brute-force ang lock sa pamamagitan ng paghula ng password.
    r = client.post("/token", json={"username": victim, "password": "password123"})
    assert r.status_code == 429

    # 4. May audit log na nagtatala ng lock event
    db = TestingSessionLocal()
    lock_logs = db.query(AuditLog).filter(AuditLog.action == "LOGIN_LOCKED").all()
    db.close()
    assert len(lock_logs) >= 1
    assert lock_logs[-1].clerk_name == victim

    # Iwanan sa malinis na state ang shared counter + ang DB mirror bago ang
    # susunod na tests (main.py's success path also clears the mirror).
    with _login_lock:
        _login_attempts.pop(victim, None)
    db = TestingSessionLocal()
    db.execute(_sql_text("DELETE FROM login_lockouts"))
    db.commit()
    db.close()

def test_login_success_resets_failure_counter():
    """Ang maling attempt na sinusundan ng TAMANG login ay hindi dapat umipon.
    Dapat makaka-login pa rin ang user pagkatapos ng ilang (mali tapos tama)."""
    from main import _login_attempts, _login_lock

    victim = "TEST ADMIN"
    with _login_lock:
        _login_attempts.pop(victim, None)

    # Mali, tapos tama, paulit-ulit — hindi dapat umabot sa lock
    for _ in range(7):
        client.post("/token", json={"username": victim, "password": "wrongpass"})
        r = client.post("/token", json={"username": victim, "password": "password123"})
        assert r.status_code == 200

    # Walang natirang failure count
    with _login_lock:
        assert victim not in _login_attempts

    with _login_lock:
        _login_attempts.pop(victim, None)

# --- LOGIN LOCKOUT SURVIVES RESTART ---
# 25010 Security: dati, RAM-only ang lockout — restart ng backend ang sagot
# ng attacker sa lock. Ngayon, ang aktibong lock ay naka-mirror sa SQLite
# (login_lockouts table, wall-clock time) at binabasa muli pagkatapos ng
# restart, kaya hindi na maikakarga ang brute-force sa pamamagitan ng restart.

def _wipe_lock_state(victim: str):
    """Nililinis ang RAM counter at ang login_lockouts mirror."""
    from main import _login_attempts, _login_lock
    with _login_lock:
        _login_attempts.pop(victim, None)
    db = TestingSessionLocal()
    # Ang mirror table ay inililikha lang ng unang failed login sa isang
    # bagong database, kaya siguraduhing mayroon nito bago mag-DELETE.
    db.execute(_sql_text(
        "CREATE TABLE IF NOT EXISTS login_lockouts ("
        "username VARCHAR PRIMARY KEY, failed_count INTEGER NOT NULL DEFAULT 0, locked_until REAL)"
    ))
    db.execute(_sql_text("DELETE FROM login_lockouts"))
    db.commit()
    db.close()

def test_login_lockout_persists_across_restart():
    """Limang maling password = lock. Simulated restart (malinis na RAM counter)
    ay hindi dapat makapag-reset ng lock: susunod na attempt ay 429 pa rin,
    kahit TAMANG password pa."""
    from main import _login_attempts, _login_lock

    victim = "TEST ADMIN"
    _wipe_lock_state(victim)

    # 1. Limang maling password = lock (RAM + DB mirror)
    for _ in range(5):
        r = client.post("/token", json={"username": victim, "password": "wrongpass"})
    assert r.status_code == 429

    # 2. Ang mirror ay nasa DB na (aktibong lock, wall-clock)
    db = TestingSessionLocal()
    row = db.execute(
        _sql_text("SELECT failed_count, locked_until FROM login_lockouts WHERE username = :u"),
        {"u": victim},
    ).fetchone()
    db.close()
    assert row is not None
    assert int(row[0]) >= 5
    assert float(row[1]) > _time.time()

    # 3. Simulated restart: walang natira sa RAM counter
    with _login_lock:
        _login_attempts.pop(victim, None)

    # 4. Tamang password man o mali: 429 pa rin, galing sa DB
    r = client.post("/token", json={"username": victim, "password": "password123"})
    assert r.status_code == 429
    r = client.post("/token", json={"username": victim, "password": "wrongpass"})
    assert r.status_code == 429

    # 5. Ang audit log ay nagtatala pa rin ng blocked attempt pagkatapos ng restart
    db = TestingSessionLocal()
    blocked = db.query(AuditLog).filter(
        AuditLog.action == "LOGIN_BLOCKED", AuditLog.clerk_name == victim
    ).all()
    db.close()
    assert len(blocked) >= 1

    _wipe_lock_state(victim)

def test_login_success_clears_db_lock_mirror():
    """Pagkatapos ng matagumpay na login, dapat walang natirang lock sa DB
    mirror — hindi dapat ma-stuck ang lehitimong user sa lumang lock."""
    from main import _login_attempts

    victim = "TEST ADMIN"
    _wipe_lock_state(victim)

    # I-lock muna (4 mali sapat na para may failure count, hindi pa lock)
    for _ in range(4):
        client.post("/token", json={"username": victim, "password": "wrongpass"})

    # Ma-unlock: tamang password (this also proves the pre-restart path)
    r = client.post("/token", json={"username": victim, "password": "password123"})
    assert r.status_code == 200

    # Ang DB mirror ay walang laman para sa user na ito
    db = TestingSessionLocal()
    row = db.execute(
        _sql_text("SELECT failed_count, locked_until FROM login_lockouts WHERE username = :u"),
        {"u": victim},
    ).fetchone()
    db.close()
    assert row is None

    _wipe_lock_state(victim)

def test_signup_bootstrap_only():
    """25010 Security: signup is first-run bootstrap. The fixture already seeds an
    account, so every signup from here must answer 403 — an open endpoint would let
    any device on the LAN mint logins. Server-local admin promotes via the users
    table; admins then create Clerks in-app."""
    r = client.post("/signup", json={
        "first_name": "CLERK",
        "last_name": "USER",
        "username": "CLERK USER",
        "password": "clerkpassword123",
        "role": "Clerk"
    })
    assert r.status_code == 403
    # The locked door must also actually keep the account from existing.
    db = TestingSessionLocal()
    ghost = db.query(User).filter(User.username == "CLERK USER").first()
    db.close()
    assert ghost is None

# --- 3. FRANCHISE OPERATOR CRUD TESTS ---
def test_create_operator_and_auto_sbn():
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}
    
    payload = {
        "sbn_no": "",
        "operator_name": "JUAN DELA CRUZ",
        "address": "MARAGONDON, CAVITE",
        "motor_no": "MTR-10001",
        "chassis_no": "CHS-20002",
        "make": "HONDA",
        "plate_no": "123-ABC",
        "route": "BATODA",
        "driving_route": "POBLACION",
        "issue_date": "",
        "valid_until": ""
    }
    
    response = client.post("/franchise/", json=payload, headers=headers)
    assert response.status_code == 200
    assert response.json()["status"] == "success"

def test_change_motor_auto_date_fallback():
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}
    
    # 1. Create initial operator
    create_res = client.post("/franchise/", json={
        "sbn_no": "BAT-001",
        "operator_name": "PEDRO PENDUKO",
        "address": "NAIC, CAVITE",
        "motor_no": "OLD-MOTOR",
        "chassis_no": "OLD-CHASSIS",
        "make": "KAWASAKI",
        "plate_no": "555-XYZ",
        "route": "BATODA"
    }, headers=headers)
    assert create_res.status_code == 200
    
    # Find the record we just created (other tests leave rows on this route too).
    get_res = client.get("/franchise/route/BATODA", headers=headers)
    records = get_res.json()
    created = next(r for r in records if r["operator_name"] == "PEDRO PENDUKO")
    record_id = created["id"]
    
    # 2. Edit Motor Spec with blank manual dates
    update_payload = {
        "original_sbn_no": created["sbn_no"],
        "sbn_no": "BAT-001",
        "operator_name": "PEDRO PENDUKO",
        "address": "NAIC, CAVITE",
        "motor_no": "NEW-MOTOR-999", 
        "chassis_no": "OLD-CHASSIS",
        "make": "KAWASAKI",
        "plate_no": "555-XYZ",
        "route": "BATODA",
        "issue_date": "", 
        "valid_until": "" 
    }
    
    update_res = client.put(f"/franchise/{record_id}", json=update_payload, headers=headers)
    assert update_res.status_code == 200
    
    verify_res = client.get("/franchise/route/BATODA", headers=headers)
    updated_rec = next(r for r in verify_res.json() if r["id"] == record_id)
    assert updated_rec["motor_no"] == "NEW-MOTOR-999"
    assert updated_rec["issue_date"] is not None

def test_delete_single_operator():
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}
    
    client.post("/franchise/", json={
        "sbn_no": "BAT-002", "operator_name": "MARIA CLARA",
        "address": "CAVITE", "motor_no": "M1", "chassis_no": "C1",
        "make": "YAMAHA", "plate_no": "111-AAA", "route": "BATODA"
    }, headers=headers)
    
    del_res = client.delete("/api/operators/BAT-002", headers=headers)
    assert del_res.status_code == 200
    
    get_res = client.get("/franchise/route/BATODA", headers=headers)
    # NOTE: hindi na tito naka-assume na empty ang route kasi may ibang test
    # sa module na nag-iwan ng record (BAT-001). Basta siguraduhin lang natin
    # na wala na yung BAT-002 pagkatapos ng delete.
    remaining_sbns = [r["sbn_no"] for r in get_res.json()]
    assert all(not s.startswith("BAT-002") for s in remaining_sbns)

def test_delete_by_base_sbn_with_year_suffix():
    """Dati 404 kapag hinanap mo yung BAT-002 pero naka-store as BAT-002-26.
    Dapat mahahanap pa rin yung year-suffixed version.
    """
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}
    
    client.post("/franchise/", json={
        "sbn_no": "BAT-005", "operator_name": "JUAN TAMA",
        "address": "BANCAAN", "motor_no": "M5", "chassis_no": "C5",
        "make": "HONDA", "plate_no": "555-AAA", "route": "BATODA"
    }, headers=headers)
    
    # i-delete using yung base SBN lang (walang year suffix)
    del_res = client.delete("/api/operators/BAT-005", headers=headers)
    assert del_res.status_code == 200
    
    remaining = client.get("/franchise/route/BATODA", headers=headers).json()
    assert all(not r["sbn_no"].startswith("BAT-005") for r in remaining)

def test_edit_name_is_not_change_motor():
    """Yung client complaint: pag nag-edit lang ng pangalan (o plate/route),
    hindi dapat ma-count as change motor at hindi dapat magbago yung Date Issued.
    """
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}
    
    create_res = client.post("/franchise/", json={
        "sbn_no": "CM-001", "operator_name": "PEDRO ORIGINAL",
        "address": "PAL.CENTRAL", "motor_no": "CM-MTR-1", "chassis_no": "CM-CHS-1",
        "make": "HONDA", "plate_no": "CM-111", "route": "CNTODA",
        "issue_date": "2026-03-15", "valid_until": "2026-12-31"
    }, headers=headers)
    assert create_res.status_code == 200
    
    records = client.get("/franchise/route/CNTODA", headers=headers).json()
    target = next(r for r in records if r["sbn_no"].startswith("CM-001"))
    original_issue = target["issue_date"]
    
    # edit name lang, walang galaw sa motor specs
    edit_res = client.put(f"/franchise/{target['id']}", json={
        "sbn_no": target["sbn_no"], "operator_name": "PEDRO BINAGO ANG PANGALAN",
        "address": "PALANGUE CENTRAL", "motor_no": "CM-MTR-1", "chassis_no": "CM-CHS-1",
        "make": "HONDA", "plate_no": "CM-111", "route": "CNTODA",
        "issue_date": "", "valid_until": ""
    }, headers=headers)
    assert edit_res.status_code == 200
    
    # dapat hindi na-touch yung date issued
    assert edit_res.json()["issue_date"] == original_issue
    
    # at walang CHANGE_MOTOR na nailagay sa logs para sa record na to
    logs_res = client.get(f"/logs/record/{target['id']}", headers=headers)
    actions = [log["action"] for log in logs_res.json()]
    assert "CHANGE_MOTOR" not in actions

def test_real_change_motor_updates_date():
    """Pag motor spec talaga ang pinagbago, saka lang dapat mag-inject ng bagong date.
    """
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}
    
    client.post("/franchise/", json={
        "sbn_no": "CM-002", "operator_name": "MARIA MOTOR",
        "address": "TIM.BALSAHAN", "motor_no": "CM-MTR-2", "chassis_no": "CM-CHS-2",
        "make": "YAMAHA", "plate_no": "CM-222", "route": "CNTODA",
        "issue_date": "2025-03-15", "valid_until": "2025-12-31"
    }, headers=headers)
    
    records = client.get("/franchise/route/CNTODA", headers=headers).json()
    target = next(r for r in records if r["sbn_no"].startswith("CM-002"))
    
    # palitan yung motor number - dapat mag-inject ng date today
    edit_res = client.put(f"/franchise/{target['id']}", json={
        "sbn_no": target["sbn_no"], "operator_name": "MARIA MOTOR",
        "address": "TIMALAN BALSAHAN", "motor_no": "CM-MTR-NEW", "chassis_no": "CM-CHS-2",
        "make": "YAMAHA", "plate_no": "CM-222", "route": "CNTODA",
        "issue_date": "", "valid_until": ""
    }, headers=headers)
    assert edit_res.status_code == 200
    
    returned_issue = edit_res.json()["issue_date"]
    assert returned_issue is not None
    # dapat today na yung date, hindi na yung 2025
    # The app stamps dates in Philippine time, so the test must use the same
    # clock. datetime.now() is the runner's UTC clock, and it is still the
    # previous day from 16:00 UTC onward.
    assert returned_issue.startswith(str(get_pht_now().year))
    
    # may CHANGE_MOTOR na log entry na dapat
    logs_res = client.get(f"/logs/record/{target['id']}", headers=headers)
    actions = [log["action"] for log in logs_res.json()]
    assert "CHANGE_MOTOR" in actions

def test_suffix_drift_edit_is_not_renewal():
    """Yung huling client complaint: kahit anong edit (pangalan lang hal.),
    nagiging RENEWAL daw at nagbabago ang date. Nangyayari yun kapag iba ang
    stored SBN suffix sa display (hal. backdated record: stored 'RD-001-26'
    pero dahil 2025 na ang issue date, 'RD-001-25' ang nakikita ng user sa
    listahan/modal). Dapat walang RENEWAL, walang CHANGE_MOTOR, at manatili
    yung original na dates kapag ganito ang scenario.
    """
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}

    create_res = client.post("/franchise/", json={
        "sbn_no": "RD-001", "operator_name": "RENZO DRIFT",
        "address": "BANCAAN", "motor_no": "RD-M1", "chassis_no": "RD-C1",
        "make": "HONDA", "plate_no": "RD-111", "route": "BATODA",
        "issue_date": "2026-03-15", "valid_until": "2026-12-31"
    }, headers=headers)
    assert create_res.status_code == 200
    stored_sbn = create_res.json()["sbn_no"]
    assert stored_sbn == "RD-001-26"

    # I-backdate natin direkt sa DB (gaya ng nangyayari sa restore/backdate
    # na flow) para magkaiba ang stored suffix sa display suffix.
    db = TestingSessionLocal()
    rec = db.query(FranchiseRecord).filter(FranchiseRecord.sbn_no == "RD-001-26").first()
    assert rec is not None
    rec.issue_date = datetime(2025, 3, 15)
    rec.valid_until = datetime(2025, 12, 31)
    db.commit()
    db.close()

    records = client.get("/franchise/route/BATODA", headers=headers).json()
    target = next(r for r in records if r["sbn_no"].startswith("RD-001"))
    # display dapat 'RD-001-25' ngayon (issue-year based), iba sa stored 'RD-001-26'
    assert target["sbn_no"] == "RD-001-25"

    # edit NAME lang, sabit sa payload yung display SBN — eksakto gaya ng
    # ginagawa ng modal (sbn_no at original_sbn_no na pareho ang laman)
    edit_res = client.put(f"/franchise/{target['id']}", json={
        "sbn_no": "RD-001-25", "original_sbn_no": "RD-001-25",
        "operator_name": "RENZO DRIFT JR",
        "address": "BANCAAN", "motor_no": "RD-M1", "chassis_no": "RD-C1",
        "make": "HONDA", "plate_no": "RD-111", "route": "BATODA",
        "issue_date": "", "valid_until": ""
    }, headers=headers)
    assert edit_res.status_code == 200

    # dates dapat preserved, hindi napalitan ng date-today
    body = edit_res.json()
    assert body["issue_date"].startswith("2025-03-15")
    assert body["valid_until"].startswith("2025-12-31")

    logs_res = client.get(f"/logs/record/{target['id']}", headers=headers)
    actions = [log["action"] for log in logs_res.json()]
    assert "RENEWAL" not in actions
    assert "CHANGE_MOTOR" not in actions
    assert "EDIT_RECORD" in actions

def test_genuine_sbn_edit_still_triggers_renewal():
    """Kabalikan ng test sa taas: kung TALAGANG binago ng user ang SBN sa modal
    (hal. BA-001-25 -> BA-0010-26), dapat mag-fire pa rin ang renewal branch at
    ma-inject yung date today. Hindi dapat nasira ng suffix-drift fix yung totoong
    renewal flow.
    """
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}

    client.post("/franchise/", json={
        "sbn_no": "RD-002", "operator_name": "RODANTE GENUINE",
        "address": "BANCAAN", "motor_no": "RD-M2", "chassis_no": "RD-C2",
        "make": "HONDA", "plate_no": "RD-222", "route": "BATODA",
        "issue_date": "2025-03-15", "valid_until": "2025-12-31"
    }, headers=headers)

    records = client.get("/franchise/route/BATODA", headers=headers).json()
    target = next(r for r in records if r["sbn_no"].startswith("RD-002"))

    # binago talaga ang SBN sa modal (renewal), walang manual dates
    edit_res = client.put(f"/franchise/{target['id']}", json={
        "sbn_no": "RD-003-26", "original_sbn_no": target["sbn_no"],
        "operator_name": "RODANTE GENUINE",
        "address": "BANCAAN", "motor_no": "RD-M2", "chassis_no": "RD-C2",
        "make": "HONDA", "plate_no": "RD-222", "route": "BATODA",
        "issue_date": "", "valid_until": ""
    }, headers=headers)
    assert edit_res.status_code == 200

    body = edit_res.json()
    assert body["issue_date"] is not None
    assert body["issue_date"].startswith(str(get_pht_now().year))

    logs_res = client.get(f"/logs/record/{body.get('id', target['id'])}", headers=headers)
    actions = [log["action"] for log in logs_res.json()]
    assert "RENEWAL" in actions

def test_address_abbreviation_expansion():
    """Yung PAL.CENTRAL / TIM.BALSAHAN na pa-shortcut na address, dapat
    nafa-expand automatically sa full barangay name.
    """
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}
    
    create_res = client.post("/franchise/", json={
        "sbn_no": "ADR-001", "operator_name": "ADDRESS TEST",
        "address": "PAL.CENTRAL", "motor_no": "AD-M1", "chassis_no": "AD-C1",
        "make": "HONDA", "plate_no": "AD-111", "route": "PAL1TODA"
    }, headers=headers)
    assert create_res.status_code == 200
    
    records = client.get("/franchise/route/PAL1TODA", headers=headers).json()
    target = next(r for r in records if r["sbn_no"].startswith("ADR-001"))
    assert target["address"] == "PALANGUE CENTRAL"
    
    # pati yung may suffix na, dapat hindi madoble
    create_res2 = client.post("/franchise/", json={
        "sbn_no": "ADR-002", "operator_name": "ADDRESS TEST 2",
        "address": "TIM.BALSAHAN, NAIC, CAVITE", "motor_no": "AD-M2", "chassis_no": "AD-C2",
        "make": "HONDA", "plate_no": "AD-222", "route": "PAL1TODA"
    }, headers=headers)
    assert create_res2.status_code == 200
    
    records2 = client.get("/franchise/route/PAL1TODA", headers=headers).json()
    target2 = next(r for r in records2 if r["sbn_no"].startswith("ADR-002"))
    assert target2["address"] == "TIMALAN BALSAHAN, NAIC, CAVITE"

    # BALSAHAN is its own barangay in Naic (PSGC 0402115002). A plain
    # BALSAHAN entry must stay BALSAHAN and must never become TIMALAN
    # BALSAHAN, which is a different barangay (PSGC 0402115031).
    create_res3 = client.post("/franchise/", json={
        "sbn_no": "ADR-003", "operator_name": "BALSAHAN OPERATOR",
        "address": "BALSAHAN", "motor_no": "AD-M3", "chassis_no": "AD-C3",
        "make": "HONDA", "plate_no": "AD-333", "route": "NCTODA"
    }, headers=headers)
    assert create_res3.status_code == 200
    records3 = client.get("/franchise/route/NPTODA", headers=headers).json()
    target3 = next(r for r in records3 if r["sbn_no"].startswith("ADR-003"))
    assert target3["address"] == "BALSAHAN"

    create_res4 = client.post("/franchise/", json={
        "sbn_no": "ADR-004", "operator_name": "BALSAHAN SUFFIX OPERATOR",
        "address": "BALSAHAN, NAIC, CAVITE", "motor_no": "AD-M4", "chassis_no": "AD-C4",
        "make": "HONDA", "plate_no": "AD-444", "route": "NPTODA"
    }, headers=headers)
    assert create_res4.status_code == 200
    records4 = client.get("/franchise/route/NPTODA", headers=headers).json()
    target4 = next(r for r in records4 if r["sbn_no"].startswith("ADR-004"))
    assert target4["address"] == "BALSAHAN, NAIC, CAVITE"

    # Editing a BALSAHAN record must keep the address as BALSAHAN too.
    edit_res = client.put(f"/franchise/{target3['id']}", json={
        "sbn_no": target3["sbn_no"], "original_sbn_no": target3["sbn_no"],
        "operator_name": "BALSAHAN OPERATOR EDIT", "address": "BALSAHAN, NAIC, CAVITE",
        "motor_no": "AD-M3", "chassis_no": "AD-C3", "make": "HONDA",
        "plate_no": "AD-333", "route": "NPTODA", "issue_date": "", "valid_until": ""
    }, headers=headers)
    assert edit_res.status_code == 200
    records3b = client.get("/franchise/route/NPTODA", headers=headers).json()
    target3b = next(r for r in records3b if r["sbn_no"].startswith("ADR-003"))
    assert target3b["address"] == "BALSAHAN, NAIC, CAVITE"

def test_balsahan_history_repair_only_touches_balsahan_changed_records():
    """Records whose edit history shows BALSAHAN before becoming TIMALAN
    BALSAHAN must be restored to BALSAHAN. Genuine Timalan Balsahan records
    and records with no BALSAHAN history must stay unchanged.
    """
    import json as _json
    from main import repair_balsahan_addresses_from_history

    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}

    # 1. A record that used to be BALSAHAN, then became TIMALAN BALSAHAN.
    client.post("/franchise/", json={
        "sbn_no": "HIS-001", "operator_name": "BALSAHAN HISTORY",
        "address": "TIMALAN BALSAHAN", "motor_no": "HS-M1", "chassis_no": "HS-C1",
        "make": "HONDA", "plate_no": "HS-111", "route": "NPTODA"
    }, headers=headers)
    r1 = next(r for r in client.get("/franchise/route/NPTODA", headers=headers).json()
              if r["sbn_no"].startswith("HIS-001"))

    # 2. A genuine Timalan Balsahan record with old Timalan history.
    client.post("/franchise/", json={
        "sbn_no": "HIS-002", "operator_name": "GENUINE TIMALAN",
        "address": "TIM.BALSAHAN", "motor_no": "HS-M2", "chassis_no": "HS-C2",
        "make": "HONDA", "plate_no": "HS-222", "route": "NPTODA"
    }, headers=headers)
    r2 = next(r for r in client.get("/franchise/route/NPTODA", headers=headers).json()
              if r["sbn_no"].startswith("HIS-002"))

    db = TestingSessionLocal()
    rec1 = db.query(FranchiseRecord).filter(FranchiseRecord.id == r1["id"]).first()
    rec2 = db.query(FranchiseRecord).filter(FranchiseRecord.id == r2["id"]).first()
    # Simulate the old bug: the stored address is now TIMALAN BALSAHAN, but
    # an earlier edit snapshot carries the plain BALSAHAN address.
    rec1.address = "TIMALAN BALSAHAN, NAIC, CAVITE"
    db.add(AuditLog(
        clerk_name="TEST ADMIN", action="EDIT_RECORD", target_id=rec1.id,
        target_route="NPTODA", details="old edit",
        before_values=_json.dumps({"address": "BALSAHAN, NAIC, CAVITE", "sbn_no": rec1.sbn_no}),
    ))
    # The genuine record also has an edit snapshot, but its old address was
    # TIMALAN BALSAHAN, not plain BALSAHAN.
    rec2.address = "TIMALAN BALSAHAN, NAIC, CAVITE"
    db.add(AuditLog(
        clerk_name="TEST ADMIN", action="EDIT_RECORD", target_id=rec2.id,
        target_route="NPTODA", details="old edit",
        before_values=_json.dumps({"address": "TIMALAN BALSAHAN, NAIC, CAVITE", "sbn_no": rec2.sbn_no}),
    ))
    db.commit()
    db.close()

    fixed = repair_balsahan_addresses_from_history(TestingSessionLocal())
    assert fixed >= 1

    records = client.get("/franchise/route/NPTODA", headers=headers).json()
    fixed_row = next(r for r in records if r["sbn_no"].startswith("HIS-001"))
    genuine_row = next(r for r in records if r["sbn_no"].startswith("HIS-002"))
    assert fixed_row["address"] == "BALSAHAN, NAIC, CAVITE"
    assert genuine_row["address"] == "TIMALAN BALSAHAN, NAIC, CAVITE"

    # Running again changes nothing (idempotent).
    assert repair_balsahan_addresses_from_history(TestingSessionLocal()) == 0

    db = TestingSessionLocal()
    fix_log = db.query(AuditLog).filter(
        AuditLog.action == "ADDRESS_HISTORY_FIX", AuditLog.target_id == r1["id"]
    ).first()
    db.close()
    assert fix_log is not None
    assert "BALSAHAN" in fix_log.details

# --- CHANGE MOTOR AUTO-DATE TOGGLE (Settings default OFF) ---
def test_change_motor_auto_date_off_keeps_date():
    """Kapag OFF ang auto-date toggle (default), pag papalit ng motor specs
    ay dapat MANATILI yung lumang Date Issued — walang awtomatikong pag-set
    ng date today. Manual lang via Set Today / date field."""
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}

    client.post("/franchise/", json={
        "sbn_no": "AUT-001", "operator_name": "AUTO DATE OFF TEST",
        "address": "NAIC, CAVITE", "motor_no": "OLD-AUTO-M1",
        "chassis_no": "OLD-AUTO-C1", "make": "KAWASAKI",
        "plate_no": "AUT-111", "route": "AUTODA"
    }, headers=headers)
    records = client.get("/franchise/route/AUTODA", headers=headers).json()
    target = next(r for r in records if r["sbn_no"].startswith("AUT-001"))
    record_id = target["id"]

    # Set a known manual date first.
    base_payload = {
        "sbn_no": target["sbn_no"], "original_sbn_no": target["sbn_no"],
        "operator_name": "AUTO DATE OFF TEST", "address": "NAIC, CAVITE",
        "motor_no": "OLD-AUTO-M1", "chassis_no": "OLD-AUTO-C1",
        "make": "KAWASAKI", "plate_no": "AUT-111", "route": "AUTODA",
        "issue_date": "2024-03-15", "valid_until": "2024-12-31"
    }
    put_res = client.put(f"/franchise/{record_id}", json=base_payload, headers=headers)
    assert put_res.status_code == 200

    # Change motor WITH auto-date OFF: date must stay 2024-03-15.
    payload_off = dict(base_payload, motor_no="NEW-AUTO-M2", chassis_no="NEW-AUTO-C2")
    put_off = client.put(
        f"/franchise/{record_id}?auto_change_motor_date=false",
        json=payload_off, headers=headers
    )
    assert put_off.status_code == 200
    records = client.get("/franchise/route/AUTODA", headers=headers).json()
    after_off = next(r for r in records if r["sbn_no"].startswith("AUT-001"))
    assert after_off["issue_date"].startswith("2024-03-15"), \
        f"auto-date OFF must keep the old date, got {after_off['issue_date']}"

    # Same edit WITH auto-date ON: date becomes today.
    today = get_pht_now().strftime("%Y-%m-%d")
    payload_on = dict(base_payload, motor_no="NEW-AUTO-M3", chassis_no="NEW-AUTO-C3")
    put_on = client.put(
        f"/franchise/{record_id}?auto_change_motor_date=true",
        json=payload_on, headers=headers
    )
    assert put_on.status_code == 200
    records = client.get("/franchise/route/AUTODA", headers=headers).json()
    after_on = next(r for r in records if r["sbn_no"].startswith("AUT-001"))
    assert after_on["issue_date"].startswith(today), \
        f"auto-date ON must set today, got {after_on['issue_date']}"

    # Cleanup: delete para hindi makita ng ibang tests.
    client.delete(f"/franchise/{record_id}", headers=headers)


def test_export_mass_requires_auth():
    """25010 Security/Maintainability: export endpoint must not respond to
    unauthenticated callers — it bundles the whole registry into a ZIP."""
    response = client.get("/export/mass")
    assert response.status_code in (401, 403)

# --- 4. GLOBAL STATS & ADMIN TESTS ---
def test_global_stats():
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}
    
    response = client.get("/stats/global", headers=headers)
    assert response.status_code == 200
    data = response.json()
    assert "total_system_capacity" in data
    assert "route_breakdown" in data

def test_refresh_db_healing():
    token = get_auth_token()
    headers = {"Authorization": f"Bearer {token}"}
    
    response = client.post("/admin/refresh-db", headers=headers)
    assert response.status_code == 200
    assert response.json()["status"] == "success"

# --- LOGIN HINT: WHY a correct-looking password fails on this machine ---
def test_login_hint_outcomes():
    """The hint endpoint tells the login screen WHY sign-in failed so the
    message can point at sync instead of blaming the password. Outcomes are
    exactly the four states a stuck office can be in."""
    # Unknown account: never created or never synced onto this computer.
    r = client.get("/login/hint", params={"username": "GHOST CLERK"})
    assert r.status_code == 200 and r.json()["outcome"] == "unknown-account"

    # No-password stub: the account roamed without a hash (legacy sync), so
    # NO password would ever verify here.
    db = TestingSessionLocal()
    db.add(User(first_name="STUB", last_name="CLERK", username="STUB CLERK",
                password_hash="SYNCED_NO_PASSWORD", role="Clerk"))
    db.commit()
    db.close()
    r = client.get("/login/hint", params={"username": "STUB CLERK"})
    assert r.status_code == 200 and r.json()["outcome"] == "no-password-stub"

    # Real hash + wrong probe password: wrong-password on the LOCAL copy.
    r = client.get("/login/hint", params={"username": "TEST ADMIN"})
    assert r.status_code == 200 and r.json()["outcome"] == "wrong-password"


def test_login_hint_username_case_insensitive():
    """Login uppercases on submit; the hint must match that behavior."""
    r = client.get("/login/hint", params={"username": "test admin"})
    assert r.status_code == 200 and r.json()["outcome"] == "wrong-password"


def test_login_hint_survives_corrupt_hash():
    """A garbage password_hash in the DB must be a diagnosable outcome, not
    a 500 — this endpoint exists to explain broken accounts."""
    db = TestingSessionLocal()
    db.add(User(first_name="CORRUPT", last_name="CLERK", username="CORRUPT CLERK",
                password_hash="not-a-bcrypt-hash", role="Clerk"))
    db.commit()
    db.close()
    r = client.get("/login/hint", params={"username": "CORRUPT CLERK"})
    assert r.status_code == 200
    assert r.json()["outcome"] == "unverifiable-hash"


def test_settings_save_requires_admin():
    pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
    admin = {"Authorization": f"Bearer {get_auth_token()}"}
    db = TestingSessionLocal()
    if not db.query(User).filter(User.username == "SETTINGS CLERK").first():
        db.add(User(first_name="SETTINGS", last_name="CLERK", username="SETTINGS CLERK",
                    password_hash=pwd_context.hash("clerkpass123"), role="Clerk"))
        db.commit()
    db.close()
    tok = client.post("/token", json={"username": "SETTINGS CLERK", "password": "clerkpass123"}).json()["access_token"]
    clerk = {"Authorization": f"Bearer {tok}"}
    original = client.get("/settings", headers=admin).json()["committee_chair"]
    res = client.put("/settings", headers=clerk, json={"committee_chair": "SHOULD NOT SAVE"})
    assert res.status_code == 403, res.text
    assert client.get("/settings", headers=admin).json()["committee_chair"] == original
    res = client.put("/settings", headers=admin, json={"committee_chair": "HON. MARIA SANTOS"})
    assert res.status_code == 200, res.text
    assert client.get("/settings", headers=admin).json()["committee_chair"] == "HON. MARIA SANTOS"
    client.put("/settings", headers=admin, json={"committee_chair": original})


def test_recovery_lockout_persists_across_restart():
    import main as main_module
    pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
    db = TestingSessionLocal()
    db.add(User(first_name="RECOVERY", last_name="LOCK", username="RECOVERY LOCK",
                password_hash=pwd_context.hash("recover123"), role="Clerk",
                security_q1="Q1", security_q2="Q2", security_q3="Q3",
                security_a1_hash=pwd_context.hash("a1"),
                security_a2_hash=pwd_context.hash("a2"),
                security_a3_hash=pwd_context.hash("a3")))
    db.commit()
    db.close()
    payload = {"username": "RECOVERY LOCK", "a1": "wrong", "a2": "wrong", "a3": "wrong",
               "new_password": "newpass12345"}
    res = None
    for _ in range(main_module.RECOVERY_MAX_ATTEMPTS):
        res = client.post("/recovery/reset", json=payload)
    assert res.status_code == 429, res.text
    # Simulate a backend restart: the RAM counters are gone, the DB row is not.
    with main_module._recovery_lock:
        main_module._recovery_attempts.clear()
    res = client.post("/recovery/reset", json=payload)
    assert res.status_code == 429, res.text
    assert "Too many recovery attempts" in res.json()["detail"]
    db = TestingSessionLocal()
    db.execute(_sql_text("DELETE FROM login_lockouts WHERE username = :u"), {"u": "RECOVERY:RECOVERY LOCK"})
    db.query(User).filter(User.username == "RECOVERY LOCK").delete()
    db.commit()
    db.close()
    with main_module._recovery_lock:
        main_module._recovery_attempts.clear()


def test_concurrent_auto_sbn_creates_all_succeed():
    admin = {"Authorization": f"Bearer {get_auth_token()}"}
    route = "CONCURRENTTODA"

    def make(i):
        return client.post("/franchise/", headers=admin, json={
            "operator_name": f"CONCURRENT OP {i}", "route": route,
            "address": f"CONCURRENT ADDRESS {i}", "motor_no": f"CMC-{i}",
            "chassis_no": f"CHC-{i}", "make": "HONDA", "plate_no": f"PLTC-{i}",
        })

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(make, range(12)))
    failed = [(r.status_code, r.text[:160]) for r in results if r.status_code != 200]
    assert not failed, failed
    sbns = [r.json()["sbn_no"] for r in results]
    assert len(set(sbns)) == len(sbns), sbns
    rows = client.get(f"/franchise/route/{route}", headers=admin).json()
    assert len(rows) == 12
