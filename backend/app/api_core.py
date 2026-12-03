"""Core REST handlers (Onespace_API)."""
import copy
import json
import re
import sqlite3
import time as _time
from zoneinfo import available_timezones

from . import VERSION, account, automation, db, delivery, hr, mailer, policy, security, store, workflow
from .security import can, current_user, uid
from .util import (ApiError, absint, boolval, denied, err, gmnow, https_url, iso_now, is_email, is_numeric, key,
                   sanitize_email, text, textarea, to_int, valid_date)

TYPES = ["client", "project", "task", "campaign", "agreement", "report", "automation", "connection"]
STATUSES = {
    "client": ["active", "paused", "archived"],
    "project": ["draft", "pending_approval", "internal_approved", "changes_requested", "active", "paused", "completed", "archived"],
    "task": ["planned", "in_progress", "internal_review", "internal_approved", "client_review", "changes_requested", "approved", "published", "archived"],
    "campaign": ["draft", "active", "paused", "ended", "archived"],
    "agreement": ["draft", "pending_approval", "internal_approved", "changes_requested", "sent", "accepted", "declined", "superseded", "archived"],
    "report": ["draft", "pending_approval", "internal_approved", "changes_requested", "published", "superseded", "archived"],
    "automation": ["active", "paused", "archived"],
    "connection": ["configured", "disabled", "archived"],
}
FIELDS = {
    "client": ["company", "contact", "email", "phone", "website", "internal_notes", "tax_id", "portal_enabled", "portal_sections", "agreement_first"],
    "project": ["kind", "scope", "start_date", "end_date", "fee_minor", "currency", "members", "monthly_deliverables", "renewal_day", "hour_budget",
                "internal_notes", "agreement_id", "agreement_policy", "existing_agreement_url", "existing_agreement_date", "exception_reason"],
    "task": ["channel", "deliverable", "description", "asset_url", "estimate_minutes", "priority", "work_kind", "amount_minor", "invoice_status",
             "invoice_reference", "billing_note", "service_month", "scope_line_id"],
    "campaign": ["platform", "objective", "account_id", "external_campaign_id", "budget_minor", "spend_minor", "leads", "conversions",
                 "revenue_minor", "impressions", "clicks", "period_start", "period_end"],
    "agreement": ["body", "fee_minor", "currency", "scope", "revision", "monthly_deliverables", "template_id", "template_version", "engagement_kind",
                  "party_type", "party_name", "party_address", "party_email", "start_date", "end_date", "payment_terms"],
    "report": ["period_start", "period_end", "summary", "next_steps", "kind"],
    "connection": ["provider", "endpoint", "secret", "description"],
    "automation": ["trigger", "filter_type", "filter_status", "actions"],
}
ROLES = ["onespace_admin", "onespace_manager", "onespace_member", "onespace_finance", "onespace_client", "onespace_hr"]


def bootstrap() -> dict:
    user = current_user()
    client = policy.client()
    finance = can("onespace_finance")
    manager = policy.manager()
    team_cap = can("onespace_team")
    records = [policy.public_record(r) for r in store.records() if policy.read(r)]
    team = []
    if not client:
        for u in security.all_users():
            if not security.user_can(u, "onespace_access"):
                continue
            see_contact = team_cap or hr.is_hr()
            team.append({"id": u["id"], "name": u["name"], "roles": u["roles"], "email": u["email"] if see_contact else "",
                         "client_id": int(u["client_id"]) if see_contact else 0,
                         "verified": (u["verified_email"] or "") == u["email"].lower(), "capacity": float(u["daily_hours"] or 8),
                         "role": hr.role_key(u), "owner": bool(u["is_owner"]), "team": u.get("team") or "",
                         "reports_to": int(u.get("reports_to") or 0), "job_title": u.get("job_title") or "",
                         "phone": (u.get("phone") or "") if see_contact else ""})
    ledger = []
    if (finance and not client) or (client and "funds" in policy.portal_sections()):
        ledger = (db.q("SELECT id,client_id,campaign_id,kind,amount_minor,currency,entry_date,note,reversal_of FROM ledger WHERE client_id=? ORDER BY id DESC",
                       (policy.client_id(),)) if client else db.q("SELECT * FROM ledger ORDER BY id DESC"))
    time_rows, timer = [], None
    if not client:
        time_rows = (db.q("SELECT * FROM time ORDER BY id DESC") if (manager or team_cap)
                     else db.q("SELECT * FROM time WHERE user_id=? ORDER BY id DESC", (uid(),)))
        timer = db.one("SELECT * FROM timers WHERE user_id=?", (uid(),))
    s = store.settings()
    s.pop("update_key", None)
    if not policy.admin():
        s.pop("update_feed", None)
    jobs = db.q("SELECT id,status,attempts,next_at,last_error,created_at FROM jobs ORDER BY id DESC LIMIT 50") if policy.admin() else []
    audit = db.q("SELECT * FROM audit ORDER BY id DESC LIMIT 100") if policy.admin() else []
    return {
        "user": {"id": user["id"], "name": user["name"], "client": client, "client_id": policy.client_id(),
                 "portal_sections": policy.portal_sections() if client else [],
                 "role": hr.role_key(user), "team": user.get("team") or "", "reports_to": int(user.get("reports_to") or 0),
                 "job_title": user.get("job_title") or ""},
        "permissions": {"manage": manager, "finance": finance, "team": team_cap, "settings": policy.admin(),
                        "hr": hr.is_hr(), "head": hr.role_key(user) == "head"},
        "hr": hr.boot_block(),
        "records": records, "team": team, "ledger": ledger, "time": time_rows, "timer": timer, "settings": s,
        "jobs": jobs, "audit": audit, "version": VERSION, "update_url": "",
        "delivery_config": delivery.config() if not client else None, "profile": account.profile(),
        "approval_flows": workflow.flows() if not client else None,
        "templates": workflow.templates() if not client and (manager or finance) else [],
        "cron_due": None,
    }


def audit_record(r: dict | None):
    if not r:
        return None
    d = dict(r["data"])
    d.pop("secret", None)
    return {k: r[k] for k in ("title", "status", "client_id", "project_id", "assigned_to", "visible", "due_date")} | {"data": d}


def clean_data(rtype: str, inp, old: dict | None = None) -> dict:
    if not isinstance(inp, dict):
        raise err("Details must be an object.")
    data = copy.deepcopy(old or {})
    for k in FIELDS[rtype]:
        if k not in inp:
            continue
        v = inp[k]
        if k in ("members", "monthly_deliverables", "actions", "portal_sections"):
            if not isinstance(v, list):
                raise err(f"{k} must be a list.")
            if k == "portal_sections":
                v = [x for x in v if x in ("agreement", "project", "task", "campaign", "report", "funds")]
            elif k == "members":
                v = list(dict.fromkeys(absint(x) for x in v))
                for member in v:
                    if not policy.eligible(member):
                        raise err("Project members must be agency users.")
            elif k == "monthly_deliverables":
                if len(v) > 20:
                    raise err("Use up to 20 deliverable types.")
                clean = []
                for index, a in enumerate(v):
                    qty = to_int(a.get("quantity")) if isinstance(a, dict) else 0
                    if not isinstance(a, dict) or not a.get("title") or qty < 1 or qty > 100:
                        raise err("Each deliverable needs a name and a quantity of 1–100.")
                    clean.append({"id": key(a.get("id") or f"legacy_{index}"), "components": textarea(a.get("components")),
                                  "title": text(a["title"]), "quantity": qty, "channel": text(a.get("channel") or "Organic"),
                                  "estimate_minutes": max(0, min(10000, to_int(a.get("estimate_minutes", 60))))})
                if len({x["id"] for x in clean}) != len(clean):
                    raise err("Each scope line needs a unique ID. Remove and re-add duplicate lines.")
                v = clean
            else:
                v = automation.validate_actions(v)
        elif k in ("portal_enabled", "agreement_first"):
            v = boolval(v)
        elif re.search(r"_minor$|^(leads|conversions|impressions|clicks|estimate_minutes|renewal_day|revision|agreement_id)$", k):
            if not is_numeric(v) or float(v) < 0 or float(v) > 100000000000 or float(v) != int(float(v)):
                raise err(f"{k} must be a non-negative whole number.")
            v = int(float(v))
            if k == "renewal_day" and (v < 1 or v > 28):
                raise err("Renewal day must be 1–28.")
        elif k == "hour_budget":
            if not is_numeric(v) or float(v) < 0:
                raise err("Hours must be positive.")
            v = float(v)
        elif k in ("start_date", "end_date", "period_start", "period_end", "existing_agreement_date"):
            v = valid_date(v)
            if v is False:
                raise err("Use a valid YYYY-MM-DD date.")
        elif k in ("website", "asset_url", "endpoint", "existing_agreement_url"):
            raw = inp[k]
            v = https_url(v)
            if raw and not v:
                raise err("Use an HTTPS URL.")
        elif k == "secret":
            if v == "" or v is None:
                continue
            v = automation.encrypt(str(v))
        elif k == "email":
            raw = inp[k]
            v = sanitize_email(v)
            if raw and not is_email(v):
                raise err("Enter a valid email.")
        else:
            v = textarea(v)
            if len(v) > 60000:
                raise err("Text is too long.")
        data[k] = v
    for a, b in (("start_date", "end_date"), ("period_start", "period_end")):
        if data.get(a) and data.get(b) and data[a] > data[b]:
            raise err("End date must follow start date.")
    if "currency" in data and data["currency"] != (store.settings().get("currency") or "INR"):
        raise err("Use the agency currency. Mixed currencies are not supported in this release.")
    if rtype == "agreement" and "engagement_kind" in data and data["engagement_kind"] not in ("project", "retainer"):
        raise err("Choose project or retainer.")
    if rtype == "project" and (data.get("kind") or "project") not in ("project", "retainer"):
        raise err("Choose project or retainer.")
    if rtype == "automation" and (data.get("trigger") not in ("record.created", "record.updated", "status.changed", "daily.overdue")
                                  or data.get("filter_type") not in ("task", "project", "campaign")):
        raise err("Choose a valid trigger and delivery record type.")
    if rtype == "task":
        data["work_kind"] = data.get("work_kind") or "committed"
        if data["work_kind"] not in ("committed", "additional_billable", "complimentary"):
            raise err("Choose committed, billable additional or complimentary work.")
        data["invoice_status"] = data.get("invoice_status") or "not_required"
        if data["invoice_status"] not in ("not_required", "to_invoice", "invoiced"):
            raise err("Choose a valid invoice status.")
        if data["work_kind"] != "additional_billable":
            data["invoice_status"] = "not_required"
            data["amount_minor"] = 0
            data["invoice_reference"] = ""
        elif data["invoice_status"] == "not_required":
            data["invoice_status"] = "to_invoice"
        if data["work_kind"] == "additional_billable" and not data.get("amount_minor"):
            raise err("Enter a positive amount for additional billable work.")
        if data["invoice_status"] == "invoiced" and not data.get("invoice_reference"):
            raise err("Add the invoice reference when marking work invoiced.")
        if data.get("service_month") and not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", data["service_month"]):
            raise err("Use a valid service month.")
    return data


def save(rid: int, b) -> dict:
    old = store.get(rid) if rid else None
    if rid and not old:
        raise err("Record not found.", 404)
    if not isinstance(b, dict):
        raise err("Send a JSON object.")
    rtype = old["type"] if old else (b.get("type") or "")
    if rtype not in TYPES:
        raise err("Unknown record type.")
    if not policy.write(rtype, old):
        raise denied()
    if old and ("version" not in b or to_int(b["version"]) != old["version"]):
        raise err("This record changed. Refresh before saving.", 409)
    if old and rtype == "agreement" and old["status"] not in ("draft", "changes_requested"):
        raise err("Sent agreements are locked. Create a new revision.")
    if old and rtype == "report" and old["status"] == "published":
        raise err("Published reports are locked. Create a new report.")
    member = not policy.manager() and not can("onespace_finance") and not policy.admin()
    if member:
        b = {k: v for k, v in b.items() if k in ("version", "status", "data")}
        b["data"] = {k: v for k, v in (b.get("data") or {}).items() if k in ("description", "asset_url")}
    o = old or {}
    due = valid_date(b.get("due_date", o.get("due_date")))
    row = {"type": rtype, "title": text(b.get("title", o.get("title", ""))),
           "client_id": absint(b.get("client_id", o.get("client_id", 0))), "project_id": absint(b.get("project_id", o.get("project_id", 0))),
           "assigned_to": absint(b.get("assigned_to", o.get("assigned_to", 0))),
           "visible": 1 if boolval(b.get("visible", o.get("visible", False))) else 0,
           "status": key(b.get("status", o.get("status", STATUSES[rtype][0]))), "due_date": due}
    if not row["title"] or len(row["title"]) > 240 or due is False:
        raise err("Add a title (maximum 240 characters) and a valid due date.")
    if row["status"] not in STATUSES[rtype]:
        raise err("Invalid status.")
    if member and row["status"] not in ("planned", "in_progress", "internal_review", "changes_requested"):
        raise err("A manager must send work for client review.")
    if rtype == "task":
        frm = o.get("status", "planned")
        to = row["status"]
        flow = {"planned": ["in_progress", "archived"], "in_progress": ["internal_review", "archived"],
                "internal_review": ["client_review", "changes_requested", "archived"], "client_review": ["changes_requested", "archived"],
                "changes_requested": ["in_progress", "internal_review", "archived"], "approved": ["published", "archived"],
                "published": ["archived"], "archived": ["planned"]}
        if not old and to != "planned":
            raise err("New deliverables start as planned.")
        if to != frm and to not in flow.get(frm, []):
            raise err("Follow the delivery review stages. Client approval is recorded in the portal.")
        if to in ("client_review", "approved", "published"):
            row["visible"] = 1
    if rtype in ("project", "task", "campaign", "agreement", "report") and not (rtype == "agreement" and not row["client_id"]):
        c = store.get(row["client_id"])
        if not c or c["type"] != "client":
            raise err("Choose an existing client.")
    else:
        row["client_id"] = 0
        row["project_id"] = 0
    if old and row["client_id"] != old["client_id"]:
        raise err("Client ownership cannot be changed. Create a new record.")
    if row["project_id"]:
        p = store.get(row["project_id"])
        if not p or p["type"] != "project" or p["client_id"] != row["client_id"]:
            raise err("The project must belong to the selected client.")
    if row["assigned_to"] and not policy.eligible(row["assigned_to"]):
        raise err("Choose an agency team member.")
    data = clean_data(rtype, b.get("data") or {}, o.get("data"))
    if rtype == "task" and old and old["status"] in ("client_review", "approved", "published") and row["status"] != "changes_requested":
        for k in ("description", "asset_url", "deliverable"):
            if (data.get(k) or "") != (old["data"].get(k) or ""):
                raise err("Reviewed work is locked. Request changes before revising the content.")
        if row["title"] != old["title"]:
            raise err("Reviewed work is locked. Request changes before renaming.")
    if rtype == "task" and row["status"] == "published" and o.get("status") != "published":
        data["published_at"] = store.today()
    if rtype == "report" and row["status"] == "published":
        raise err("Use the report approval workflow to publish.")
    if rtype == "client":
        for k in ("portal_enabled", "portal_sections", "agreement_first"):
            if k in (b.get("data") or {}) and not can("onespace_team"):
                raise denied()
        if data.get("agreement_first") and "agreement" not in (data.get("portal_sections") or []):
            data["portal_sections"] = list(data.get("portal_sections") or []) + ["agreement"]
    if rtype == "project" and data.get("agreement_id"):
        a = store.get(data["agreement_id"])
        if not a or a["type"] != "agreement" or a["client_id"] != row["client_id"] or a["status"] != "accepted":
            raise err("Choose an accepted agreement belonging to this client.")
        data["monthly_deliverables"] = a["data"].get("monthly_deliverables") or []
        data["fee_minor"] = a["data"].get("fee_minor") or 0
        data["scope"] = a["data"].get("scope") or ""
    if rtype == "task" and not old:
        data["delivery"] = {"state": "unplanned", "steps": []}
        row["visible"] = 0
    row["data"] = data
    delivery.guard(row, old)
    workflow.guard(row, old)
    if rtype == "client":
        result = store.save_client(row, old)
    elif old:
        result = store.update(rid, old["version"], row)
    else:
        result = store.insert(row)
    store.audit("record.updated" if old else "record.created", result["id"],
                {"type": rtype, "before": audit_record(old), "after": audit_record(result)})
    automation.emit("record.updated" if old else "record.created", result)
    if old and old["status"] != row["status"]:
        automation.emit("status.changed", result)
    return policy.public_record(result)


def decision(rid: int, b: dict) -> dict:
    r = store.get(rid)
    if not policy.client() or not policy.read(r):
        raise denied()
    if r["type"] not in ("task", "agreement") or r["status"] not in ("client_review", "sent"):
        raise err("This item is not awaiting approval.")
    if to_int(b.get("version")) != r["version"]:
        raise err("This item changed. Reload before approving.", 409)
    choice = b.get("decision") or ""
    if choice not in ("approve", "changes"):
        raise err("Choose approve or request changes.")
    name = text(b.get("name"))
    feedback = textarea(b.get("feedback"))
    if not name or (choice == "changes" and not feedback):
        raise err("Add your name and feedback when requesting changes.")
    d = copy.deepcopy(r["data"])
    d.update({"decision_name": name, "decided_at": iso_now(), "feedback": feedback})
    if r["type"] == "agreement":
        status = "accepted" if choice == "approve" else "changes_requested"
    else:
        status = "approved" if choice == "approve" else "changes_requested"
    out = store.update(r["id"], r["version"], {"status": status, "data": d})
    store.audit("client." + status, r["id"], {"name": name, "feedback": feedback, "document_hash": d.get("document_hash"), "version": r["version"]})
    automation.emit("status.changed", out)
    if out["type"] == "agreement":
        delivery.wpd(out)
    if out["type"] == "task":
        out = delivery.sync_review(out)
    return policy.public_record(out)


def ledger(b: dict) -> dict:
    if not can("onespace_finance") or policy.client():
        raise denied()
    cid = absint(b.get("client_id"))
    c = store.get(cid)
    if not c or c["type"] != "client":
        raise err("Choose a client.")
    kind = b.get("kind") or ""
    amount = b.get("amount_minor", 0)
    if (kind not in ("deposit", "spend", "refund", "tax") or not is_numeric(amount) or float(amount) <= 0
            or float(amount) > 100000000000 or float(amount) != int(float(amount))):
        raise err("Choose a valid entry type and amount in minor currency units.")
    amount = int(float(amount))
    currency = b.get("currency") or store.settings().get("currency") or "INR"
    if currency != (store.settings().get("currency") or "INR"):
        raise err("Currency must match agency currency.")
    day = valid_date(b.get("entry_date"))
    if not day:
        raise err("Choose an entry date.")
    campaign = absint(b.get("campaign_id"))
    if campaign:
        r = store.get(campaign)
        if not r or r["type"] != "campaign" or r["client_id"] != cid:
            raise err("Campaign must belong to this client.")
    ref = text(b.get("external_id"))
    if not ref or len(ref) > 150:
        raise err("Add a unique reference, up to 150 characters.")
    try:
        eid = db.insert("ledger", {"client_id": cid, "campaign_id": campaign, "kind": kind,
                                   "amount_minor": amount if kind == "deposit" else -amount, "currency": currency,
                                   "entry_date": day, "note": textarea(b.get("note")), "external_id": f"client:{cid}:{ref}",
                                   "created_by": uid(), "created_at": gmnow()})
    except sqlite3.IntegrityError:
        raise err("Reference already recorded or save failed. No duplicate was added.", 409)
    store.audit("funds." + kind, cid, {"entry_id": eid, "amount_minor": amount})
    return {"id": eid, "balance_minor": store.balance(cid)}


def reverse(eid: int, b: dict) -> dict:
    if not can("onespace_finance") or policy.client():
        raise denied()
    r = db.one("SELECT * FROM ledger WHERE id=?", (eid,))
    if not r:
        raise err("Entry not found.", 404)
    if r["kind"] == "reversal":
        raise err("A reversal cannot be reversed. Add a corrected entry.")
    note = textarea(b.get("note"))
    if not note:
        raise err("Add a reason for this correction.")
    try:
        nid = db.insert("ledger", {"client_id": r["client_id"], "campaign_id": r["campaign_id"], "kind": "reversal",
                                   "amount_minor": -int(r["amount_minor"]), "currency": r["currency"], "entry_date": store.today(),
                                   "note": note, "external_id": f"reversal:{r['id']}", "reversal_of": r["id"],
                                   "created_by": uid(), "created_at": gmnow()})
    except sqlite3.IntegrityError:
        raise err("This entry has already been reversed, or could not be saved.", 409)
    store.audit("funds.reversal", r["client_id"], {"entry_id": r["id"], "reason": note})
    return {"id": nid}


def time_entry(b: dict) -> dict:
    if policy.client():
        raise denied()
    r = store.get(absint(b.get("task_id")))
    if not r or r["type"] != "task" or not policy.read(r):
        raise denied()
    minutes = b.get("minutes", 0)
    day = valid_date(b.get("work_date"))
    if (not is_numeric(minutes) or float(minutes) != int(float(minutes)) or float(minutes) < 1 or float(minutes) > 1440
            or not day or day > store.today()):
        raise err("Log 1–1440 whole minutes on today or an earlier date.")
    minutes = int(float(minutes))
    step = key(b.get("step_id"))
    if step:
        found = any(part["id"] == step and to_int(part.get("user_id")) == uid()
                    for part in (r["data"].get("delivery") or {}).get("steps") or [])
        if not found:
            raise err("Log step time only against your assigned step.")
    total = int(db.val("SELECT COALESCE(SUM(minutes),0) FROM time WHERE user_id=? AND work_date=?", (uid(), day)) or 0)
    if total + minutes > 1440:
        raise err("Daily time cannot exceed 24 hours.")
    tid = db.insert("time", {"user_id": uid(), "task_id": r["id"], "step_id": step, "minutes": minutes, "work_date": day,
                             "note": textarea(b.get("note")), "created_at": gmnow()})
    return {"id": tid}


def timer(b: dict) -> dict:
    if policy.client():
        raise denied()
    action = b.get("action") or ""
    me = uid()
    if action == "start":
        r = store.get(absint(b.get("task_id")))
        if not r or r["type"] != "task" or not policy.read(r):
            raise denied()
        try:
            db.insert("timers", {"user_id": me, "task_id": r["id"], "started_at": int(_time.time())})
        except sqlite3.IntegrityError:
            raise err("Stop your running timer first.", 409)
        return {"started_at": int(_time.time())}
    if action not in ("stop", "discard"):
        raise err("Choose start, stop or discard.")
    r = db.one("SELECT * FROM timers WHERE user_id=?", (me,))
    if not r:
        raise err("There is no running timer.", 409)
    if action == "stop":
        minutes = max(1, -(-(int(_time.time()) - int(r["started_at"])) // 60))
        if minutes > 1440:
            raise err("Timer exceeds 24 hours. Discard it and log the actual time manually.")
        time_entry({"task_id": r["task_id"], "minutes": minutes, "work_date": store.today(), "note": "Timer session"})
    db.run("DELETE FROM timers WHERE user_id=?", (me,))
    return {"stopped": True}


def team(b: dict) -> dict:
    if policy.client() or not (can("onespace_team") or hr.is_hr()):
        raise denied()
    role = b.get("role") or ""
    if role not in ROLES:
        raise err("Choose an Onespace role.")
    if role == "onespace_admin" and not policy.admin():
        raise err("Only a Main Admin can make someone a Main Admin.", 403)
    roles = [role]
    if b.get("finance") and role not in ("onespace_client", "onespace_finance", "onespace_admin"):
        if not policy.admin():
            raise err("Only a Main Admin can give Finance access.", 403)
        roles.append("onespace_finance")
    cid = absint(b.get("client_id"))
    if role == "onespace_client":
        c = store.get(cid)
        if not c or c["type"] != "client":
            raise err("Link this portal user to a client.")
    else:
        cid = 0
    pid = absint(b.get("id"))
    email = sanitize_email(b.get("email")).lower()
    name = text(b.get("name"))
    hours = b.get("capacity", 8)
    if not is_numeric(hours) or float(hours) <= 0 or float(hours) > 24:
        raise err("Daily capacity must be between 0 and 24 hours.")
    if pid:
        u = security.get_user(pid)
        if not u or u["is_owner"] or pid == uid():
            raise err("Edit this account through the server command line (python -m app.cli).")
        if not set(u["roles"]) & set(ROLES):
            raise err("Only existing Onespace accounts can be changed here.")
        if ("onespace_admin" in u["roles"]) and not policy.admin():
            raise err("Only a Main Admin can change another Main Admin.", 403)
        db.run("UPDATE users SET roles=?, name=? WHERE id=?", (json.dumps(roles), name or u["name"], pid))
    else:
        if not name or not is_email(email):
            raise err("Add a name and valid email.")
        if security.email_exists(email):
            raise err("This email already has an account. Edit that person instead.")
        pid = security.create_user(email, name, roles)
    db.run("UPDATE users SET client_id=?, daily_hours=? WHERE id=?", (cid, float(hours), pid))
    if role != "onespace_client":
        boss = absint(b.get("reports_to"))
        if boss and (boss == pid or not policy.eligible(boss)):
            raise err("Reports to must be another agency person.")
        seen, cur = {pid}, boss
        while cur:  # refuse loops such as A reports to B and B reports to A
            if cur in seen:
                raise err("That reporting line would make a loop.")
            seen.add(cur)
            cur = int((security.get_user(cur) or {}).get("reports_to") or 0)
        db.run("UPDATE users SET team=?, reports_to=?, job_title=? WHERE id=?",
               (text(b.get("team")), boss, text(b.get("job_title")) if "job_title" in b else (security.get_user(pid) or {}).get("job_title", ""), pid))
    if b.get("send_invite"):
        u = security.get_user(pid)
        mailer.send(u["email"], "You have been invited to Onespace",
                    f"Hello {u['name']},\n\nAn Onespace account has been created for you.\n\n"
                    "Open the Onespace site and sign in with this email address. A one-time 6-digit code will be "
                    "emailed to you each time you sign in.\n\nIf you were not expecting this, ignore this email.")
    store.audit("team.saved", pid, {"role": role, "roles": roles, "client_id": cid, "team": text(b.get("team")),
                                    "reports_to": absint(b.get("reports_to"))})
    return {"id": pid}


def settings_save(b: dict) -> dict:
    if not policy.admin():
        raise denied()
    s = store.settings()
    if "agency" in b:
        s["agency"] = text(b["agency"])
    if "timezone" in b:
        if b["timezone"] not in available_timezones():
            raise err("Enter an IANA timezone, such as Asia/Kolkata.")
        s["timezone"] = b["timezone"]
    if "daily_hours" in b:
        if not is_numeric(b["daily_hours"]) or float(b["daily_hours"]) <= 0 or float(b["daily_hours"]) > 24:
            raise err("Daily hours must be 1–24.")
        s["daily_hours"] = float(b["daily_hours"])
    if "currency" in b and b["currency"] != (s.get("currency") or "INR"):
        if db.val("SELECT COUNT(*) FROM ledger") or store.records("project") or store.records("agreement"):
            raise err("Currency is locked after financial records are created.")
        if b["currency"] not in ("INR", "USD", "EUR", "GBP", "AED"):
            raise err("Choose a supported currency.")
        s["currency"] = b["currency"]
    if "update_feed" in b:
        url = https_url(b["update_feed"])
        if b["update_feed"] and not url:
            raise err("Update feed must be HTTPS.")
        s["update_feed"] = url
    if "deliverable_types" in b:
        types = list(dict.fromkeys(t for t in (text(x) for x in str(b["deliverable_types"]).split("\n")) if t))
        if not types or len(types) > 100:
            raise err("Add between 1 and 100 deliverable types, one per line.")
        s["deliverable_types"] = "\n".join(types)
    db.update_option("onespace_settings", s)
    store.audit("settings.updated")
    return {"saved": True}


def snapshot(cid: int, pid: int, start: str, end: str) -> dict:
    tasks = [r for r in store.records("task") if r["client_id"] == cid and (not pid or r["project_id"] == pid)
             and r["due_date"] and start <= r["due_date"] <= end and r["status"] != "archived"]
    campaigns = [r for r in store.records("campaign") if r["client_id"] == cid and (not pid or r["project_id"] == pid)
                 and r["data"].get("period_start") and r["data"].get("period_end")
                 and r["data"]["period_start"] >= start and r["data"]["period_end"] <= end and r["status"] != "archived"]
    perf = {"spend_minor": 0, "leads": 0, "conversions": 0, "revenue_minor": 0, "impressions": 0, "clicks": 0}
    for r in campaigns:
        for k in perf:
            perf[k] += to_int(r["data"].get(k))
    minutes = int(db.val("SELECT COALESCE(SUM(t.minutes),0) FROM time t JOIN records r ON t.task_id=r.id "
                         "WHERE r.client_id=? AND (?=0 OR r.project_id=?) AND t.work_date BETWEEN ? AND ?",
                         (cid, pid, pid, start, end)) or 0)
    out = {"generated_at": iso_now(), "planned": len(tasks), "delivered": sum(1 for r in tasks if r["status"] == "published"),
           "approved": sum(1 for r in tasks if r["status"] == "approved"), "minutes": minutes, "performance": perf,
           "campaign_count": len(campaigns),
           "measurement_note": "Delivery uses due dates. Campaign metrics include only measurement periods fully contained in this "
                               "reporting period; figures are entered or imported, not live ad-platform data."}
    out.update(delivery.report_data(cid, pid, start, end))
    return out


def retainers() -> dict:
    if not policy.manager():
        raise denied()
    return {"created": automation.retainers()}


def run_automations() -> dict:
    if not policy.admin():
        raise denied()
    automation.tick()
    return {"processed": True}


def connection_test(rid: int) -> dict:
    if not policy.admin():
        raise denied()
    r = store.get(rid)
    if not r or r["type"] != "connection":
        raise err("Connection not found.", 404)
    response = automation.request(r, "GET")
    code = response.status_code
    d = copy.deepcopy(r["data"])
    d["last_test_at"] = iso_now()
    d["last_http_code"] = code
    store.update(r["id"], r["version"], {"data": d})
    return {"http_code": code, "ok": 200 <= code < 300}
