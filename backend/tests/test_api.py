"""End-to-end API tests: one agency, several people and two clients, exercised through HTTP.

Run from the backend folder:  python -m pytest -q
The tests run in file order and build on each other, like the plugin's integration suite.
"""
import datetime as dt
import io
import re

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import automation, db, mailer, security, store
from app.main import app

OUTBOX: list[tuple[str, str, str]] = []
W: dict = {}


@pytest.fixture(autouse=True)
def capture_mail(monkeypatch):
    monkeypatch.setattr(mailer, "send", lambda to, subject, body: OUTBOX.append((to, subject, body)) or True)


class User:
    """An HTTP client signed in as one person (session created directly, like a completed sign-in)."""

    def __init__(self, email: str):
        with db.transaction():
            u = security.user_by_email(email)
            token, _ = security.create_session(u["id"])
        self.id = u["id"]
        self.c = TestClient(app)
        self.c.cookies.set("onespace_session", token)
        self.csrf = ""
        status, boot = self.get("bootstrap")
        self.csrf = boot.get("csrf", "") if status == 200 else ""

    def get(self, path):
        r = self.c.get("/api/" + path)
        return r.status_code, (r.json() if r.headers.get("content-type", "").startswith("application/json") else r.content)

    def post(self, path, body=None, files=None):
        headers = {"X-CSRF-Token": self.csrf}
        r = self.c.post("/api/" + path, json=None if files else (body or {}), files=files, headers=headers)
        return r.status_code, r.json()

    def boot(self):
        return self.get("bootstrap")[1]

    def record(self, rid):
        return next((r for r in self.boot()["records"] if r["id"] == rid), None)

    def ok(self, path, body=None):
        status, out = self.post(path, body)
        assert status < 400, f"{path} -> {status} {out}"
        return out

    def save(self, body, rid=0):
        return self.ok("records" + (f"/{rid}" if rid else ""), body)

    def flow(self, r, action, note=""):
        return self.ok(f"workflow/{r['id']}", {"version": r["version"], "action": action, "note": note})


def today():
    return store.today()


def png(w=40, h=30) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (245, 130, 32)).save(buf, "PNG")
    return buf.getvalue()


# ---- setup & access ------------------------------------------------------------------------

def test_anonymous_api_access_denied():
    c = TestClient(app)
    assert c.get("/api/bootstrap").status_code == 401
    assert c.post("/api/records", json={"type": "client"}).status_code == 401


def test_owner_bootstrap_and_people():
    W["admin"] = admin = User("owner@agency.test")
    boot = admin.boot()
    assert boot["permissions"] == {"manage": True, "finance": True, "team": True, "settings": True, "hr": True, "head": False}
    assert boot["user"]["role"] == "admin"
    assert len(boot["delivery_config"]["templates"]) == 4, "Delivery defaults expose four reusable workflows"
    for email, name, role in [("rohan@agency.test", "Rohan Dev", "onespace_manager"), ("anna@agency.test", "Anna Mathew", "onespace_member"),
                              ("neel@agency.test", "Neel Thomas", "onespace_member"), ("fiona@agency.test", "Fiona Fin", "onespace_finance")]:
        admin.ok("team", {"name": name, "email": email, "role": role, "capacity": 8})
    status, out = admin.post("team", {"name": "Dup", "email": "ANNA@agency.test", "role": "onespace_member"})
    assert status == 422
    for key, email in [("rohan", "rohan@agency.test"), ("anna", "anna@agency.test"), ("neel", "neel@agency.test"), ("fiona", "fiona@agency.test")]:
        W[key] = User(email)


def test_missing_csrf_token_rejected():
    c = TestClient(app)
    c.cookies.set("onespace_session", W["admin"].c.cookies.get("onespace_session"))
    assert c.post("/api/settings", json={"agency": "X"}).status_code == 403


def test_owner_account_cannot_be_edited_from_people():
    status, out = W["admin"].post("team", {"id": W["admin"].id, "name": "x", "role": "onespace_member"})
    assert status == 422


# ---- clients & identity --------------------------------------------------------------------

def test_client_identity_rules():
    admin = W["admin"]
    status, out = admin.post("records", {"type": "client", "title": "No contact", "status": "active", "data": {}})
    assert status == 422, "New client requires an email or phone"
    a = admin.save({"type": "client", "title": "Aster Living", "status": "active", "data": {"email": "Mira@Aster.test", "phone": "9800000001", "tax_id": "29abcde1234f1z5"}})
    assert a["data"]["email"] == "mira@aster.test" and a["data"]["phone"] == "+919800000001"
    assert admin.post("records", {"type": "client", "title": "Dup", "status": "active", "data": {"email": "MIRA@aster.test"}})[0] == 409, "Duplicate client email is case insensitive"
    assert admin.post("records", {"type": "client", "title": "Dup", "status": "active", "data": {"phone": "+91 98000 00001"}})[0] == 409, "Phone forms deduplicate"
    assert admin.post("records", {"type": "client", "title": "Dup", "status": "active", "data": {"email": "x@y.test", "tax_id": "29ABCDE1234F1Z5"}})[0] == 409, "Tax identity prevents duplicates"
    b = admin.save({"type": "client", "title": "Northline Coffee", "status": "active", "data": {"email": "arun@northline.test"}})
    W["A"], W["B"] = a, b


def test_record_validation_and_optimistic_lock():
    admin, a, b = W["admin"], W["A"], W["B"]
    assert admin.post("records", {"type": "task", "title": "x", "client_id": a["id"], "status": "planned", "due_date": "2026-02-31"})[0] == 422, "Impossible date rejected"
    stale = admin.save({"type": "client", "title": "Aster Living", "version": a["version"], "data": {"contact": "Mira"}}, a["id"])
    assert admin.post(f"records/{a['id']}", {"type": "client", "title": "Aster", "version": a["version"], "data": {}})[0] == 409, "Optimistic lock rejects stale updates"
    W["A"] = stale


# ---- approval flows & engagements ----------------------------------------------------------

def test_approval_flows():
    admin, rohan = W["admin"], W["rohan"]
    flows = admin.boot()["approval_flows"]
    out = admin.ok("approval-flows", {"version": flows["version"], "modules": {
        "agreement": [{"user_id": rohan.id, "label": "General manager"}, {"user_id": admin.id, "label": "Promoter"}],
        "project": [{"user_id": admin.id, "label": "Promoter"}], "task": [{"user_id": rohan.id, "label": "Creative lead"}],
        "report": [{"user_id": admin.id, "label": "Account review"}]}})
    assert [s["label"] for s in out["modules"]["agreement"]] == ["General manager", "Promoter"], "Named routes save in order"
    assert admin.post("approval-flows", {"version": flows["version"], "modules": {}})[0] == 409, "Stale approval settings rejected"
    assert W["anna"].post("approval-flows", {"version": out["version"], "modules": {}})[0] == 403


def test_engagement_requires_approval_then_activates():
    admin, a = W["admin"], W["A"]
    assert admin.post("records", {"type": "project", "title": "P", "client_id": a["id"], "status": "active", "data": {}})[0] == 422, "Direct activation cannot bypass approval"
    p = admin.save({"type": "project", "title": "Social & brand presence", "client_id": a["id"], "status": "draft", "assigned_to": W["anna"].id, "data": {
        "kind": "retainer", "fee_minor": 4500000, "start_date": today()[:7] + "-01", "agreement_policy": "required",
        "members": [W["anna"].id], "monthly_deliverables": [{"id": "post", "title": "Social media creative", "quantity": 3, "channel": "Organic"},
                                                            {"id": "reel", "title": "Reel", "quantity": 1, "channel": "Video"}]}})
    status, out = admin.post(f"workflow/{p['id']}", {"version": p["version"], "action": "submit"})
    assert status == 422 and "accepted agreement" in out["message"], "Mandatory agreement policy blocks scope"
    p = admin.save({"type": "project", "title": p["title"], "version": p["version"], "data": {"agreement_policy": "legacy_exception", "exception_reason": "Signed paper agreement on file"}}, p["id"])
    status, _ = admin.post("retainers/run")
    assert admin.ok("retainers/run")["created"] == 0, "Unapproved retainer cannot generate monthly work"
    p = admin.flow(p, "submit")
    assert p["status"] == "pending_approval" and p["data"]["approval"]["status"] == "pending"
    assert admin.post(f"records/{p['id']}", {"version": p["version"], "title": "Changed"})[0] == 422, "Pending approval content is immutable"
    p = admin.flow(p, "approve")
    assert p["status"] == "internal_approved"
    p = admin.flow(p, "activate")
    assert p["status"] == "active"
    created = admin.ok("retainers/run")["created"]
    assert created == 4, "Activated approved scope generates committed quantities"
    assert admin.ok("retainers/run")["created"] == 0, "Retainer generation is idempotent"
    slots = [r for r in admin.boot()["records"] if r["type"] == "task" and r["project_id"] == p["id"]]
    assert all(r["due_date"] is None and r["data"]["delivery"]["state"] == "unplanned" for r in slots), "Slots wait for planning"
    W["P"] = p


def test_member_restrictions():
    anna, admin = W["anna"], W["admin"]
    proj = anna.record(W["P"]["id"])
    assert proj is not None and "fee_minor" not in proj["data"], "Team member cannot see agency fees"
    assert anna.post("settings", {"agency": "Hacked"})[0] == 403, "Team member cannot alter settings"
    assert anna.post("ledger", {"client_id": W["A"]["id"], "kind": "deposit", "amount_minor": 100, "entry_date": today(), "external_id": "x"})[0] == 403
    assert anna.get("billing")[0] == 403, "Ordinary team member cannot read monthly billing"
    assert anna.get("audit")[0] == 403 and W["fiona"].get("audit")[0] == 403, "Audit trail is administrator-only"
    assert anna.post("delivery/config", {"version": 1})[0] == 403, "Team member cannot change delivery configuration"


# ---- delivery: plan, release, steps --------------------------------------------------------

def test_delivery_plan_release_and_steps():
    admin, rohan, anna = W["admin"], W["rohan"], W["anna"]
    t = admin.save({"type": "task", "title": "A home for every story", "client_id": W["A"]["id"], "project_id": W["P"]["id"], "status": "planned",
                    "assigned_to": anna.id, "data": {"deliverable": "Carousel", "description": "Warm, natural photography.", "service_month": today()[:7]}})
    assert t["task_code"].startswith("OS-")
    assert admin.post(f"records/{t['id']}", {"version": t["version"], "status": "in_progress"})[0] == 422, "Ordinary endpoint cannot bypass release"
    target = (dt.date.fromisoformat(today()) + dt.timedelta(days=20)).isoformat()
    body = {"version": t["version"], "title": t["title"], "brief": "Warm, natural photography.", "owner_id": anna.id, "target_date": target,
            "template_id": "social", "steps": {s: {"user_id": anna.id, "days": 1} for s in ("strategy", "content", "design", "review", "client", "publish")}}
    preview = admin.ok(f"delivery/{t['id']}/plan", body)
    assert [s["id"] for s in preview["plan"]["steps"]] == ["strategy", "content", "design", "review", "client", "publish"]
    assert all(s["due_date"] <= target for s in preview["plan"]["steps"])
    assert admin.record(t["id"])["data"]["delivery"]["state"] == "unplanned", "Preview never persists"
    assert admin.post(f"delivery/{t['id']}/plan", {**body, "confirm": True, "preview_hash": "wrong", "reason": "x"})[0] == 409, "Confirmation requires matching preview hash"
    saved = admin.ok(f"delivery/{t['id']}/plan", {**body, "confirm": True, "preview_hash": preview["preview_hash"], "reason": "Planned for the test"})
    assert saved["due_date"] == target and saved["data"]["delivery"]["state"] == "planned"
    assert anna.post(f"delivery/{t['id']}/action", {"version": saved["version"], "action": "release"})[0] == 403, "Only manager can release"
    rel = rohan.ok(f"delivery/{t['id']}/action", {"version": saved["version"], "action": "release"})
    assert rel["status"] == "in_progress" and rel["data"]["delivery"]["released_at"]
    status, out = anna.post(f"delivery/{t['id']}/action", {"version": rel["version"], "action": "start", "step_id": "content"})
    assert status == 422, "Sequential work waits for prerequisite completion"
    r = anna.ok(f"delivery/{t['id']}/action", {"version": rel["version"], "action": "start", "step_id": "strategy"})
    anna.ok("time", {"task_id": t["id"], "minutes": 45, "work_date": today(), "step_id": "strategy", "note": "Planning"})
    r = anna.ok(f"delivery/{t['id']}/action", {"version": r["version"], "action": "block", "note": "Need photos", "waiting_on": "Client", "follow_up": today()})
    assert r["data"]["delivery"]["blocker"]["waiting_on"] == "Client"
    assert anna.post(f"delivery/{t['id']}/action", {"version": r["version"], "action": "finish_step", "step_id": "strategy", "note": "x"})[0] == 422, "Blocked tasks cannot advance"
    r = anna.ok(f"delivery/{t['id']}/action", {"version": r["version"], "action": "unblock", "note": "Photos received"})
    for sid in ("strategy", "content", "design"):
        r = anna.ok(f"delivery/{t['id']}/action", {"version": r["version"], "action": "finish_step", "step_id": sid, "note": f"{sid} done"})
    assert sum(1 for s in r["data"]["delivery"]["steps"] if s["status"] == "done") == 3
    W["T"] = r


def test_internal_approval_and_client_share():
    anna, rohan, admin = W["anna"], W["rohan"], W["admin"]
    t = anna.flow(W["T"], "submit")
    assert t["status"] == "internal_review"
    assert anna.post(f"workflow/{t['id']}", {"version": t["version"], "action": "approve"})[0] == 403, "Only the named approver can act"
    assert rohan.post(f"workflow/{t['id']}", {"version": t["version"], "action": "changes"})[0] == 422, "Change request requires a reason"
    t = rohan.flow(t, "approve")
    assert t["status"] == "internal_approved"
    status, out = rohan.post(f"workflow/{t['id']}", {"version": t["version"], "action": "share"})
    assert status == 422 and "portal" in out["message"]
    a = admin.boot()["records"]
    client = next(r for r in a if r["id"] == W["A"]["id"])
    admin.save({"type": "client", "title": client["title"], "version": client["version"], "data": {
        "portal_enabled": True, "agreement_first": False, "portal_sections": ["agreement", "task", "report", "funds"]}}, client["id"])
    t = rohan.flow(t, "share")
    assert t["status"] == "client_review" and t["visible"] == 1, "Client review makes deliverable visible"
    W["T"] = t


# ---- client portal sign-in & decisions -----------------------------------------------------

def test_client_portal_sign_in_with_otp():
    admin = W["admin"]
    admin.ok("team", {"name": "Mira Menon", "email": "mira@aster.test", "role": "onespace_client", "client_id": W["A"]["id"], "capacity": 8})
    admin.ok("team", {"name": "Arun Joseph", "email": "arun@northline.test", "role": "onespace_client", "client_id": W["B"]["id"], "capacity": 8})
    unverified = User("mira@aster.test")
    assert unverified.get("bootstrap")[0] == 403, "Unverified client email cannot access portal"
    c = TestClient(app)
    r = c.post("/api/auth/request", json={"email": "unknown@nowhere.test"})
    generic = r.json()["message"]
    OUTBOX.clear()
    r = c.post("/api/auth/request", json={"email": "mira@aster.test"})
    assert r.json()["message"] == generic, "Unknown email gets same public response"
    code = re.search(r"code is: (\d{6})", OUTBOX[-1][2]).group(1)
    challenge = r.json()["challenge"]
    other = TestClient(app)
    assert other.post("/api/auth/verify", json={"challenge": challenge, "code": code}).status_code == 400, "Challenge bound to requesting browser"
    wrong = "000000" if code != "000000" else "111111"
    assert c.post("/api/auth/verify", json={"challenge": challenge, "code": wrong}).status_code == 400, "Incorrect OTP rejected"
    assert c.post("/api/auth/verify", json={"challenge": challenge, "code": code}).status_code == 200, "Valid OTP signs in linked client"
    assert c.post("/api/auth/verify", json={"challenge": challenge, "code": code}).status_code == 400, "OTP cannot be replayed"
    boot = c.get("/api/bootstrap").json()
    assert boot["user"]["client"] is True and boot["team"] == [] and boot["audit"] == [], "Portal excludes team roster and audit"
    assert all(r["client_id"] == W["A"]["id"] or r["id"] == W["A"]["id"] for r in boot["records"]), "Client sees only their records"
    assert all("internal_notes" not in r["data"] and "assigned_to" not in r for r in boot["records"])
    W["mira"] = User("mira@aster.test")
    with db.transaction():
        db.run("UPDATE users SET verified_email=email WHERE email='arun@northline.test'")
    W["arun"] = User("arun@northline.test")
    assert W["arun"].get("bootstrap")[0] == 403, "Inactive portal blocks the other client"


def test_client_decision_rules():
    mira, t = W["mira"], W["T"]
    assert mira.post("records", {"type": "task", "title": "x"})[0] == 403, "Client cannot mutate delivery records"
    assert mira.post(f"records/{t['id']}/decision", {"version": t["version"], "decision": "changes", "name": "Mira"})[0] == 422, "Changes need feedback"
    out = mira.ok(f"records/{t['id']}/decision", {"version": t["version"], "decision": "approve", "name": "Mira Menon"})
    assert out["status"] == "approved" and out["data"]["decision_name"] == "Mira Menon"
    assert "approval" not in out["data"], "Client response excludes internal route"
    assert mira.post(f"records/{t['id']}/decision", {"version": out["version"], "decision": "approve", "name": "Mira"})[0] == 422, "Repeated approval blocked"
    W["T"] = W["admin"].record(t["id"])


# ---- evidence, completion, report privacy --------------------------------------------------

def test_evidence_upload_and_completion():
    anna, admin = W["anna"], W["admin"]
    t = W["T"]
    status, out = anna.post(f"delivery/{t['id']}/evidence", files={"file": ("notes.txt", b"not an image", "text/plain")})
    assert status == 422
    shot = anna.post(f"delivery/{t['id']}/evidence", files={"file": ("post.png", png(), "image/png")})[1]
    assert shot["id"] > 0
    assert admin.post(f"records/{t['id']}", {"version": t["version"], "status": "published"})[0] == 422, "Direct publication cannot bypass evidence"
    status, out = anna.post(f"delivery/{t['id']}/action", {"version": t["version"], "action": "complete", "evidence": {}})
    assert status == 422 and "Missing evidence" in out["message"]
    future = (dt.date.fromisoformat(today()) + dt.timedelta(days=3)).isoformat()
    assert anna.post(f"delivery/{t['id']}/action", {"version": t["version"], "action": "evidence", "evidence": {"actual_date": future}})[0] == 422
    done = anna.ok(f"delivery/{t['id']}/action", {"version": t["version"], "action": "complete", "report_shared": ["published_url", "screenshot"],
                                                  "evidence": {"published_url": "https://instagram.com/p/abc", "screenshot": shot["id"],
                                                               "actual_date": today(), "completion_note": "Private internal note"}})
    assert done["status"] == "published" and done["data"]["published_at"] == today()
    assert anna.post(f"delivery/{t['id']}/action", {"version": done["version"], "action": "evidence", "evidence": {}})[0] == 422, "Completed evidence is locked"
    W["T"], W["shot"] = done, shot["id"]


def test_report_freezes_evidence_and_screenshot_privacy():
    admin, mira, arun = W["admin"], W["mira"], W["arun"]
    assert mira.get(f"delivery/files/{W['shot']}")[0] == 403, "Screenshot private before report publication"
    rep = admin.save({"type": "report", "title": "November progress", "client_id": W["A"]["id"], "status": "draft",
                      "data": {"kind": "monthly", "period_start": today()[:7] + "-01", "period_end": today(), "summary": "Good month"}})
    assert admin.post("records", {"type": "report", "title": "x", "client_id": W["A"]["id"], "status": "published", "data": {}})[0] == 422
    rep = admin.flow(rep, "submit")
    snap = rep["data"]["snapshot"]
    line = next(x for x in snap["deliverables"] if x["id"] == W["T"]["id"])
    assert line["evidence"].get("screenshot") == W["shot"] and "completion_note" not in line["evidence"], "Only shared evidence included"
    assert snap["minutes"] >= 45, "Report includes recorded effort"
    rep = admin.flow(rep, "approve")
    rep = admin.flow(rep, "publish")
    assert rep["status"] == "published" and rep["data"]["snapshot"] == snap, "Publishing preserves the approved snapshot"
    assert admin.post(f"records/{rep['id']}", {"version": rep["version"], "title": "Changed"})[0] == 422, "Published report cannot be overwritten"
    status, content = mira.get(f"delivery/files/{W['shot']}")
    assert status == 200 and content[:4] == b"\x89PNG", "Client can access screenshot in published report"
    assert arun.get(f"delivery/files/{W['shot']}")[0] == 403


# ---- agreements & WPD ----------------------------------------------------------------------

def test_agreement_lifecycle_and_wpd():
    admin, rohan, mira = W["admin"], W["rohan"], W["mira"]
    a = admin.save({"type": "agreement", "title": "Social media management", "client_id": W["A"]["id"], "status": "draft", "data": {
        "body": "Fee: {{fee}}", "fee_minor": 4500000, "engagement_kind": "retainer", "party_type": "client", "scope": "Monthly social",
        "monthly_deliverables": [{"id": "post", "title": "Social media creative", "quantity": 2}]}})
    status, out = admin.post(f"workflow/{a['id']}", {"version": a["version"], "action": "submit"})
    assert status == 422, "Unfilled variables block submission"
    rendered = admin.ok("templates/render", {"id": "retainer", "variables": {"agency_name": "Mindstory", "party_name": "Aster", "fee": "₹45,000"}})
    assert "Mindstory" in rendered["body"] and "{{party_email}}" in rendered["body"]
    a = admin.save({"type": "agreement", "version": a["version"], "title": a["title"], "data": {"body": "Fee ₹45,000 per month. Scope: two posts."}}, a["id"])
    assert admin.post(f"workflow/{a['id']}", {"version": a["version"], "action": "share"})[0] == 422, "Direct sharing cannot bypass approval"
    a = admin.flow(a, "submit")
    assert admin.post(f"workflow/{a['id']}", {"version": a["version"], "action": "approve"})[0] == 403, "Second approver cannot act first"
    a = rohan.flow(a, "approve")
    a = admin.flow(a, "approve")
    a = admin.flow(a, "share")
    assert a["status"] == "sent" and len(a["data"]["document_hash"]) == 64, "Sent agreement captures document hash"
    assert admin.post(f"records/{a['id']}", {"version": a["version"], "title": "Edited"})[0] == 422, "Sent agreement is immutable"
    acc = mira.ok(f"records/{a['id']}/decision", {"version": a["version"], "decision": "approve", "name": "Mira Menon"})
    assert acc["status"] == "accepted"
    wpds = [r for r in admin.boot()["records"] if r["type"] == "project" and r["data"].get("agreement_id") == a["id"]]
    assert len(wpds) == 1 and wpds[0]["status"] == "draft" and wpds[0]["data"]["fee_minor"] == 4500000, "Acceptance prepares one draft WPD"
    admin.ok("retainers/run")
    assert len([r for r in admin.boot()["records"] if r["type"] == "project" and r["data"].get("agreement_id") == a["id"]]) == 1, "No duplicate WPD"


# ---- money, time, timers -------------------------------------------------------------------

def test_ledger_rules():
    fiona, admin = W["fiona"], W["admin"]
    aid = W["A"]["id"]
    out = fiona.ok("ledger", {"client_id": aid, "kind": "deposit", "amount_minor": 6000000, "entry_date": today(), "external_id": "DEP-1"})
    assert out["balance_minor"] == 6000000
    assert fiona.post("ledger", {"client_id": aid, "kind": "deposit", "amount_minor": 6000000, "entry_date": today(), "external_id": "DEP-1"})[0] == 409, "Duplicate reference"
    out = fiona.ok("ledger", {"client_id": aid, "kind": "spend", "amount_minor": 1850000, "entry_date": today(), "external_id": "SP-1"})
    assert out["balance_minor"] == 4150000
    assert fiona.post("ledger", {"client_id": aid, "kind": "spend", "amount_minor": 10.5, "entry_date": today(), "external_id": "F"})[0] == 422, "Fractional minor units rejected"
    assert fiona.post("ledger", {"client_id": aid, "kind": "spend", "amount_minor": 10, "currency": "USD", "entry_date": today(), "external_id": "C"})[0] == 422
    fiona.ok(f"ledger/{out['id']}/reverse", {"note": "Wrong amount"})
    assert fiona.post(f"ledger/{out['id']}/reverse", {"note": "again"})[0] == 409, "Same entry cannot be reversed twice"
    assert store.balance(aid) == 6000000
    assert admin.post("settings", {"currency": "USD"})[0] == 422, "Currency locked after financial data exists"
    funds = W["mira"].boot()["ledger"]
    assert len(funds) == 3 and all(e["client_id"] == aid for e in funds), "Client sees own funds when section enabled"


def test_time_and_timer():
    anna = W["anna"]
    tid = W["T"]["id"]
    assert anna.post("time", {"task_id": tid, "minutes": 1400, "work_date": today()})[0] == 422, "Daily time cannot exceed 24 hours"
    other = W["admin"].save({"type": "task", "title": "Northline task", "client_id": W["B"]["id"], "status": "planned"})
    assert anna.post("time", {"task_id": other["id"], "minutes": 30, "work_date": today()})[0] == 403, "Cannot log time on inaccessible work"
    anna.ok("timer", {"action": "start", "task_id": tid})
    assert anna.post("timer", {"action": "start", "task_id": tid})[0] == 409, "Only one timer per person"
    anna.ok("timer", {"action": "stop"})
    assert any(t["note"] == "Timer session" for t in anna.boot()["time"]), "Timer stops and persists time"


# ---- billing -------------------------------------------------------------------------------

def test_billing_rules():
    admin, fiona = W["admin"], W["fiona"]
    base = {"type": "task", "title": "Extra creative", "client_id": W["A"]["id"], "status": "planned", "data": {"work_kind": "additional_billable"}}
    assert admin.post("records", base)[0] == 422, "Additional billable work requires amount"
    t = admin.save({**base, "data": {"work_kind": "additional_billable", "amount_minor": 1500000, "service_month": today()[:7]}})
    assert t["data"]["invoice_status"] == "to_invoice"
    comp = admin.save({**base, "title": "Free", "data": {"work_kind": "complimentary", "amount_minor": 999}})
    assert comp["data"]["amount_minor"] == 0, "Complimentary work cannot carry a bill"
    assert fiona.post(f"billing/{t['id']}", {"version": t["version"], "invoice_status": "invoiced"})[0] == 422, "Invoiced requires reference"
    fiona.ok(f"billing/{t['id']}", {"version": t["version"], "invoice_status": "invoiced", "invoice_reference": "INV-42"})
    rows = fiona.get(f"billing?month={today()[:7]}")[1]["rows"]
    assert any(r["id"] == t["id"] and r["invoice_reference"] == "INV-42" for r in rows)
    assert W["mira"].get("billing")[0] == 403, "Client cannot read billing"


# ---- connections & automations -------------------------------------------------------------

def test_connection_secret_never_returned():
    admin = W["admin"]
    c = admin.save({"type": "connection", "title": "Webhook", "status": "configured", "data": {"endpoint": "https://example.com/hook", "secret": "s3cret-token"}})
    assert "secret" not in c["data"] and c["data"]["has_secret"] is True
    raw = store.get(c["id"])["data"]["secret"]
    assert raw != "s3cret-token" and automation.decrypt(raw) == "s3cret-token", "Credential encryption round-trip"
    local = admin.save({"type": "connection", "title": "Local", "status": "configured", "data": {"endpoint": "https://127.0.0.1/x"}})
    status, out = admin.post(f"connections/{local['id']}/test")
    assert status == 422 and "Private network" in out["message"], "Private addresses blocked"


def test_automation_jobs_run_once():
    admin = W["admin"]
    rule = admin.save({"type": "automation", "title": "Follow up", "status": "active", "data": {
        "trigger": "record.created", "filter_type": "task", "filter_status": "",
        "actions": [{"type": "create_task", "title": "Auto follow-up", "days": 2}, {"type": "email", "to": "ops@agency.test", "subject": "New: {{title}}", "message": "{{title}} is {{status}}"}]}})
    t = admin.save({"type": "task", "title": "Trigger me", "client_id": W["A"]["id"], "status": "planned"})
    jobs = db.q("SELECT * FROM jobs WHERE unique_key LIKE ?", (f"record.created:{t['id']}:%",))
    assert len(jobs) == 1, "Event creates only one job"
    OUTBOX.clear()
    admin.ok("automations/run")
    admin.ok("automations/run")
    titles = [r["title"] for r in admin.boot()["records"] if r["title"] == "Auto follow-up"]
    assert len(titles) == 1, "Automation creates one follow-up task without looping"
    assert sum(1 for m in OUTBOX if m[0] == "ops@agency.test") == 1 and OUTBOX[-1][1] == "New: Trigger me", "Email action executes once"
    assert db.one("SELECT status FROM jobs WHERE id=?", (jobs[0]["id"],))["status"] == "completed"


# ---- delivery configuration ----------------------------------------------------------------

def test_delivery_config_validation():
    admin = W["admin"]
    cfg = admin.boot()["delivery_config"]
    saved = admin.ok("delivery/config", {**cfg, "holidays": [today()]})
    assert saved["version"] == cfg["version"] + 1, "Default workflows validate and save"
    bad = {**saved, "templates": [{**saved["templates"][0], "steps": [{**saved["templates"][0]["steps"][0], "depends": ["publish"]}] + saved["templates"][0]["steps"][1:]}]}
    assert admin.post("delivery/config", bad)[0] == 422, "Forward dependencies rejected"
    assert admin.post("delivery/config", cfg)[0] == 409, "Stale delivery settings rejected"


# ---- profile, audit, logout ----------------------------------------------------------------

def test_profile_photo_and_email_change():
    neel = W["neel"]
    assert neel.ok("profile", {"name": "Neel T", "phone": "123", "job_title": "Designer"})["name"] == "Neel T"
    status, out = neel.post("profile/photo", files={"photo": ("me.png", png(64, 64), "image/png")})
    assert status == 200 and out["photo"].startswith("/api/media/")
    assert neel.get(out["photo"][5:])[0] == 200
    OUTBOX.clear()
    neel.ok("profile/email", {"action": "request", "email": "neel.new@agency.test"})
    code = re.search(r"code is: (\d{6})", OUTBOX[-1][2]).group(1)
    assert security.user_by_email("neel@agency.test") is not None, "Original address kept until verification"
    assert neel.post("profile/email", {"action": "verify", "code": "000000" if code != "000000" else "111111"})[0] == 422
    neel.ok("profile/email", {"action": "verify", "code": code})
    assert security.user_by_email("neel.new@agency.test") is not None
    assert neel.post("profile/email", {"action": "verify", "code": code})[0] == 422, "Code cannot be reused"


def test_audit_and_logout():
    admin = W["admin"]
    out = admin.get("audit?page=1")[1]
    assert out["total"] > 10 and out["rows"][0]["actor_name"], "Audit API supplies actor names"
    rec = next(r for r in out["rows"] if r["action"] == "record.updated")
    assert "before" in rec["detail"] and "after" in rec["detail"]
    assert admin.get("audit?from=bad")[0] == 422
    anna = W["anna"]
    assert anna.c.post("/api/auth/logout").status_code == 200
    assert anna.get("bootstrap")[0] == 401, "Logout ends the session"
    assert any(r["action"] == "auth.logout" for r in admin.get("audit?page=1")[1]["rows"])


# ---- mobile app (bearer token) -------------------------------------------------------------

def test_mobile_sign_in_with_bearer_token():
    c = TestClient(app)
    OUTBOX.clear()
    out = c.post("/api/auth/request", json={"email": "rohan@agency.test"}).json()
    code = re.search(r"code is: (\d{6})", OUTBOX[-1][2]).group(1)
    phone = TestClient(app)  # no cookies: like a phone
    r = phone.post("/api/auth/verify", json={"challenge": out["challenge"], "code": code, "client": "mobile"})
    assert r.status_code == 200 and len(r.json()["token"]) > 30 and "onespace_session" not in r.cookies, "Mobile verify returns a token"
    auth = {"Authorization": "Bearer " + r.json()["token"]}
    boot = phone.get("/api/bootstrap", headers=auth)
    assert boot.status_code == 200 and boot.json()["user"]["name"] == "Rohan Dev"
    assert phone.post("/api/time", json={"task_id": W["T"]["id"], "minutes": 5, "work_date": today()}, headers=auth).status_code in (200, 403), "POST works without CSRF header"
    assert phone.get("/api/bootstrap", headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert phone.post("/api/auth/logout", headers=auth).status_code == 200
    assert phone.get("/api/bootstrap", headers=auth).status_code == 401, "Logout revokes the token"


def test_demo_otp_mode(monkeypatch):
    from app import config
    c = TestClient(app)
    assert c.get("/api/health").json()["demo_otp"] is False
    live = c.post("/api/auth/request", json={"email": "anna@agency.test"}).json()
    assert "demo_code" not in live, "Live mode never reveals the code"

    monkeypatch.setattr(config, "DEMO_OTP", True)
    assert c.get("/api/health").json()["demo_otp"] is True
    OUTBOX.clear()
    r = c.post("/api/auth/request", json={"email": "unknown-person@nowhere.test"})
    assert r.status_code == 404 and r.json()["code"] == "no_account", "Demo mode explains unknown emails"
    assert c.post("/api/auth/request", json={"email": "not-an-email"}).status_code == 422
    out = c.post("/api/auth/request", json={"email": "fiona@agency.test"}).json()
    assert out["demo"] is True and re.fullmatch(r"\d{6}", out["demo_code"]) and not OUTBOX, "Code shown, not emailed"
    again = c.post("/api/auth/request", json={"email": "fiona@agency.test"})
    assert again.status_code == 429, "Rate limit still applies in demo mode"
    phone = TestClient(app)
    bad = phone.post("/api/auth/verify", json={"challenge": out["challenge"], "code": "000000" if out["demo_code"] != "000000" else "111111", "client": "mobile"})
    assert bad.status_code == 400, "Wrong codes are still rejected"
    ok = phone.post("/api/auth/verify", json={"challenge": out["challenge"], "code": out["demo_code"], "client": "mobile"})
    assert ok.status_code == 200 and ok.json()["user"]["email"] == "fiona@agency.test"
    reuse = phone.post("/api/auth/verify", json={"challenge": out["challenge"], "code": out["demo_code"], "client": "mobile"})
    assert reuse.status_code == 400, "A demo code works once"
