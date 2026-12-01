"""Named, sequential approvals. Every submission snapshots its route and content (Onespace_Workflow)."""
import copy
import re
import secrets

from . import api_core, automation, db, delivery, policy, security, store
from .security import can, uid
from .util import absint, denied, err, iso_now, jenc, key, sha256, text, textarea, to_int

MODULES = {"agreement": "Agreements", "project": "Committed scope", "task": "Delivery review", "report": "Reports"}
VARIABLES = ["agency_name", "party_name", "party_address", "party_email", "start_date", "end_date", "service_scope",
             "deliverables", "fee", "payment_terms"]


def flows() -> dict:
    return db.get_option("onespace_flows", {"version": 1, "modules": {}})


def eligible(user_id) -> bool:
    return policy.eligible(user_id)


def assigned(r: dict) -> bool:
    if policy.client() or not eligible(uid()):
        return False
    steps = ((r.get("data") or {}).get("approval") or {}).get("steps") or []
    return uid() in [int(s.get("user_id") or 0) for s in steps]


def flows_save(b: dict) -> dict:
    if not policy.admin():
        raise denied()
    old = flows()
    if to_int(b.get("version")) != old["version"]:
        raise err("Approval settings changed. Refresh first.", 409)
    modules = {}
    for mod in MODULES:
        route = (b.get("modules") or {}).get(mod) or []
        if not isinstance(route, list) or len(route) > 8:
            raise err("Use up to eight approval steps per module.")
        steps = []
        for s in route:
            user_id = absint(s.get("user_id"))
            if not eligible(user_id):
                raise err("Every approval step needs an active agency user.")
            label = text(s.get("label") or "Review")
            if not label:
                raise err("Name each approval step.")
            steps.append({"user_id": user_id, "label": label})
        modules[mod] = steps
    out = {"version": old["version"] + 1, "modules": modules}
    db.update_option("onespace_flows", out)
    store.audit("approval.flows_changed", 0, {"before": old, "after": out})
    return out


def templates() -> list:
    saved = db.get_option("onespace_templates")
    if isinstance(saved, list):
        return saved
    base = ("AGREEMENT\n\nAgency: {{agency_name}}\nOther party: {{party_name}}\nAddress: {{party_address}}\n"
            "Contact: {{party_email}}\n\nPeriod: {{start_date}} to {{end_date}}\n\nSCOPE\n{{service_scope}}\n\n"
            "DELIVERABLES\n{{deliverables}}\n\nFEE\n{{fee}}\n\nPAYMENT SCHEDULE\n{{payment_terms}}\n\nCHANGES\n"
            "Work outside this scope will be discussed and recorded separately before it is scheduled.\n\nREVIEW\n"
            "Both parties should review the completed terms and record any requested changes before acceptance.")
    return [{"id": i, "title": t, "version": 1, "active": True, "body": base.replace("AGREEMENT", h)}
            for i, t, h in [("retainer", "Monthly retainer", "MONTHLY RETAINER AGREEMENT"),
                            ("project", "Project services", "PROJECT SERVICES AGREEMENT"),
                            ("supplier", "Vendor / production", "VENDOR / PRODUCTION AGREEMENT")]]


def template_save(b: dict) -> dict:
    if not policy.admin():
        raise denied()
    all_t = templates()
    tid = key(b.get("id")) or "tpl_" + secrets.token_hex(6)
    idx = next((i for i, t in enumerate(all_t) if t["id"] == tid), None)
    old = all_t[idx] if idx is not None else None
    if old and to_int(b.get("version")) != old["version"]:
        raise err("This template changed. Refresh first.", 409)
    title = text(b.get("title"))
    body = textarea(b.get("body"))
    if not title or not body or len(body) > 60000:
        raise err("Add a template name and terms (up to 60,000 characters).")
    if set(re.findall(r"\{\{\s*([a-z_]+)\s*\}\}", body)) - set(VARIABLES):
        raise err("Use only the supported variables shown below the editor.")
    active = b.get("active")
    out = {"id": tid, "title": title, "body": body,
           "active": active is True or str(active).lower() in ("true", "1"),
           "version": (old["version"] if old else 0) + 1}
    if idx is None:
        all_t.append(out)
    else:
        all_t[idx] = out
    db.update_option("onespace_templates", all_t)
    store.audit("agreement.template_saved", 0, {"before": old, "after": out})
    return out


def template_render(b: dict) -> dict:
    if not policy.manager() and not can("onespace_finance"):
        raise denied()
    matches = [t for t in templates() if t["id"] == (b.get("id") or "") and t.get("active")]
    if not matches:
        raise err("Choose an active template.")
    t = matches[0]
    variables = b.get("variables") or {}
    values = {k: textarea(variables.get(k)) for k in VARIABLES}
    body = re.sub(r"\{\{\s*([a-z_]+)\s*\}\}", lambda m: values.get(m.group(1)) or m.group(0), t["body"])
    return {"body": body, "template_id": t["id"], "template_version": t["version"]}


def validate_scope(r: dict) -> None:
    d = r["data"]
    if d.get("replaces_wpd_id"):
        old = store.get(d["replaces_wpd_id"])
        if old and old["status"] == "active":
            raise err("Pause the previous WPD before activating its replacement. Existing tasks remain unchanged; "
                      "review any scope reductions in Monthly delivery.")
    pol = d.get("agreement_policy") or "required"
    if pol == "required":
        a = store.get(to_int(d.get("agreement_id")))
        if not a or a["type"] != "agreement" or a["status"] != "accepted" or a["client_id"] != r["client_id"]:
            raise err("Link the client’s accepted agreement before submitting or activating this scope.")
    elif pol == "existing_signed":
        if not d.get("existing_agreement_url") or not d.get("existing_agreement_date"):
            raise err("Add the existing signed agreement link and signed date.")
    elif pol == "legacy_exception":
        if len((d.get("exception_reason") or "").strip()) < 10:
            raise err("Explain the legacy agreement exception for the scope approvers.")
    else:
        raise err("Choose an agreement policy.")
    if d.get("kind") == "retainer" and not d.get("monthly_deliverables"):
        raise err("Add monthly committed deliverables before approval.")


def guard(row: dict, old: dict | None) -> None:
    """Ordinary record edits must never impersonate a workflow transition. Mutates row."""
    rtype = row["type"]
    if rtype not in MODULES:
        return
    frm = old["status"] if old else ""
    to = row["status"]
    d = row["data"]
    if old and ((old["data"].get("approval") or {}).get("status")) == "pending":
        raise err("This version is awaiting approval. Request changes or withdraw it before editing.")
    if rtype in ("agreement", "report"):
        if old and frm not in ("draft", "changes_requested"):
            raise err("This version is locked. Create a revision to change it.")
        if to not in ("draft", "changes_requested") or (not old and to != "draft"):
            raise err("Save a draft, then use Submit for approval.")
        if rtype == "agreement" and old and frm == "changes_requested" and old["data"].get("document_hash"):
            raise err("Create a new revision to respond to the client’s changes.")
        row["visible"] = 0
    if rtype == "project":
        if not old and to != "draft":
            raise err("New engagements start as drafts and require scope approval.")
        if old and to != frm and not (to == "draft" or (frm in ("active", "paused") and to in ("paused", "completed", "archived"))):
            raise err("Use the approval workflow to activate an engagement.")
        changed = bool(old) and (row["title"] != old["title"] or d != old["data"])
        if changed and frm not in ("draft", "changes_requested"):
            row["status"] = "draft"
            row["visible"] = 0
            d.pop("approval", None)
            d["scope_reapproval_required"] = True
        if row["status"] not in ("active", "paused", "completed"):
            row["visible"] = 0
    if rtype == "task" and to in ("internal_approved", "client_review") and frm != to:
        raise err("Submit for internal approval, then share the approved work.")
    if rtype == "task" and frm == "internal_approved":
        raise err("Approved work is locked. Request changes before editing.")
    if old and frm in ("draft", "changes_requested") and (d.get("approval") or {}).get("status") == "approved":
        d.pop("approval", None)


def content_hash(r: dict, d: dict) -> str:
    return sha256(jenc([r["title"], r["client_id"], d]))


def act(rid: int, b: dict) -> dict:
    r = store.get(rid)
    if not r or r["type"] not in MODULES or not policy.read(r):
        raise denied()
    if to_int(b.get("version")) != r["version"]:
        raise err("This item changed. Refresh before acting.", 409)
    action = b.get("action") or ""
    d = copy.deepcopy(r["data"])
    a = d.get("approval") or {}
    status = r["status"]
    visible = r["visible"]
    can_write = policy.write(r["type"], r)
    note = textarea(b.get("note"))
    me = uid()
    if action == "revise":
        if not can_write or r["type"] not in ("agreement", "report") or status in ("draft", "pending_approval"):
            raise err("Only locked agreement or report versions can be revised.")
        for k in ("approval", "snapshot", "decision_name", "decided_at", "feedback", "document_hash"):
            d.pop(k, None)
        d["revision"] = to_int(d.get("revision") or 1) + 1
        d["previous_revision_id"] = r["id"]
        try:
            out = store.insert({"type": r["type"], "title": r["title"], "client_id": r["client_id"],
                                "project_id": r["project_id"], "status": "draft", "visible": 0, "data": d,
                                "unique_key": "revision:" + str(r["id"])})
        except Exception:
            raise err("A revision already exists, or could not be created. Open the latest draft.", 409)
        store.update(r["id"], r["version"], {"status": "superseded" if r["status"] in ("sent", "changes_requested", "internal_approved") else r["status"]})
        store.audit("workflow.revision_created", out["id"], {"previous_id": r["id"]})
        return out
    if action == "submit":
        if r["type"] == "task" and d.get("delivery") and (not d["delivery"].get("released_at") or not delivery.production_done(r) or d["delivery"].get("blocker")):
            raise err("Complete production steps and resolve blockers before review.")
        if r["type"] == "report" and d.get("period_start") and d.get("period_end"):
            d["snapshot"] = api_core.snapshot(r["client_id"], r["project_id"], d["period_start"], d["period_end"])
        if not can_write:
            raise denied()
        valid = (["in_progress", "internal_review", "changes_requested"] if r["type"] == "task"
                 else ["draft", "changes_requested", "paused"] if r["type"] == "project" else ["draft", "changes_requested"])
        if status not in valid or a.get("status") == "pending":
            raise err("This item is not ready to submit.")
        if r["type"] == "agreement":
            if not d.get("body") or re.search(r"\{\{.*?\}\}", d["body"], re.S):
                raise err("Complete the agreement wording and replace all template variables before submission.")
            if d.get("document_hash"):
                raise err("Create a revision for client-requested changes.")
        if r["type"] == "project":
            validate_scope(r)
        if r["type"] == "report" and (not d.get("period_start") or not d.get("period_end")):
            raise err("Set the reporting period first.")
        f = flows()
        steps = copy.deepcopy((f.get("modules") or {}).get(r["type"]) or [])
        if not steps:
            raise err("Configure named approvers for this module in Settings → Approval flows first.")
        for step in steps:
            if not eligible(step["user_id"]):
                raise err("An approver no longer has agency access. Update the flow first.")
            step["name"] = security.get_user(step["user_id"])["name"]
            step["decision"] = "pending"
        a = {"status": "pending", "flow_version": f["version"], "submitted_by": me, "submitted_at": iso_now(),
             "cursor": 0, "steps": steps, "content_hash": content_hash(r, d)}
        status = "internal_review" if r["type"] == "task" else "pending_approval"
        visible = 0
    elif action in ("approve", "changes"):
        cursor = to_int(a.get("cursor"))
        steps = a.get("steps") or []
        step = steps[cursor] if cursor < len(steps) else None
        if a.get("status") != "pending" or not step or to_int(step.get("user_id")) != me:
            raise denied()
        if action == "changes" and not note:
            raise err("Explain the changes needed.")
        steps[cursor]["decision"] = "approved" if action == "approve" else "changes_requested"
        steps[cursor]["at"] = iso_now()
        steps[cursor]["note"] = note
        if action == "changes":
            a["status"] = "changes_requested"
            status = "changes_requested"
        elif cursor + 1 < len(steps):
            a["cursor"] = cursor + 1
        else:
            a["status"] = "approved"
            a["approved_at"] = iso_now()
            status = "internal_approved"
    elif action == "withdraw":
        if not policy.manager() and to_int(a.get("submitted_by")) != me:
            raise denied()
        if a.get("status") != "pending" or not note:
            raise err("Withdrawal needs a pending submission and a reason.")
        a["status"] = "withdrawn"
        a["note"] = note
        status = "changes_requested" if r["type"] == "task" else "draft"
        visible = 0
    elif action == "reopen":
        if not can_write or status != "internal_approved" or not note:
            raise err("An approved internal version needs a reason to reopen.")
        a["status"] = "withdrawn"
        a["note"] = note
        status = "changes_requested" if r["type"] == "task" else "draft"
        visible = 0
    elif action in ("share", "activate", "publish"):
        if not can_write or (not policy.manager() and not can("onespace_finance")):
            raise denied()
        if status != "internal_approved" or a.get("status") != "approved":
            raise err("Complete every internal approval first.")
        if r["type"] == "project" and action == "activate":
            validate_scope(r)
            status = "active"
            d["scope_reapproval_required"] = False
        elif r["type"] == "report" and action == "publish":
            status = "published"
            visible = 1
            d["snapshot"] = d.get("snapshot") or api_core.snapshot(r["client_id"], r["project_id"], d.get("period_start"), d.get("period_end"))
        elif r["type"] in ("agreement", "task") and action == "share":
            if not r["client_id"]:
                raise err("Link a client with a registered portal account to share online. Vendor / other-party "
                          "documents can be printed for external review.")
            c = store.get(r["client_id"])
            if not c["data"].get("portal_enabled"):
                raise err("Activate this client’s portal before sharing.")
            sections = c["data"].get("portal_sections") or ["agreement", "task", "report"]
            if r["type"] not in sections:
                raise err("Enable this module in the client’s portal visibility settings first.")
            status = "sent" if r["type"] == "agreement" else "client_review"
            visible = 1
            if r["type"] == "agreement":
                d["document_hash"] = content_hash(r, d)
        else:
            raise err("This action does not match the module.")
    else:
        raise err("Unknown workflow action.")
    d["approval"] = a
    out = store.update(r["id"], r["version"], {"status": status, "visible": visible, "data": d})
    store.audit("workflow." + action, r["id"], {"type": r["type"], "from": r["status"], "to": status, "note": note, "approval": a})
    automation.emit("status.changed", out)
    if out["type"] == "task":
        out = delivery.sync_review(out)
    return policy.public_record(out)
