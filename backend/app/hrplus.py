"""Quick actions: holidays, payroll and payslips, documents, and opinions (polls, surveys, ideas).

Rules (agreed defaults; change here if the agency decides otherwise):
- Holidays: one company-wide list. National and company holidays are days off for everyone;
  each person may pick up to MAX_OPTIONAL optional holidays a year. Holidays are skipped when
  leave days are counted.
- Payroll: HR enters each person's monthly salary once. Each month HR generates drafts
  (paid days = working days − approved LOP days), checks them and publishes. Employees see
  only their own published payslips.
- Documents: employees upload their own files; HR verifies or returns them, issues letters,
  requests a document from a person and publishes company policies (optionally to acknowledge).
- Opinions: HR and Main Admin create polls and surveys. Everyone answers once (they can change
  their answer until it closes) and can post ideas, optionally anonymously, and upvote ideas.
"""
import base64
import datetime as dt
import hashlib
import hmac
import json
import re
import time

from . import config, db, hr, security, store
from .images import validate_image
from .security import uid
from .util import absint, denied, err, text, textarea, valid_date

MAX_OPTIONAL = 2
MAX_FILE = 10 * 1024 * 1024
HOLIDAY_KINDS = ("national", "company", "optional")
DOC_CATEGORIES = ("personal", "letter", "company")


def now() -> str:
    return hr.iso(hr.utc_now())


def j(v) -> str:
    return json.dumps(v, separators=(",", ":"))


# ---- signed links (open a file or payslip in a browser without the app's sign-in) --------

def sign(kind: str, ident: int, minutes: int = 10) -> str:
    exp = int(time.time()) + minutes * 60
    msg = f"{kind}:{ident}:{uid()}:{exp}"
    mac = hmac.new(config.SECRET_KEY.encode(), msg.encode(), hashlib.sha256).hexdigest()[:32]
    return base64.urlsafe_b64encode(f"{msg}:{mac}".encode()).decode().rstrip("=")


def unsign(kind: str, ident: int, token: str) -> int:
    """Return the user id the link was made for, or raise."""
    try:
        raw = base64.urlsafe_b64decode(token + "=" * (-len(token) % 4)).decode()
        k, i, user, exp, mac = raw.split(":")
        good = hmac.new(config.SECRET_KEY.encode(), f"{k}:{i}:{user}:{exp}".encode(), hashlib.sha256).hexdigest()[:32]
        if not hmac.compare_digest(mac, good) or k != kind or int(i) != ident or int(exp) < time.time():
            raise ValueError
        return int(user)
    except Exception:  # noqa: BLE001
        raise err("This link has expired. Open it again from Onespace.", 403) from None


# ---- holidays ---------------------------------------------------------------------------

def holidays(year: int = 0) -> dict:
    hr.require_agency()
    year = absint(year) or int(store.today()[:4])
    rows = db.q("SELECT * FROM holidays WHERE substr(date,1,4) IN (?,?) ORDER BY date", (str(year), str(year + 1)))
    picks = {r["holiday_id"] for r in db.q("SELECT holiday_id FROM holiday_picks WHERE employee_id=?", (uid(),))}
    today = store.today()
    out = [{**r, "picked": r["id"] in picks, "past": r["date"] < today} for r in rows]
    upcoming = [h for h in out if not h["past"] and (h["kind"] != "optional" or h["picked"])]
    nxt = upcoming[0] if upcoming else None
    if nxt:
        nxt = {**nxt, "days_away": (dt.date.fromisoformat(nxt["date"]) - dt.date.fromisoformat(today)).days}
    used = sum(1 for h in out if h["picked"] and h["date"][:4] == str(year))
    return {"year": year, "holidays": out, "next": nxt, "optional_allowed": MAX_OPTIONAL, "optional_used": used, "can_edit": hr.is_hr()}


def holiday_save(b: dict) -> dict:
    hr.require_hr()
    day = valid_date(b.get("date"))
    name = text(b.get("name"))
    kind = b.get("kind") if b.get("kind") in HOLIDAY_KINDS else "national"
    if not day or not name:
        raise err("Add the holiday's name and date.")
    hid = absint(b.get("id"))
    clash = db.one("SELECT id FROM holidays WHERE date=? AND id<>?", (day, hid))
    if clash:
        raise err("There is already a holiday on that date.", 409)
    if hid:
        if b.get("delete"):
            db.run("DELETE FROM holiday_picks WHERE holiday_id=?", (hid,))
            db.run("DELETE FROM holidays WHERE id=?", (hid,))
            store.audit("holiday.deleted", 0, {"date": day, "name": name})
            return holidays(int(day[:4]))
        db.run("UPDATE holidays SET date=?, name=?, kind=? WHERE id=?", (day, name, kind, hid))
    else:
        db.insert("holidays", {"date": day, "name": name, "kind": kind})
    store.audit("holiday.saved", 0, {"date": day, "name": name, "kind": kind})
    return holidays(int(day[:4]))


def holiday_pick(hid: int, b: dict) -> dict:
    hr.require_agency()
    h = db.one("SELECT * FROM holidays WHERE id=?", (absint(hid),))
    if not h or h["kind"] != "optional":
        raise err("Only optional holidays can be picked.")
    year = int(h["date"][:4])
    picked = db.one("SELECT 1 AS x FROM holiday_picks WHERE employee_id=? AND holiday_id=?", (uid(), h["id"]))
    if b.get("pick", True) and not picked:
        if h["date"] < store.today():
            raise err("That holiday has passed.")
        used = db.val("SELECT COUNT(*) FROM holiday_picks WHERE employee_id=? AND year=?", (uid(), year))
        if used >= MAX_OPTIONAL:
            raise err(f"You have already picked {MAX_OPTIONAL} optional holidays for {year}.", 409)
        clash = db.one("SELECT code FROM leave_requests WHERE employee_id=? AND status IN ('pending','approved') AND from_date<=? AND to_date>=?", (uid(), h["date"], h["date"]))
        if clash:
            raise err(f"You already have leave that day ({clash['code']}).", 409)
        db.insert("holiday_picks", {"employee_id": uid(), "holiday_id": h["id"], "year": year})
        store.audit("holiday.picked", 0, {"date": h["date"], "name": h["name"]})
    elif not b.get("pick", True) and picked:
        db.run("DELETE FROM holiday_picks WHERE employee_id=? AND holiday_id=?", (uid(), h["id"]))
        store.audit("holiday.unpicked", 0, {"date": h["date"], "name": h["name"]})
    return holidays(year)


# ---- payroll ----------------------------------------------------------------------------

def month_bounds(month: str) -> tuple[str, str]:
    if not re.fullmatch(r"\d{4}-\d{2}", month or ""):
        raise err("Use a month like 2026-11.")
    y, m = int(month[:4]), int(month[5:])
    if not 1 <= m <= 12:
        raise err("Use a month like 2026-11.")
    last = (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)).isoformat()
    return f"{month}-01", last


def salary_of(employee_id: int) -> dict | None:
    return db.one("SELECT * FROM salaries WHERE employee_id=?", (employee_id,))


def salary_save(b: dict) -> dict:
    hr.require_hr()
    pid = absint(b.get("employee_id"))
    if not pid or not hr.policy.eligible(pid):
        raise err("Choose an agency person.")
    vals = {}
    for k, hi in (("basic", 1e8), ("hra", 1e8), ("special", 1e8), ("pf_percent", 100), ("professional_tax", 1e6), ("tds", 1e8)):
        try:
            v = float(b.get(k) or 0)
        except (TypeError, ValueError):
            raise err(f"{k.replace('_', ' ').title()} must be a number.") from None
        if v < 0 or v > hi:
            raise err(f"{k.replace('_', ' ').title()} is out of range.")
        vals[k] = round(v, 2)
    old = salary_of(pid)
    if old:
        db.run("UPDATE salaries SET basic=?,hra=?,special=?,pf_percent=?,professional_tax=?,tds=?,updated_at=? WHERE employee_id=?", (*vals.values(), now(), pid))
    else:
        db.insert("salaries", {"employee_id": pid, **vals, "updated_at": now()})
    store.audit("salary.saved", 0, {"employee_id": pid})  # amounts are not copied into the audit log
    return {"employee_id": pid, "salary": salary_of(pid)}


def lop_days(employee_id: int, start: str, end: str) -> float:
    total = 0.0
    for r in db.q("SELECT * FROM leave_requests WHERE employee_id=? AND status='approved' AND type='LOP' AND from_date<=? AND to_date>=?", (employee_id, end, start)):
        total += hr.working_days(max(start, r["from_date"]), min(end, r["to_date"]), employee_id)
    return total


def compute(employee_id: int, month: str) -> dict | None:
    s = salary_of(employee_id)
    if not s:
        return None
    start, end = month_bounds(month)
    work = hr.working_days(start, end, employee_id)
    lop = min(lop_days(employee_id, start, end), work)
    gross = s["basic"] + s["hra"] + s["special"]
    lop_amount = round(gross / work * lop, 2) if work else 0.0
    pf = round(s["basic"] * s["pf_percent"] / 100, 2)
    deductions = [["Provident fund", pf], ["Professional tax", s["professional_tax"]], ["Income tax (TDS)", s["tds"]], [f"Loss of pay ({lop:g} day(s))", lop_amount]]
    total_ded = round(sum(x[1] for x in deductions), 2)
    leave = db.q("SELECT type, SUM(days) AS days FROM leave_requests WHERE employee_id=? AND status='approved' AND from_date<=? AND to_date>=? GROUP BY type", (employee_id, end, start))
    return {"month": month, "working_days": work, "lop_days": lop, "paid_days": work - lop,
            "earnings": [["Basic", s["basic"]], ["House rent allowance", s["hra"]], ["Special allowance", s["special"]]],
            "gross": round(gross, 2), "deductions": deductions, "total_deductions": total_ded, "net": round(gross - total_ded, 2),
            "leave": {r["type"]: r["days"] for r in leave}}


def payroll(month: str = "") -> dict:
    hr.require_hr()
    month = month or store.today()[:7]
    month_bounds(month)
    rows = []
    for u in hr.agency_users():
        slip = db.one("SELECT * FROM payslips WHERE employee_id=? AND month=?", (u["id"], month))
        data = json.loads(slip["data"]) if slip else compute(u["id"], month)
        rows.append({"employee_id": u["id"], "name": u["name"], "team": u.get("team") or "", "salary_set": bool(salary_of(u["id"])),
                     "status": slip["status"] if slip else ("not_generated" if data else "no_salary"), "payslip_id": slip["id"] if slip else 0,
                     "data": data, "salary": salary_of(u["id"])})
    total = sum((r["data"] or {}).get("net", 0) for r in rows)
    return {"month": month, "rows": rows, "total_net": round(total, 2),
            "published": all(r["status"] == "published" for r in rows if r["salary_set"]) and any(r["salary_set"] for r in rows)}


def payroll_generate(b: dict) -> dict:
    hr.require_hr()
    month = b.get("month") or store.today()[:7]
    month_bounds(month)
    n = 0
    for u in hr.agency_users():
        data = compute(u["id"], month)
        if not data:
            continue
        slip = db.one("SELECT * FROM payslips WHERE employee_id=? AND month=?", (u["id"], month))
        if slip and slip["status"] == "published":
            continue
        if slip:
            db.run("UPDATE payslips SET data=?, net=? WHERE id=?", (j(data), data["net"], slip["id"]))
        else:
            db.insert("payslips", {"employee_id": u["id"], "month": month, "data": j(data), "net": data["net"], "status": "draft"})
        n += 1
    store.audit("payroll.generated", 0, {"month": month, "drafts": n})
    return payroll(month)


def payroll_publish(b: dict) -> dict:
    hr.require_hr()
    month = b.get("month") or store.today()[:7]
    month_bounds(month)
    drafts = db.q("SELECT id FROM payslips WHERE month=? AND status='draft'", (month,))
    if not drafts:
        raise err("Generate the drafts first.")
    db.run("UPDATE payslips SET status='published', published_at=? WHERE month=? AND status='draft'", (now(), month))
    store.audit("payroll.published", 0, {"month": month, "payslips": len(drafts)})
    return payroll(month)


def slip_out(s: dict) -> dict:
    return {"id": s["id"], "employee_id": s["employee_id"], "name": hr.name_of(s["employee_id"]), "month": s["month"],
            "net": s["net"], "status": s["status"], "published_at": s["published_at"], "data": json.loads(s["data"])}


def payslips(employee_id: int = 0) -> dict:
    hr.require_agency()
    pid = absint(employee_id) or uid()
    if pid != uid() and not hr.is_hr():
        raise denied()
    rows = db.q("SELECT * FROM payslips WHERE employee_id=? AND status='published' ORDER BY month DESC", (pid,))
    out = [slip_out(r) for r in rows]
    year = store.today()[:4]
    return {"payslips": out, "paid_this_year": round(sum(s["net"] for s in out if s["month"].startswith(year)), 2),
            "lop_this_year": sum(s["data"]["lop_days"] for s in out if s["month"].startswith(year))}


def payslip(sid: int) -> dict:
    hr.require_agency()
    s = db.one("SELECT * FROM payslips WHERE id=?", (absint(sid),))
    if not s or (s["employee_id"] != uid() and not hr.is_hr()) or (s["status"] != "published" and not hr.is_hr()):
        raise err("Payslip not found.", 404)
    out = slip_out(s)
    out["print_url"] = f"/api/hr/payslips/{s['id']}/print?t={sign('slip', s['id'])}"
    return out


def payslip_html(sid: int, token: str) -> str:
    viewer = unsign("slip", absint(sid), token)
    s = db.one("SELECT * FROM payslips WHERE id=?", (absint(sid),))
    u = security.get_user(viewer)
    if not s or not u or (s["employee_id"] != viewer and "onespace_hr" not in u["roles"] and "onespace_admin" not in u["roles"] and not u["is_owner"]):
        raise err("Payslip not found.", 404)
    d = json.loads(s["data"])
    emp = security.get_user(s["employee_id"]) or {}
    money = lambda v: "₹{:,.2f}".format(v)  # noqa: E731
    esc = lambda v: str(v).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")  # noqa: E731
    rows = lambda items: "".join(f"<tr><td>{esc(k)}</td><td class='r'>{money(v)}</td></tr>" for k, v in items)  # noqa: E731
    month_name = dt.date.fromisoformat(s["month"] + "-01").strftime("%B %Y")
    agency = esc(store.settings().get("agency") or "Onespace")
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Payslip {month_name}</title>
<style>body{{font-family:system-ui,sans-serif;color:#1b1d21;max-width:720px;margin:32px auto;padding:0 20px}}h1{{font-size:22px;margin:0}}
.m{{color:#666b73;font-size:13px}}table{{width:100%;border-collapse:collapse;margin-top:12px}}td,th{{padding:8px 0;border-bottom:1px solid #eceef1;text-align:left;font-size:14px}}
.r{{text-align:right}}.net{{font-size:28px;font-weight:700;margin:16px 0 0}}.grid{{display:grid;grid-template-columns:1fr 1fr;gap:28px}}@media print{{button{{display:none}}}}</style></head>
<body><button onclick="print()" style="float:right;padding:8px 14px">Print / Save as PDF</button>
<h1>{agency} · Payslip</h1><p class="m">{month_name} · {esc(emp.get('name', ''))} · {esc(emp.get('job_title') or '')} · {esc(emp.get('email', ''))}</p>
<p class="m">Working days {d['working_days']:g} · paid days {d['paid_days']:g} · LOP days {d['lop_days']:g}</p>
<div class="grid"><div><h3>Earnings</h3><table>{rows(d['earnings'])}<tr><th>Gross earnings</th><th class="r">{money(d['gross'])}</th></tr></table></div>
<div><h3>Deductions</h3><table>{rows(d['deductions'])}<tr><th>Total deductions</th><th class="r">{money(d['total_deductions'])}</th></tr></table></div></div>
<p class="net">Net pay {money(d['net'])}</p><p class="m">Generated by Onespace. This payslip is confidential.</p></body></html>"""


# ---- documents --------------------------------------------------------------------------

def doc_out(d: dict) -> dict:
    out = {k: d[k] for k in ("id", "employee_id", "title", "category", "status", "ack_required", "name", "mime", "size", "note", "due_date", "created_by", "created_at", "updated_at")}
    out["employee_name"] = hr.name_of(d["employee_id"]) if d["employee_id"] else "Everyone"
    out["acknowledged"] = bool(db.one("SELECT 1 AS x FROM hr_document_acks WHERE document_id=? AND employee_id=?", (d["id"], uid())))
    out["acks"] = db.val("SELECT COUNT(*) FROM hr_document_acks WHERE document_id=?", (d["id"],)) if hr.is_hr() else None
    out["has_file"] = bool(d["size"])
    out["mine"] = d["employee_id"] == uid()
    return out


def visible_doc(d: dict | None) -> bool:
    return bool(d) and (d["employee_id"] in (0, uid()) or hr.is_hr())


def documents(employee_id: int = 0) -> dict:
    hr.require_agency()
    if hr.is_hr() and absint(employee_id):
        rows = db.q("SELECT * FROM hr_documents WHERE employee_id IN (0, ?) ORDER BY id DESC", (absint(employee_id),))
    elif hr.is_hr():
        rows = db.q("SELECT * FROM hr_documents ORDER BY id DESC")
    else:
        rows = db.q("SELECT * FROM hr_documents WHERE employee_id IN (0, ?) ORDER BY id DESC", (uid(),))
    docs = [doc_out(d) for d in rows]
    action = [d for d in docs if (d["mine"] and d["status"] in ("requested", "returned")) or (d["category"] == "company" and d["ack_required"] and not d["acknowledged"])]
    to_verify = [d for d in docs if d["status"] == "uploaded" and d["category"] == "personal"] if hr.is_hr() else []
    return {"documents": docs, "needs_action": action, "to_verify": to_verify, "can_manage": hr.is_hr()}


def _file(filename: str, content: bytes) -> tuple[str, str]:
    if not content:
        raise err("Choose a file.")
    if len(content) > MAX_FILE:
        raise err("Files can be up to 10 MB.")
    if content[:5] == b"%PDF-":
        mime = "application/pdf"
    else:
        mime = validate_image(content, 12000) or ""
        if not mime:
            raise err("Use a PDF, JPG, PNG or WebP file.")
    name = re.sub(r"[^A-Za-z0-9._-]", "-", filename or "document")[:120] or "document"
    return name, mime


def upload(b: dict, filename: str, content: bytes) -> dict:
    """Upload your own document, answer a request, or (HR) issue a letter / publish a company document."""
    hr.require_agency()
    name, mime = _file(filename, content)
    did = absint(b.get("id"))
    if did:
        d = db.one("SELECT * FROM hr_documents WHERE id=?", (did,))
        if not d or (d["employee_id"] != uid() and not hr.is_hr()):
            raise denied()
        if d["status"] == "verified" and not hr.is_hr():
            raise err("This document is already verified.")
        status = "uploaded" if d["category"] == "personal" and d["employee_id"] == uid() else ("issued" if d["category"] == "letter" else d["status"])
        db.run("UPDATE hr_documents SET name=?, mime=?, size=?, bytes=?, status=?, note='', updated_at=? WHERE id=?", (name, mime, len(content), content, status, now(), did))
        store.audit("document.uploaded", 0, {"document": did, "title": d["title"]})
        return doc_out(db.one("SELECT * FROM hr_documents WHERE id=?", (did,)))
    title = text(b.get("title"))
    if not title:
        raise err("Name the document.")
    category = b.get("category") if b.get("category") in DOC_CATEGORIES else "personal"
    employee = absint(b.get("employee_id"))
    if category != "personal" or (employee and employee != uid()):
        hr.require_hr()
    if category == "company":
        employee = 0
    elif not employee:
        employee = uid()
    status = {"personal": "verified" if hr.is_hr() and employee != uid() else "uploaded", "letter": "issued", "company": "published"}[category]
    new = db.insert("hr_documents", {"employee_id": employee, "title": title, "category": category, "status": status,
                                     "ack_required": 1 if category == "company" and b.get("ack_required") else 0,
                                     "name": name, "mime": mime, "size": len(content), "bytes": content, "created_by": uid(),
                                     "created_at": now(), "updated_at": now()})
    store.audit("document.added", 0, {"document": new, "title": title, "category": category, "employee_id": employee})
    return doc_out(db.one("SELECT * FROM hr_documents WHERE id=?", (new,)))


def request_doc(b: dict) -> dict:
    hr.require_hr()
    pid = absint(b.get("employee_id"))
    title = text(b.get("title"))
    if not pid or not hr.policy.eligible(pid) or not title:
        raise err("Choose a person and name the document you need.")
    due = valid_date(b.get("due_date")) or ""
    new = db.insert("hr_documents", {"employee_id": pid, "title": title, "category": "personal", "status": "requested",
                                     "note": textarea(b.get("note")), "due_date": due, "created_by": uid(), "created_at": now(), "updated_at": now()})
    store.audit("document.requested", 0, {"document": new, "title": title, "employee_id": pid})
    return doc_out(db.one("SELECT * FROM hr_documents WHERE id=?", (new,)))


def review_doc(did: int, b: dict) -> dict:
    hr.require_agency()
    d = db.one("SELECT * FROM hr_documents WHERE id=?", (absint(did),))
    if not visible_doc(d):
        raise err("Document not found.", 404)
    action = b.get("action")
    if action == "acknowledge":
        if d["category"] != "company":
            raise err("Only company documents are acknowledged.")
        if not db.one("SELECT 1 AS x FROM hr_document_acks WHERE document_id=? AND employee_id=?", (d["id"], uid())):
            db.insert("hr_document_acks", {"document_id": d["id"], "employee_id": uid(), "at": now()})
            store.audit("document.acknowledged", 0, {"document": d["id"], "title": d["title"]})
        return doc_out(d)
    hr.require_hr()
    if action == "verify":
        if not d["size"]:
            raise err("There is no file to verify yet.")
        db.run("UPDATE hr_documents SET status='verified', note=?, updated_at=? WHERE id=?", (textarea(b.get("note")), now(), d["id"]))
    elif action == "return":
        note = textarea(b.get("note"))
        if not note:
            raise err("Add a note so the person knows what to fix.")
        db.run("UPDATE hr_documents SET status='returned', note=?, updated_at=? WHERE id=?", (note, now(), d["id"]))
    elif action == "delete":
        db.run("DELETE FROM hr_document_acks WHERE document_id=?", (d["id"],))
        db.run("DELETE FROM hr_documents WHERE id=?", (d["id"],))
        store.audit("document.deleted", 0, {"document": d["id"], "title": d["title"]})
        return {"deleted": True}
    else:
        raise err("Choose verify, return, acknowledge or delete.")
    store.audit("document." + ("verified" if action == "verify" else "returned"), 0, {"document": d["id"], "title": d["title"], "employee_id": d["employee_id"]})
    return doc_out(db.one("SELECT * FROM hr_documents WHERE id=?", (d["id"],)))


def doc_link(did: int) -> dict:
    hr.require_agency()
    d = db.one("SELECT * FROM hr_documents WHERE id=?", (absint(did),))
    if not visible_doc(d) or not d["size"]:
        raise err("Document not found.", 404)
    return {"url": f"/api/hr/documents/{d['id']}/file?t={sign('doc', d['id'])}"}


def doc_file(did: int, token: str) -> dict:
    viewer = unsign("doc", absint(did), token)
    d = db.one("SELECT * FROM hr_documents WHERE id=?", (absint(did),))
    u = security.get_user(viewer)
    hr_user = bool(u) and (u["is_owner"] or "onespace_admin" in u["roles"] or "onespace_hr" in u["roles"])
    if not d or not d["size"] or not (d["employee_id"] in (0, viewer) or hr_user):
        raise err("Document not found.", 404)
    return d


# ---- opinions ---------------------------------------------------------------------------

def _questions(kind: str, b: dict) -> list[dict]:
    if kind == "poll":
        opts = [text(o) for o in (b.get("options") or []) if text(o)]
        if not 2 <= len(opts) <= 10:
            raise err("A poll needs 2–10 options.")
        return [{"type": "choice", "text": text(b.get("title")), "options": opts}]
    qs = []
    for q in (b.get("questions") or [])[:20]:
        t = text(q.get("text"))
        kind_q = q.get("type") if q.get("type") in ("choice", "scale", "text") else "text"
        if not t:
            continue
        opts = [text(o) for o in (q.get("options") or []) if text(o)] if kind_q == "choice" else []
        if kind_q == "choice" and len(opts) < 2:
            raise err(f"“{t}” needs at least 2 options.")
        qs.append({"type": kind_q, "text": t, "options": opts})
    if not qs:
        raise err("Add at least one question.")
    return qs


def poll_out(p: dict) -> dict:
    qs = json.loads(p["questions"])
    answers = db.q("SELECT * FROM poll_answers WHERE poll_id=?", (p["id"],))
    mine = next((json.loads(a["answers"]) for a in answers if a["employee_id"] == uid()), None)
    closed = p["status"] == "closed" or (p["closes_on"] and p["closes_on"] < store.today())
    results = []
    for i, q in enumerate(qs):
        vals = [json.loads(a["answers"])[i] for a in answers if len(json.loads(a["answers"])) > i]
        if q["type"] == "choice":
            counts = [sum(1 for v in vals if v == k) for k in range(len(q["options"]))]
            results.append({"counts": counts, "total": len(vals)})
        elif q["type"] == "scale":
            nums = [v for v in vals if isinstance(v, (int, float))]
            results.append({"average": round(sum(nums) / len(nums), 2) if nums else None, "total": len(nums)})
        else:
            results.append({"total": sum(1 for v in vals if v), "texts": [v for v in vals if v] if hr.is_hr() else []})
    show = p["kind"] == "poll" or hr.is_hr()  # survey results are for HR; poll results are shown to everyone
    return {"id": p["id"], "kind": p["kind"], "title": p["title"], "description": p["description"], "questions": qs,
            "anonymous": bool(p["anonymous"]), "closes_on": p["closes_on"], "closed": bool(closed), "status": "closed" if closed else "open",
            "created_by": hr.name_of(p["created_by"]), "created_at": p["created_at"],
            "responses": len(answers), "eligible": len(hr.agency_users()), "my_answers": mine,
            "results": results if (show and (mine is not None or hr.is_hr() or closed)) else None,
            "voters": [hr.name_of(a["employee_id"]) for a in answers] if hr.is_hr() and not p["anonymous"] else None}


def opinions() -> dict:
    hr.require_agency()
    polls = [poll_out(p) for p in db.q("SELECT * FROM polls ORDER BY id DESC")]
    ideas = []
    for i in db.q("SELECT * FROM ideas ORDER BY id DESC"):
        votes = db.val("SELECT COUNT(*) FROM idea_votes WHERE idea_id=?", (i["id"],))
        ideas.append({"id": i["id"], "title": i["title"], "body": i["body"], "status": i["status"], "created_at": i["created_at"], "votes": votes,
                      "author": "Anonymous" if i["anonymous"] else hr.name_of(i["employee_id"]), "mine": i["employee_id"] == uid(),
                      "voted": bool(db.one("SELECT 1 AS x FROM idea_votes WHERE idea_id=? AND employee_id=?", (i["id"], uid())))})
    ideas.sort(key=lambda x: (-x["votes"], -x["id"]))
    open_unanswered = sum(1 for p in polls if p["status"] == "open" and p["my_answers"] is None)
    return {"polls": polls, "ideas": ideas, "can_manage": hr.is_hr(), "waiting": open_unanswered}


def poll_save(b: dict) -> dict:
    hr.require_hr()
    kind = "survey" if b.get("kind") == "survey" else "poll"
    title = text(b.get("title"))
    if not title:
        raise err("Add a title or question.")
    qs = _questions(kind, b)
    closes = valid_date(b.get("closes_on")) or ""
    if closes and closes < store.today():
        raise err("The closing date has passed.")
    pid = db.insert("polls", {"kind": kind, "title": title, "description": textarea(b.get("description")), "questions": j(qs),
                              "anonymous": 0 if b.get("anonymous") is False else 1, "closes_on": closes, "created_by": uid(), "created_at": now()})
    store.audit("opinion.published", 0, {"poll": pid, "kind": kind, "title": title})
    return opinions()


def poll_answer(pid: int, b: dict) -> dict:
    hr.require_agency()
    p = db.one("SELECT * FROM polls WHERE id=?", (absint(pid),))
    if not p:
        raise err("Poll not found.", 404)
    if b.get("close"):
        hr.require_hr()
        db.run("UPDATE polls SET status='closed' WHERE id=?", (p["id"],))
        store.audit("opinion.closed", 0, {"poll": p["id"]})
        return opinions()
    if p["status"] == "closed" or (p["closes_on"] and p["closes_on"] < store.today()):
        raise err("This has closed.", 409)
    qs = json.loads(p["questions"])
    raw = b.get("answers")
    if not isinstance(raw, list) or len(raw) != len(qs):
        raise err("Answer every question.")
    clean = []
    for q, a in zip(qs, raw):
        if q["type"] == "choice":
            if not isinstance(a, int) or not 0 <= a < len(q["options"]):
                raise err(f"Choose an answer for “{q['text']}”.")
            clean.append(a)
        elif q["type"] == "scale":
            if not isinstance(a, int) or not 1 <= a <= 5:
                raise err(f"Choose 1–5 for “{q['text']}”.")
            clean.append(a)
        else:
            clean.append(textarea(a)[:2000] if a else "")
    db.run("INSERT INTO poll_answers (poll_id, employee_id, answers, at) VALUES (?,?,?,?) "
           "ON CONFLICT(poll_id, employee_id) DO UPDATE SET answers=excluded.answers, at=excluded.at", (p["id"], uid(), j(clean), now()))
    return opinions()


def idea_save(b: dict) -> dict:
    hr.require_agency()
    iid = absint(b.get("id"))
    if iid:
        i = db.one("SELECT * FROM ideas WHERE id=?", (iid,))
        if not i:
            raise err("Idea not found.", 404)
        if "vote" in b:
            if b["vote"]:
                db.run("INSERT OR IGNORE INTO idea_votes (idea_id, employee_id) VALUES (?,?)", (iid, uid()))
            else:
                db.run("DELETE FROM idea_votes WHERE idea_id=? AND employee_id=?", (iid, uid()))
            return opinions()
        if b.get("status") in ("new", "review", "planned", "done", "declined"):
            hr.require_hr()
            db.run("UPDATE ideas SET status=? WHERE id=?", (b["status"], iid))
            store.audit("idea.status", 0, {"idea": iid, "status": b["status"]})
            return opinions()
        raise err("Nothing to change.")
    title = text(b.get("title"))
    if not title:
        raise err("Give your idea a short title.")
    db.insert("ideas", {"employee_id": uid(), "title": title, "body": textarea(b.get("body")), "anonymous": 1 if b.get("anonymous") else 0, "created_at": now()})
    return opinions()


# ---- quick action badges ----------------------------------------------------------------

def badges() -> dict:
    if hr.policy.client() or not hr.policy.eligible(uid()):
        return {}
    docs = db.val("SELECT COUNT(*) FROM hr_documents WHERE employee_id=? AND status IN ('requested','returned')", (uid(),))
    docs += db.val("SELECT COUNT(*) FROM hr_documents d WHERE category='company' AND ack_required=1 AND NOT EXISTS "
                   "(SELECT 1 FROM hr_document_acks a WHERE a.document_id=d.id AND a.employee_id=?)", (uid(),))
    if hr.is_hr():
        docs += db.val("SELECT COUNT(*) FROM hr_documents WHERE status='uploaded' AND category='personal'")
    polls = sum(1 for p in db.q("SELECT * FROM polls WHERE status='open'") if (not p["closes_on"] or p["closes_on"] >= store.today())
                and not db.one("SELECT 1 AS x FROM poll_answers WHERE poll_id=? AND employee_id=?", (p["id"], uid())))
    month = store.today()[:7]
    new_slip = db.one("SELECT month FROM payslips WHERE employee_id=? AND status='published' ORDER BY month DESC LIMIT 1", (uid(),))
    nxt = db.one("SELECT h.* FROM holidays h WHERE h.date>=? AND (h.kind<>'optional' OR EXISTS (SELECT 1 FROM holiday_picks p WHERE p.holiday_id=h.id AND p.employee_id=?)) ORDER BY h.date LIMIT 1", (store.today(), uid()))
    return {"documents": docs, "opinions": polls, "payslip_new": bool(new_slip and new_slip["month"] >= (dt.date.fromisoformat(month + "-01") - dt.timedelta(days=1)).strftime("%Y-%m")),
            "next_holiday": {"name": nxt["name"], "date": nxt["date"], "days_away": (dt.date.fromisoformat(nxt["date"]) - dt.date.fromisoformat(store.today())).days} if nxt else None}
