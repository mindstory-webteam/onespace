"""Records, settings, audit trail and client identity rules (Onespace_Store)."""
import datetime as dt
import json
import re
import sqlite3
from zoneinfo import ZoneInfo

from . import db, security
from .util import ApiError, err, gmnow, jenc

RECORD_COLUMNS = {"type", "client_id", "project_id", "assigned_to", "title", "status", "visible", "due_date",
                  "data", "version", "created_by", "created_at", "updated_at", "unique_key"}

DEFAULT_SETTINGS = {"agency": "Mindstory", "currency": "INR", "timezone": "Asia/Kolkata", "daily_hours": 8}
DEFAULT_DELIVERABLES = ("Social media creative\nCarousel\nConcept video\nAnchor video\nReel\nBasic SEO\nAdvanced SEO\n"
                        "Keyword research\nOn-page SEO\nTechnical SEO\nSEO content\nLink building\nPerformance creative\n"
                        "Landing page\nOther")


def install() -> None:
    db.conn()
    if db.get_option("onespace_settings") is None:
        db.update_option("onespace_settings", dict(DEFAULT_SETTINGS))


def decode(r: dict) -> dict:
    r = dict(r)
    for k in ("id", "client_id", "project_id", "assigned_to", "visible", "version", "created_by"):
        r[k] = int(r[k] or 0)
    try:
        r["data"] = json.loads(r["data"]) or {}
    except (TypeError, ValueError):
        r["data"] = {}
    if not isinstance(r["data"], dict):
        r["data"] = {}
    for i, line in enumerate(r["data"].get("monthly_deliverables") or []):
        if isinstance(line, dict):
            line.setdefault("id", f"legacy_{i}")
    if r["type"] == "task":
        r["task_code"] = "OS-" + str(r["id"]).zfill(5)
    return r


def get(rid) -> dict | None:
    try:
        rid = int(rid)
    except (TypeError, ValueError):
        return None
    row = db.one("SELECT * FROM records WHERE id=?", (rid,)) if rid else None
    return decode(row) if row else None


def records(rtype: str | None = None) -> list[dict]:
    rows = (db.q("SELECT * FROM records WHERE type=? ORDER BY id DESC", (rtype,)) if rtype
            else db.q("SELECT * FROM records ORDER BY id DESC"))
    return [decode(r) for r in rows]


def insert(row: dict) -> dict:
    now = gmnow()
    full = {"client_id": 0, "project_id": 0, "assigned_to": 0, "status": "draft", "visible": 0, "due_date": None,
            "data": {}, "created_by": security.uid(), "created_at": now, "updated_at": now}
    full.update({k: v for k, v in row.items() if k in RECORD_COLUMNS})
    full["data"] = jenc(full["data"])
    try:
        rid = db.insert("records", full)
    except sqlite3.IntegrityError:
        raise ApiError("Could not save the record. It may already exist.", 409, "write_failed")
    return get(rid)


def update(rid: int, version: int, row: dict) -> dict:
    row = {k: v for k, v in row.items() if k in RECORD_COLUMNS and k not in ("version", "updated_at")}
    if "data" in row:
        row["data"] = jenc(row["data"])
    row["version"] = int(version) + 1
    row["updated_at"] = gmnow()
    sets = ",".join(f"{k}=?" for k in row)
    cur = db.run(f"UPDATE records SET {sets} WHERE id=? AND version=?", (*row.values(), rid, version))
    if cur.rowcount != 1:
        raise ApiError("This record changed. Refresh it before saving.", 409, "conflict")
    return get(rid)


def audit(action: str, rid: int = 0, detail=None, actor: int | None = None) -> None:
    db.insert("audit", {"actor_id": security.uid() if actor is None else actor, "action": action,
                        "record_id": int(rid or 0), "detail": jenc(detail if detail is not None else []),
                        "created_at": gmnow()})


def settings() -> dict:
    s = {"deliverable_types": DEFAULT_DELIVERABLES}
    s.update(db.get_option("onespace_settings", {}) or {})
    return s


def identity(data: dict) -> dict:
    phone = re.sub(r"[^0-9]", "", str(data.get("phone") or ""))
    if len(phone) == 11 and phone.startswith("0"):
        phone = phone[1:]
    if len(phone) == 10:
        phone = "91" + phone
    if phone.startswith("00"):
        phone = phone[2:]
    return {"email": str(data.get("email") or "").strip().lower(), "phone": phone,
            "tax_id": re.sub(r"[^a-zA-Z0-9]", "", str(data.get("tax_id") or "")).upper()}


def save_client(row: dict, old: dict | None) -> dict:
    ident = identity(row["data"])
    if not ident["email"] and not ident["phone"]:
        raise err("Add a client email or mobile number to prevent duplicates.")
    if ident["phone"] and (len(ident["phone"]) < 8 or len(ident["phone"]) > 15):
        raise err("Use a valid mobile number with country code.")
    for c in records("client"):
        if old and old["id"] == c["id"]:
            continue
        other = identity(c["data"])
        for field, value in ident.items():
            if value and value == other[field]:
                raise ApiError(f"A client already uses this {field.replace('_', ' ')}: {c['title']}. "
                               "Open the existing client instead.", 409, "duplicate_client")
    row["data"]["email"] = ident["email"]
    row["data"]["phone"] = "+" + ident["phone"] if ident["phone"] else ""
    row["data"]["tax_id"] = ident["tax_id"]
    return update(old["id"], old["version"], row) if old else insert(row)


def tz() -> ZoneInfo:
    try:
        return ZoneInfo(settings().get("timezone") or "Asia/Kolkata")
    except Exception:  # noqa: BLE001
        return ZoneInfo("Asia/Kolkata")


def today() -> str:
    return dt.datetime.now(tz()).strftime("%Y-%m-%d")


def balance(client_id: int) -> int:
    return int(db.val("SELECT COALESCE(SUM(amount_minor),0) FROM ledger WHERE client_id=?", (client_id,)) or 0)
