# The Inactive page's Excel export. INACTIVE means both archived statuses, the
# search term narrows the file the same way the page's search box does, and an
# unknown status is refused with a plain list of the allowed values.

import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import datetime
import io

import pytest
from fastapi import HTTPException
from openpyxl import load_workbook
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from database import Base, User, FranchiseRecord
from main import export_toda_masterlist, export_all_route_masterlists


def build_db():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(bind=engine)()
    db.add(User(first_name="TEST", last_name="ADMIN", username="TEST ADMIN",
                password_hash="x", role="Admin"))
    db.add(FranchiseRecord(id="1", sbn_no="BBS-001-18", operator_name="OLD OPERATOR",
                           route="BBSTODA", issue_date=datetime.datetime(2018, 3, 1),
                           is_active=True, is_deleted=False))
    db.add(FranchiseRecord(id="2", sbn_no="BBS-002", operator_name="",
                           route="BBSTODA", issue_date=None,
                           is_active=True, is_deleted=False))
    db.add(FranchiseRecord(id="3", sbn_no="BBS-003-26", operator_name="CURRENT OPERATOR",
                           route="BBSTODA", issue_date=datetime.datetime(2026, 1, 5),
                           is_active=True, is_deleted=False))
    db.add(FranchiseRecord(id="4", sbn_no="BBS-004-20", operator_name="DELETED ONE",
                           route="BBSTODA", issue_date=datetime.datetime(2020, 1, 5),
                           is_active=True, is_deleted=True))
    db.commit()
    return db


def sbns(response):
    sheet = load_workbook(io.BytesIO(response.body)).active
    return [sheet.cell(row=r, column=1).value for r in range(3, sheet.max_row + 1)
            if sheet.cell(row=r, column=1).value]


def test_inactive_export_holds_revoked_and_vacant_but_not_deleted():
    db = build_db()
    user = db.query(User).first()

    body = export_toda_masterlist("BBSTODA", status_filter="INACTIVE", current_user=user, db=db)
    assert sbns(body) == ["BBS-001", "BBS-002"]

    sheet = load_workbook(io.BytesIO(body.body)).active
    assert sheet["I8"].value == "INACTIVE ONLY: 2+ YEARS NON-RENEWAL AND VACANT"


def test_single_statuses_stay_separate():
    db = build_db()
    user = db.query(User).first()

    assert sbns(export_toda_masterlist("BBSTODA", status_filter="REVOKED", current_user=user, db=db)) == ["BBS-001"]
    assert sbns(export_toda_masterlist("BBSTODA", status_filter="VACANT", current_user=user, db=db)) == ["BBS-002"]


def test_search_narrows_the_file_like_the_page():
    db = build_db()
    user = db.query(User).first()

    body = export_toda_masterlist("BBSTODA", status_filter="INACTIVE", search="old", current_user=user, db=db)
    assert sbns(body) == ["BBS-001"]


def test_unknown_status_is_refused_with_the_allowed_values():
    db = build_db()
    user = db.query(User).first()

    with pytest.raises(HTTPException) as err:
        export_toda_masterlist("BBSTODA", status_filter="BOGUS", current_user=user, db=db)
    assert err.value.status_code == 400
    assert "INACTIVE" in err.value.detail


def test_all_routes_export_accepts_inactive():
    db = build_db()
    user = db.query(User).first()

    body = export_all_route_masterlists(status_filter="INACTIVE", current_user=user, db=db)
    sheet = load_workbook(io.BytesIO(body.body)).active
    assert sheet.title == "BBSTODA"
    # Row 3 is the revoked operator, row 4 the vacant slot, and no third row.
    assert sheet.cell(row=3, column=1).value == "BBS-001"
    assert sheet.cell(row=4, column=1).value == "BBS-002"
    assert sheet.cell(row=5, column=1).value in (None, "Count:")
    # The all-routes workbook carries the same label as the single-route one.
    assert sheet["I8"].value == "INACTIVE ONLY: 2+ YEARS NON-RENEWAL AND VACANT"


def test_all_routes_unfiltered_export_has_no_inactive_label():
    db = build_db()
    user = db.query(User).first()

    body = export_all_route_masterlists(status_filter="ALL", current_user=user, db=db)
    sheet = load_workbook(io.BytesIO(body.body)).active
    assert sheet["I8"].value is None
