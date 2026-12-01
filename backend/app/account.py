"""Profile, profile photo, sign-in email change, monthly billing and the audit trail (Onespace_Account)."""
import json
import re
import secrets
import time

from . import api_core, auth, db, mailer, policy, security, store
from .images import validate_image
from .security import can, current_user, uid
from .util import KeepChanges, absint, denied, err, gmnow, is_email, sanitize_email, text, to_int, valid_date


def profile() -> dict:
    u = current_user()
    return {"name": u["name"], "email": u["email"], "phone": u["phone"] or "", "job_title": u["job_title"] or "",
            "photo": f"/api/media/{u['photo_id']}" if u["photo_id"] else "", "roles": u["roles"]}


def _refresh_current():
    security.set_current(security.get_user(uid()))


def save(b: dict) -> dict:
    name = text(b.get("name"))
    if not name or len(name) > 150:
        raise err("Enter your name (up to 150 characters).")
    before = profile()
    db.run("UPDATE users SET name=?, phone=?, job_title=? WHERE id=?",
           (name, text(b.get("phone"))[:150], text(b.get("job_title"))[:150], uid()))
    _refresh_current()
    store.audit("profile.updated", 0, {"before": before, "after": profile()})
    return profile()


def photo(filename: str, content: bytes) -> dict:
    if not content or len(content) > 2 * 1024 * 1024:
        raise err("Choose a JPEG, PNG or WebP image under 2 MB.")
    mime = validate_image(content, 6000)
    if not mime:
        raise err("Use a valid JPEG, PNG or WebP image up to 6000 pixels per side.")
    mid = db.insert("media", {"user_id": uid(), "name": re.sub(r"[^A-Za-z0-9._-]", "-", filename or "photo")[:200],
                              "mime": mime, "bytes": content, "created_at": gmnow()})
    old = current_user()["photo_id"]
    db.run("UPDATE users SET photo_id=? WHERE id=?", (mid, uid()))
    if old:
        db.run("DELETE FROM media WHERE id=?", (old,))
    _refresh_current()
    store.audit("profile.photo_changed", 0, {"media_id": mid})
    return profile()


def email(b: dict) -> dict:
    me = uid()
    token = security.hmac_hex(f"profile-email:{me}", "token")
    action = b.get("action") or ""
    if action == "request":
        address = sanitize_email(b.get("email")).lower()
        if not is_email(address) or security.email_exists(address):
            raise err("Use a new, valid email that is not already registered.")
        if not auth.rate(f"profile-email:{me}", 3, 3600):
            raise KeepChanges("Too many requests. Try again in an hour.", 429)
        code = str(secrets.randbelow(900000) + 100000)
        payload = {"email": address, "hash": security.hmac_hex(code, "auth" + token)}
        db.run("INSERT OR REPLACE INTO auth (token,payload,expires,attempts) VALUES (?,?,?,0)",
               (token, json.dumps(payload), int(time.time()) + 600))
        if not mailer.send(address, "Verify your Onespace email",
                           f"Your verification code is: {code}\n\nIt expires in 10 minutes. Your sign-in email stays unchanged until verification."):
            db.run("DELETE FROM auth WHERE token=?", (token,))
            raise KeepChanges("Email could not be sent. Check the mail (SMTP) configuration.", 503)
        return {"message": "Code sent. Your current sign-in email remains active until verified."}
    if action != "verify":
        raise err("Choose request or verify.")
    cur = db.run("UPDATE auth SET attempts=attempts+1 WHERE token=? AND attempts<5 AND expires>?", (token, int(time.time())))
    if cur.rowcount != 1:
        raise KeepChanges("Code expired or attempts exhausted. Request a new code.")
    d = json.loads(db.val("SELECT payload FROM auth WHERE token=?", (token,)) or "{}")
    code = str(b.get("code") or "")
    if not re.fullmatch(r"\d{6}", code) or not secrets.compare_digest(d.get("hash", ""), security.hmac_hex(code, "auth" + token)):
        raise KeepChanges("Incorrect code.")
    if security.email_exists(d["email"]):
        raise err("That email is already registered.")
    db.run("DELETE FROM auth WHERE token=?", (token,))
    old = current_user()["email"]
    db.run("UPDATE users SET email=?, verified_email=?, verified_at=? WHERE id=?", (d["email"], d["email"], gmnow(), me))
    _refresh_current()
    store.audit("profile.email_verified", 0, {"before": old, "after": d["email"]})
    return {"message": "Email verified and updated.", "email": d["email"]}


def finance() -> bool:
    return not policy.client() and (policy.manager() or can("onespace_finance"))


def billing(month: str, client_id) -> dict:
    if not finance():
        raise denied()
    month = month or store.today()[:7]
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
        raise err("Choose a valid month.")
    cid = absint(client_id)
    rows = []
    for r in store.records("task"):
        d = r["data"]
        m = d.get("service_month") or (r["due_date"] or "")[:7]
        if r["status"] == "archived" or m != month or (cid and r["client_id"] != cid):
            continue
        c = store.get(r["client_id"])
        rows.append({"id": r["id"], "version": r["version"], "task_code": r["task_code"], "title": r["title"],
                     "client_id": r["client_id"], "client_name": c["title"] if c else "Client", "status": r["status"],
                     "work_kind": d.get("work_kind") or "committed", "amount_minor": d.get("amount_minor") or 0,
                     "invoice_status": d.get("invoice_status") or "not_required", "invoice_reference": d.get("invoice_reference") or "",
                     "billing_note": d.get("billing_note") or "", "service_month": m})
    return {"month": month, "rows": rows}


def billing_save(rid: int, b: dict) -> dict:
    if not finance():
        raise denied()
    r = store.get(rid)
    if not r or r["type"] != "task" or r["data"].get("work_kind") != "additional_billable":
        raise err("Choose billable additional work.")
    if to_int(b.get("version")) != r["version"]:
        raise err("This item changed. Refresh first.", 409)
    inp = {k: v for k, v in b.items() if k in ("invoice_status", "invoice_reference", "billing_note")}
    d = api_core.clean_data("task", inp, r["data"])
    store.update(r["id"], r["version"], {"data": d})
    store.audit("billing.updated", r["id"], {"before": {k: r["data"].get(k) for k in inp}, "after": {k: d.get(k) for k in inp}})
    return {"saved": True}


def audit_list(page, actor, frm, to) -> dict:
    if not policy.admin():
        raise denied()
    page = max(1, to_int(page or 1))
    where, params = ["1=1"], []
    actor = absint(actor)
    if actor:
        where.append("actor_id=?")
        params.append(actor)
    for value, op, suffix in ((frm, ">=", " 00:00:00"), (to, "<=", " 23:59:59")):
        if value:
            day = valid_date(value)
            if not day:
                raise err("Use valid dates.")
            where.append(f"created_at {op} ?")
            params.append(day + suffix)
    clause = " AND ".join(where)
    total = int(db.val(f"SELECT COUNT(*) FROM audit WHERE {clause}", params) or 0)
    rows = db.q(f"SELECT * FROM audit WHERE {clause} ORDER BY id DESC LIMIT 50 OFFSET ?", (*params, (page - 1) * 50))
    for r in rows:
        u = security.get_user(r["actor_id"]) if r["actor_id"] else None
        r["actor_name"] = u["name"] if u else (f"Former user #{r['actor_id']}" if r["actor_id"] else "System")
        try:
            r["detail"] = json.loads(r["detail"])
        except ValueError:
            pass
    return {"rows": rows, "page": page, "total": total}
