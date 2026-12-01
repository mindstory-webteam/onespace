"""Automation rules, the background job queue and outbound HTTPS connections (Onespace_Automation)."""
import base64
import datetime as dt
import hashlib
import ipaddress
import json
import os
import socket
from urllib.parse import urlparse

import httpx
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import config, db, delivery, mailer, store
from .util import ApiError, absint, err, gmnow, is_email, jenc, key, sanitize_email, sha256, text, textarea, to_int


def _key() -> bytes:
    return hashlib.sha256(("onespace-credentials:" + config.SECRET_KEY).encode()).digest()


def encrypt(plain: str) -> str:
    iv = os.urandom(12)
    sealed = AESGCM(_key()).encrypt(iv, plain.encode(), None)  # ciphertext || 16-byte tag
    return base64.b64encode(iv + sealed[-16:] + sealed[:-16]).decode()


def decrypt(encoded: str) -> str | None:
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (ValueError, TypeError):
        return None
    if len(raw) < 29:
        return None
    iv, tag, cipher = raw[:12], raw[12:28], raw[28:]
    try:
        return AESGCM(_key()).decrypt(iv, cipher + tag, None).decode()
    except Exception:  # noqa: BLE001
        return None


def validate_actions(actions) -> list:
    if not isinstance(actions, list) or len(actions) < 1 or len(actions) > 5:
        raise err("Choose one to five actions.")
    out = []
    for a in actions:
        if not isinstance(a, dict):
            raise err("Invalid action.")
        atype = a.get("type") or ""
        c = {"type": atype}
        if atype == "email":
            c["to"] = sanitize_email(a.get("to"))
            c["subject"] = text(a.get("subject") or "Onespace update")
            c["message"] = textarea(a.get("message"))
            if not is_email(c["to"]):
                raise err("Enter a valid recipient for the email action.")
        elif atype == "webhook":
            c["connection_id"] = absint(a.get("connection_id"))
            r = store.get(c["connection_id"])
            if not r or r["type"] != "connection":
                raise err("Choose an existing connection.")
        elif atype == "create_task":
            c["title"] = text(a.get("title") or "Follow up")
            c["days"] = max(0, min(365, to_int(a.get("days", 1))))
        elif atype == "update_status":
            c["status"] = key(a.get("status"))
            if c["status"] not in ("in_progress", "internal_review", "paused"):
                raise err("Automations can move tasks into progress or internal review, or pause projects/campaigns.")
        else:
            raise err("Unknown automation action.")
        out.append(c)
    return out


def _public_host(host: str) -> bool:
    try:
        infos = socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        return False
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global:
            return False
    return bool(infos)


def request(connection: dict, method: str, body=None, idem: str = "") -> httpx.Response:
    """Call a configured connection. Raises ApiError with a readable message on failure."""
    if connection["status"] != "configured":
        raise err("Connection is disabled.")
    d = connection["data"]
    url = d.get("endpoint") or ""
    p = urlparse(url)
    if p.scheme != "https" or not p.hostname or not _public_host(p.hostname):
        raise err("Use a public HTTPS endpoint. Private network addresses are blocked.")
    headers = {"Accept": "application/json"}
    if d.get("secret"):
        secret = decrypt(d["secret"])
        if secret is None:
            raise err("Credential cannot be decrypted. Re-enter it after changing the secret key.")
        headers["Authorization"] = "Bearer " + secret
    if idem:
        headers["Idempotency-Key"] = idem
    kwargs = {}
    if body is not None:
        headers["Content-Type"] = "application/json"
        kwargs["content"] = jenc(body)
    try:
        with httpx.Client(timeout=15, follow_redirects=False) as client:
            return client.request(method, url, headers=headers, **kwargs)
    except httpx.HTTPError as exc:
        raise err(f"Request failed: {exc.__class__.__name__}. Check the endpoint address.")


def emit(event: str, record: dict, event_key: str | None = None) -> None:
    if record["type"] not in ("task", "project", "campaign"):
        return
    for rule in store.records("automation"):
        d = rule["data"]
        if (rule["status"] != "active" or d.get("trigger") != event or d.get("filter_type") != record["type"]
                or (d.get("filter_status") and d["filter_status"] != record["status"])):
            continue
        unique = (event_key or f"{event}:{record['id']}:{record['version']}") + ":rule:" + str(rule["id"])
        db.run("INSERT OR IGNORE INTO jobs (unique_key,payload,status,attempts,next_at,last_error,created_at) VALUES (?,?,?,?,?,?,?)",
               (unique, jenc({"rule_id": rule["id"], "record_id": record["id"], "actions": d.get("actions") or [], "cursor": 0}),
                "pending", 0, gmnow(), "", gmnow()))


def tick() -> None:
    """Hourly worker: prepare retainer slots, flag overdue work, run pending automation jobs."""
    retainers()
    today = store.today()
    for r in store.records("task"):
        if r["due_date"] and r["due_date"] < today and r["status"] not in ("approved", "published", "archived"):
            emit("daily.overdue", r, f"overdue:{today}:{r['id']}")
    stale = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=600)).strftime("%Y-%m-%d %H:%M:%S")
    db.run("UPDATE jobs SET status='pending' WHERE status='running' AND next_at < ?", (stale,))
    jobs = db.q("SELECT * FROM jobs WHERE status='pending' AND next_at<=? ORDER BY id LIMIT 20", (gmnow(),))
    for job in jobs:
        p = json.loads(job["payload"])
        rule = store.get(p["rule_id"])
        if not rule or rule["status"] != "active":
            db.run("UPDATE jobs SET status='cancelled' WHERE id=?", (job["id"],))
            continue
        db.run("UPDATE jobs SET status='running', attempts=? WHERE id=?", (job["attempts"] + 1, job["id"]))
        error = None
        for i in range(to_int(p.get("cursor")), len(p["actions"])):
            r = store.get(p["record_id"])
            if not r:
                error = "Record no longer exists."
                break
            try:
                execute(p["actions"][i], r, f"{job['unique_key']}:{i}")
            except ApiError as exc:
                error = exc.message
                break
            p["cursor"] = i + 1
            db.run("UPDATE jobs SET payload=? WHERE id=?", (jenc(p), job["id"]))
        if error:
            delay = 60 * (2 ** min(6, job["attempts"]))
            nxt = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=delay)).strftime("%Y-%m-%d %H:%M:%S")
            db.run("UPDATE jobs SET status=?, last_error=?, next_at=? WHERE id=?",
                   ("failed" if job["attempts"] >= 4 else "pending", text(error), nxt, job["id"]))
        else:
            db.run("UPDATE jobs SET status='completed', last_error='' WHERE id=?", (job["id"],))
            store.audit("automation.completed", p["record_id"], {"job_id": job["id"]})


def execute(a: dict, r: dict, idem: str):
    atype = a.get("type")
    if atype == "email":
        repl = {"{{title}}": r["title"], "{{status}}": r["status"], "{{id}}": str(r["id"])}

        def fill(s):
            for k, v in repl.items():
                s = s.replace(k, v)
            return s
        if not mailer.send(a["to"], fill(a.get("subject") or ""), fill(a.get("message") or "")):
            raise err("The email could not be handed off. Check SMTP settings.")
        return True
    if atype == "webhook":
        c = store.get(a.get("connection_id"))
        if not c:
            raise err("Connection no longer exists.")
        res = request(c, "POST", {"event_id": idem, "record": {"id": r["id"], "type": r["type"], "title": r["title"],
                                                               "status": r["status"], "client_id": r["client_id"],
                                                               "project_id": r["project_id"]}}, idem)
        if not 200 <= res.status_code < 300:
            raise err(f"Endpoint returned HTTP {res.status_code}")
        return True
    if atype == "create_task":
        unique = "auto:" + sha256(idem)
        if db.val("SELECT id FROM records WHERE unique_key=?", (unique,)):
            return True
        due = (dt.date.fromisoformat(store.today()) + dt.timedelta(days=to_int(a.get("days")))).isoformat()
        return store.insert({"type": "task", "title": a.get("title") or "Follow up", "status": "planned",
                             "client_id": r["client_id"], "project_id": r["id"] if r["type"] == "project" else r["project_id"],
                             "assigned_to": r["assigned_to"], "due_date": due, "unique_key": unique,
                             "data": {"channel": "Operations", "description": "Created by an Onespace automation.",
                                      "delivery": {"state": "unplanned", "steps": []}}})
    if atype == "update_status":
        status = a.get("status")
        valid = (r["type"] == "task" and ((status == "in_progress" and r["status"] in ("planned", "changes_requested"))
                                          or (status == "internal_review" and r["status"] == "in_progress"))) \
            or (r["type"] in ("campaign", "project") and status == "paused" and r["status"] == "active")
        if r["status"] == status:
            return True
        if not valid:
            raise err("Record is not in a valid stage for this automated transition.")
        delivery.guard({**r, "status": status}, r)
        out = store.update(r["id"], r["version"], {"status": status})
        store.audit("automation.status", r["id"], {"status": status})
        return out
    raise err("Unknown action.")


def retainers() -> int:
    # Prepare ahead of the service month. Dates and release remain a manager decision.
    for a in store.records("agreement"):
        delivery.wpd(a)
    return delivery.generate_month(store.today()[:7])
