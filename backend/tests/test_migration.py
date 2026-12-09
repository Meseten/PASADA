# 25010 Characteristic: Reliability

import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import sqlite3
from sqlalchemy import create_engine, inspect
from database import ensure_schema_upgrades

def test_legacy_db_migration():
    test_db = "test_legacy.db"
    if os.path.exists(test_db):
        os.remove(test_db)
    
    conn = sqlite3.connect(test_db)
    cursor = conn.cursor()
    cursor.execute('''CREATE TABLE franchise_records (id TEXT PRIMARY KEY, sbn_no TEXT)''')
    conn.commit()
    conn.close()
    
    engine = create_engine(f"sqlite:///{test_db}")
    ensure_schema_upgrades(engine)
    
    inspector = inspect(engine)
    columns = [c['name'] for c in inspector.get_columns("franchise_records")]
    
    assert "is_deleted" in columns, "Migration failed to add is_deleted column"
    
    if os.path.exists(test_db):
        os.remove(test_db)


def test_legacy_rows_are_visible_after_upgrade():
    # Regression: v0.82.x added is_deleted to an existing office database. The
    # column arrived full of NULL, and every read path filters
    # "is_deleted == False", which never matches NULL in SQL. The app then
    # showed 0 records on every page while the rows were still in the file.
    test_db = "test_legacy_visibility.db"
    if os.path.exists(test_db):
        os.remove(test_db)

    conn = sqlite3.connect(test_db)
    conn.execute('''CREATE TABLE franchise_records (id TEXT PRIMARY KEY, sbn_no TEXT)''')
    conn.execute("INSERT INTO franchise_records (id, sbn_no) VALUES ('legacy-1', 'SBN-1')")
    conn.commit()
    conn.close()

    engine = create_engine(f"sqlite:///{test_db}")
    ensure_schema_upgrades(engine)
    ensure_schema_upgrades(engine)  # second boot must stay harmless

    conn = sqlite3.connect(test_db)
    row = conn.execute("SELECT is_deleted FROM franchise_records").fetchone()
    visible = conn.execute(
        "SELECT count(*) FROM franchise_records WHERE is_deleted = 0"
    ).fetchone()[0]
    conn.close()
    engine.dispose()

    assert row[0] == 0, "Legacy row kept a NULL is_deleted flag"
    assert visible == 1, "Legacy row is still hidden from read paths"

    if os.path.exists(test_db):
        os.remove(test_db)
