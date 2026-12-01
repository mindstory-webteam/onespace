"""Who may read, write and see which fields (Onespace_Policy)."""
from . import delivery, security, store, workflow
from .security import can, current_user, uid

CLIENT_FIELDS = {
    "client": ["company", "contact", "email"],
    "project": ["kind", "scope", "start_date", "end_date", "fee_minor", "currency", "monthly_deliverables"],
    "task": ["channel", "deliverable", "description", "asset_url", "feedback", "decision_name", "decided_at",
             "work_kind", "service_month"],
    "campaign": ["platform", "objective", "budget_minor", "spend_minor", "leads", "conversions", "revenue_minor",
                 "impressions", "clicks", "period_start", "period_end"],
    "agreement": ["body", "fee_minor", "currency", "scope", "revision", "decision_name", "decided_at",
                  "document_hash", "feedback", "monthly_deliverables", "party_name", "party_address", "party_email",
                  "party_type", "previous_revision_id"],
    "report": ["period_start", "period_end", "summary", "next_steps", "snapshot", "kind"],
}
PRIVATE_FIELDS = ["fee_minor", "cost_minor", "internal_notes", "email", "phone", "amount_minor", "invoice_status",
                  "invoice_reference", "billing_note", "portal_enabled", "portal_sections", "agreement_first", "tax_id"]


def client() -> bool:
    u = current_user()
    return bool(u) and "onespace_client" in u["roles"]


def client_id() -> int:
    u = current_user()
    return int(u["client_id"]) if u else 0


def portal_active() -> bool:
    u = current_user()
    c = store.get(client_id())
    return bool(c) and c["status"] == "active" and bool(c["data"].get("portal_enabled")) and bool(u) \
        and (u["email"] or "").lower() == (u["verified_email"] or "")


def portal_sections() -> list:
    if not portal_active():
        return []
    c = store.get(client_id())
    d = c["data"]
    if d.get("agreement_first"):
        accepted = any(a["client_id"] == c["id"] and a["status"] == "accepted" for a in store.records("agreement"))
        if not accepted:
            accepted = any(p["client_id"] == c["id"] and p["status"] == "active"
                           and (p["data"].get("approval") or {}).get("status") == "approved"
                           and p["data"].get("agreement_policy") in ("existing_signed", "legacy_exception")
                           for p in store.records("project"))
        if not accepted:
            return ["agreement"]
    return d.get("portal_sections") or ["agreement", "task", "report"]


def admin() -> bool:
    return not client() and can("onespace_settings")


def manager() -> bool:
    return not client() and can("onespace_manage")


def member_of(r: dict) -> bool:
    if delivery.assigned(r) or r["assigned_to"] == uid():
        return True
    p = r if r["type"] == "project" else (store.get(r["project_id"]) if r["project_id"] else None)
    return bool(p) and uid() in [int(x) for x in (p["data"].get("members") or [])]


def read(r: dict | None) -> bool:
    if not r or not can("onespace_access"):
        return False
    if client():
        cid = client_id()
        return portal_active() and cid > 0 and (r["client_id"] == cid or (r["type"] == "client" and r["id"] == cid)) \
            and (r["type"] == "client" or (bool(r["visible"]) and r["type"] in portal_sections()))
    if r["type"] in ("automation", "connection"):
        return admin()
    if manager() or workflow.assigned(r):
        return True
    if can("onespace_finance"):
        return r["type"] in ("client", "project", "agreement", "report", "campaign")
    if r["type"] == "client":
        if any(x["client_id"] == r["id"] and workflow.assigned(x) for x in store.records()):
            return True
        if any(p["client_id"] == r["id"] and member_of(p) for p in store.records("project")):
            return True
        return any(t["client_id"] == r["id"] and (t["assigned_to"] == uid() or delivery.assigned(t))
                   for t in store.records("task"))
    return r["type"] in ("project", "task", "campaign") and member_of(r)


def write(rtype: str, r: dict | None = None) -> bool:
    if client():
        return False
    if rtype in ("automation", "connection"):
        return admin()
    if manager():
        return True
    if can("onespace_finance") and rtype in ("client", "agreement", "report"):
        return True
    return rtype == "task" and bool(r) and r["assigned_to"] == uid()


def public_record(r: dict) -> dict:
    r = dict(r)
    r["data"] = dict(r["data"])
    r.pop("unique_key", None)
    if r["type"] == "connection":
        r["data"]["has_secret"] = bool(r["data"].get("secret"))
        r["data"].pop("secret", None)
    if client():
        allowed = CLIENT_FIELDS.get(r["type"], [])
        r["data"] = {k: v for k, v in r["data"].items() if k in allowed}
        r.pop("created_by", None)
        r.pop("assigned_to", None)
    elif not manager() and not can("onespace_finance") and not workflow.assigned(r):
        for k in PRIVATE_FIELDS:
            r["data"].pop(k, None)
    return r


def route_allowed() -> bool:
    """permission_callback used by the plugin's REST routes."""
    return can("onespace_access") and (not client() or portal_active())


def agency_route_allowed() -> bool:
    """permission_callback for agency-only routes (workflow, templates, flows)."""
    return can("onespace_access") and not client()


def eligible(user_id) -> bool:
    u = security.get_user(user_id)
    return bool(u) and security.user_can(u, "onespace_access") and "onespace_client" not in u["roles"]
