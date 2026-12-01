"""Delivery plans are versioned with their parent task. Never infer client consent (Onespace_Delivery)."""
import copy
import datetime as dt
import io
import math
import re

from . import api_core, automation, db, policy, security, store
from .security import can, uid
from .util import (ApiError, absint, add_days, denied, err, gmnow, https_url, iso_now, jenc, key, sha256, text,
                   textarea, to_int, valid_date)


def _step(sid, label, days, kind="work"):
    return {"id": sid, "label": label, "days": days, "kind": kind, "department": label, "depends": []}


def default_config() -> dict:
    social = [_step("strategy", "Plan the content", 1), _step("content", "Write the content", 1), _step("design", "Design", 1),
              _step("review", "Internal review", 1, "internal_review"),
              _step("client", "Client review & corrections", 1, "client_review"), _step("publish", "Publish", 1, "finish")]
    video = [_step("script", "Concept & script", 1), _step("shoot", "Shoot", 1), _step("edit", "Edit", 2),
             _step("review", "Internal review", 1, "internal_review"),
             _step("client", "Client review & corrections", 1, "client_review"), _step("publish", "Publish", 1, "finish")]
    simple = [_step("work", "Complete work", 1), _step("review", "Internal review", 1, "internal_review"),
              _step("client", "Client review", 1, "client_review"), _step("finish", "Deliver", 1, "finish")]
    for chain in (social, video, simple):
        for i, s in enumerate(chain):
            s["depends"] = [chain[i - 1]["id"]] if i else []

    def rules(keys):
        return [{"id": k, "label": k.replace("_", " ").title(), "required": True, "report": True} for k in keys]

    short = [simple[0], simple[1], {**simple[3], "depends": ["review"]}]
    return {"version": 1, "working_days": [1, 2, 3, 4, 5, 6], "saturdays_off": [], "holidays": [], "leave": [], "templates": [
        {"id": "social", "title": "Social publishing", "types": ["Social media creative", "Carousel", "Reel"], "client_approval": True,
         "steps": social, "evidence": rules(["published_url", "screenshot", "actual_date", "completion_note"])},
        {"id": "video", "title": "Video production & publishing", "types": ["Concept video", "Anchor video", "Influencer video"],
         "client_approval": True, "steps": video,
         "evidence": rules(["output_url", "published_url", "screenshot", "actual_date", "completion_note"])},
        {"id": "seo", "title": "SEO / monthly support", "types": ["Basic SEO", "Advanced SEO"], "client_approval": False,
         "steps": copy.deepcopy(short), "evidence": rules(["output_url", "activities", "actual_date", "completion_note"])},
        {"id": "simple", "title": "Simple delivery", "types": ["Other"], "client_approval": False,
         "steps": copy.deepcopy(short), "evidence": rules(["output_url", "actual_date", "completion_note"])},
    ]}


def config() -> dict:
    return db.get_option("onespace_delivery_config", None) or default_config()


def config_get():
    if policy.client():
        raise denied()
    return config()


def config_save(b: dict) -> dict:
    if not policy.admin():
        raise denied()
    old = config()
    if to_int(b.get("version")) != old["version"]:
        raise err("Delivery settings changed. Refresh first.", 409)
    days = list(dict.fromkeys(to_int(x) for x in (b.get("working_days") or [])))
    if not days or any(x not in range(1, 8) for x in days):
        raise err("Choose at least one valid working day.")
    sats = list(dict.fromkeys(to_int(x) for x in (b.get("saturdays_off") or [])))
    if any(x not in range(1, 6) for x in sats):
        raise err("Saturday numbers must be 1–5.")
    holidays = []
    for day in b.get("holidays") or []:
        if not valid_date(day):
            raise err("Use valid holiday dates.")
        holidays.append(day)
    leave = []
    for item in b.get("leave") or []:
        if not policy.eligible(item.get("user_id") or 0) or not valid_date(item.get("from")) or not valid_date(item.get("to")) or item["to"] < item["from"]:
            raise err("Each leave entry needs a team member and valid date range.")
        leave.append({"user_id": to_int(item["user_id"]), "from": item["from"], "to": item["to"]})
    templates = []
    for t in b.get("templates") or []:
        tid = key(t.get("id"))
        name = text(t.get("title"))
        if not tid or not name or len(t.get("steps") or []) > 15:
            raise err("Name each template and use up to 15 steps.")
        steps, seen = [], set()
        for s in t.get("steps") or []:
            sid = key(s.get("id"))
            kind = s.get("kind") or "work"
            duration = to_int(s.get("days") or 1)
            if not sid or sid in seen or kind not in ("work", "internal_review", "client_review", "finish") or duration < 1 or duration > 30:
                raise err("Use unique step IDs, valid kinds and 1–30 working days.")
            dep = list(dict.fromkeys(key(x) for x in (s.get("depends") or [])))
            if set(dep) - seen:
                raise err("Dependencies must refer to earlier steps. Empty means independent.")
            steps.append({"id": sid, "label": text(s.get("label") or sid), "department": text(s.get("department")),
                          "days": duration, "kind": kind, "depends": dep})
            seen.add(sid)
        kinds = [s["kind"] for s in steps]
        order = {"work": 0, "internal_review": 1, "client_review": 2, "finish": 3}
        last = -1
        for kind in kinds:
            if order[kind] < last:
                raise err("Put production first, then internal review, client review and final delivery.")
            last = order[kind]
        if ("work" not in kinds or kinds.count("finish") != 1 or kinds.count("internal_review") != 1
                or (t.get("client_approval") and kinds.count("client_review") != 1)):
            raise err("Include work, one internal review, one finish and a client review when client approval is required.")
        ev = []
        for e in t.get("evidence") or []:
            if e.get("id") not in ("published_url", "output_url", "screenshot", "actual_date", "completion_note", "activities"):
                raise err("Unknown evidence field.")
            ev.append({"id": e["id"], "label": text(e.get("label") or e["id"]), "required": bool(e.get("required")),
                       "report": bool(e.get("report"))})
        if len({e["id"] for e in ev}) != len(ev):
            raise err("Use each evidence field once.")
        templates.append({"id": tid, "title": name, "types": [text(x) for x in (t.get("types") or [])],
                          "client_approval": bool(t.get("client_approval")), "steps": steps, "evidence": ev})
    if not templates or len(templates) > 40 or len({t["id"] for t in templates}) != len(templates):
        raise err("Use 1–40 templates with unique IDs.")
    out = {"version": old["version"] + 1, "working_days": days, "saturdays_off": sats,
           "holidays": list(dict.fromkeys(holidays)), "leave": leave, "templates": templates}
    db.update_option("onespace_delivery_config", out)
    store.audit("delivery.settings", 0, {"before": old, "after": out})
    return out


def workday(day: str, user_id: int = 0, include_leave: bool = True, cfg: dict | None = None) -> bool:
    c = cfg or config()
    d = dt.date.fromisoformat(day)
    weekday = d.isoweekday()
    if weekday not in c["working_days"] or day in c["holidays"] or (weekday == 6 and math.ceil(d.day / 7) in c["saturdays_off"]):
        return False
    if include_leave and user_id:
        for item in c["leave"]:
            if to_int(item["user_id"]) == user_id and item["from"] <= day <= item["to"]:
                return False
    return True


def back(day: str, days: int, user_id: int = 0, cfg: dict | None = None) -> str | None:
    c = cfg or config()
    for _ in range(730):
        if workday(day, user_id, True, c):
            days -= 1
            if days <= 0:
                return day
        day = add_days(day, -1)
    return None


def task(rid) -> dict | None:
    r = store.get(rid)
    return r if r and r["type"] == "task" and policy.read(r) and not policy.client() else None


def assigned(r: dict) -> bool:
    for s in ((r.get("data") or {}).get("delivery") or {}).get("steps") or []:
        if to_int(s.get("user_id")) == uid():
            return True
    return False


def available(r: dict, existing: bool = False) -> bool:
    c = store.get(r["client_id"])
    if not c or c["status"] != "active":
        return False
    if r["project_id"]:
        p = store.get(r["project_id"])
        released = ((r["data"].get("delivery") or {}).get("released_at"))
        if not p or (p["status"] != "active" and not (existing and p["status"] == "paused" and released)):
            return False
    return True


def wpd(a: dict) -> None:
    """Prepare a draft Work Plan (WPD) when a client accepts an agreement."""
    if a["type"] != "agreement" or a["status"] != "accepted" or not a["client_id"] or (a["data"].get("party_type") or "client") != "client":
        return
    unique = "wpd:agreement:" + str(a["id"])
    if db.val("SELECT id FROM records WHERE unique_key=?", (unique,)):
        return
    projects = store.records("project")
    if any(to_int(p["data"].get("agreement_id")) == a["id"] for p in projects):
        return
    d = a["data"]
    previous = next((p for p in projects if to_int(p["data"].get("agreement_id")) == to_int(d.get("previous_revision_id"), -1)), None)
    try:
        out = store.insert({"type": "project", "title": "WPD · " + a["title"], "client_id": a["client_id"], "assigned_to": 0,
                            "status": "draft", "unique_key": unique, "data": {
                                "kind": d.get("engagement_kind") or ("project" if d.get("template_id") == "project" else "retainer"),
                                "agreement_id": a["id"], "agreement_policy": "required", "scope": d.get("scope") or "",
                                "monthly_deliverables": d.get("monthly_deliverables") or [], "fee_minor": d.get("fee_minor") or 0,
                                "currency": d.get("currency") or store.settings()["currency"],
                                "start_date": d.get("start_date") or store.today(), "end_date": d.get("end_date") or None,
                                "renewal_day": 1, "members": [], "source_agreement_revision": d.get("revision") or 1,
                                "previous_agreement_id": d.get("previous_revision_id") or 0,
                                "replaces_wpd_id": previous["id"] if previous else 0,
                                "root_wpd_id": (previous["data"].get("root_wpd_id") or previous["id"]) if previous else 0}})
        store.audit("wpd.prepared", out["id"], {"agreement_id": a["id"]})
    except ApiError:
        pass


def generate(b: dict) -> dict:
    if not policy.manager():
        raise denied()
    month = b.get("month") or store.today()[:7]
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", str(month)):
        raise err("Choose a valid month.")
    t = dt.date.fromisoformat(store.today())
    y, m = t.year + (t.month + 12 - 1) // 12, (t.month + 12 - 1) % 12 + 1
    if month > f"{y:04d}-{m:02d}":
        raise err("Plan up to 12 months ahead.")
    return {"created": generate_month(month, absint(b.get("project_id")))}


def generate_month(month: str, project_id: int = 0) -> int:
    count = 0
    first = month + "-01"
    y, m = int(month[:4]), int(month[5:7])
    last = (dt.date(y + m // 12, m % 12 + 1, 1) - dt.timedelta(days=1)).isoformat()
    for p in store.records("project"):
        d = p["data"]
        c = store.get(p["client_id"])
        if ((project_id and p["id"] != project_id) or not c or c["status"] != "active" or p["status"] != "active"
                or d.get("kind") != "retainer" or (d.get("start_date") and d["start_date"] > last)
                or (d.get("end_date") and d["end_date"] < first)):
            continue
        for i, line in enumerate(d.get("monthly_deliverables") or []):
            for j in range(to_int(line.get("quantity"))):
                lid = line.get("id") or f"legacy_{i}"
                slot = lid[7:] if lid.startswith("legacy_") else lid
                root = d.get("root_wpd_id") or p["id"]
                unique = f"retainer:{root}:{month}:{slot}:{j}"
                if db.val("SELECT id FROM records WHERE unique_key=?", (unique,)):
                    continue
                try:
                    out = store.insert({"type": "task", "title": f"{line['title']} {j + 1} · {month}", "client_id": p["client_id"],
                                        "project_id": p["id"], "assigned_to": p["assigned_to"], "status": "planned",
                                        "due_date": None, "unique_key": unique, "data": {
                                            "deliverable": line["title"], "channel": line.get("channel") or "Organic",
                                            "description": line.get("components") or "", "estimate_minutes": line.get("estimate_minutes", 60),
                                            "work_kind": "committed", "invoice_status": "not_required", "amount_minor": 0,
                                            "service_month": month, "scope_line_id": lid,
                                            "commitment_snapshot": {"wpd_version": p["version"], "line": line, "agreement_id": d.get("agreement_id") or 0},
                                            "delivery": {"state": "unplanned", "steps": []}}})
                except ApiError:
                    continue
                count += 1
                automation.emit("record.created", out)
    if count:
        store.audit("delivery.month_prepared", 0, {"month": month, "count": count})
    return count


def plan(rid: int, b: dict) -> dict:
    r = task(rid)
    if not r or not policy.manager():
        raise denied()
    if to_int(b.get("version")) != r["version"]:
        raise err("Task changed. Refresh before planning.", 409)
    if r["status"] in ("published", "archived", "client_review", "approved", "internal_approved") or (r["data"].get("approval") or {}).get("status") == "pending":
        raise err("Reopen reviewed work before changing its plan.")
    target = valid_date(b.get("target_date"))
    if not target:
        raise err("Choose the intended publication / delivery date.")
    cfg = config()
    found = [t for t in cfg["templates"] if t["id"] == (b.get("template_id") or "")]
    if not found:
        raise err("Choose a delivery workflow.")
    t = found[0]
    old = r["data"].get("delivery") or {}
    if old.get("released_at") and old.get("template_id") != t["id"]:
        raise err("Keep the workflow for released work. Change dates, durations or assignees instead.")
    defs = old["steps"] if old.get("released_at") else t["steps"]
    ids = [s["id"] for s in defs]
    steps: dict = {}
    warnings: list = []
    nxt = target
    owner = absint(b.get("owner_id", r["assigned_to"]))
    if not policy.eligible(owner):
        raise err("Choose an accountable task owner.")
    for s in reversed(defs):
        sid = s["id"]
        inp = (b.get("steps") or {}).get(sid) or {}
        user = absint(inp.get("user_id", s.get("user_id", 0)))
        if user and not policy.eligible(user):
            raise err("Choose active agency users for steps.")
        days = max(1, min(30, to_int(inp.get("days") or s["days"])))
        depends = [x for x in (s.get("depends") or []) if x in ids]
        deadline = target
        dependent = [add_days(later["start_date"], -1) for later in steps.values() if sid in later["depends"]]
        if dependent:
            deadline = min(dependent)
        # Review and final handoff always follow production, including independent work branches.
        if s["kind"] != "finish" and not dependent:
            phase = nxt
            if s["kind"] == "work":
                for later in steps.values():
                    if later["kind"] == "internal_review":
                        phase = later["start_date"]
                        break
            deadline = add_days(phase, -1)
        due = back(deadline, 1, user, cfg)
        if not due:
            raise err("Could not find working days. Review your calendar.")
        if inp.get("due_date"):
            if not valid_date(inp["due_date"]):
                raise err("Invalid step deadline.")
            due = inp["due_date"]
        start = back(due, days, user, cfg)
        if not start:
            raise err("Could not schedule this duration.")
        prior = None
        for os_ in old.get("steps") or []:
            if os_["id"] == sid:
                prior = os_
        if prior and prior.get("status") == "done":
            if user != to_int(prior.get("user_id")) or due != prior.get("due_date"):
                warnings.append(s["label"] + ": completed step retained unchanged.")
            steps[sid] = prior
            nxt = prior["start_date"]
            continue
        steps[sid] = {"id": sid, "label": s["label"], "department": s.get("department") or "", "kind": s["kind"], "days": days,
                      "depends": depends, "user_id": user, "start_date": start, "due_date": due,
                      "estimate_minutes": max(0, min(14400, to_int(inp.get("estimate_minutes", s.get("estimate_minutes", 60))))),
                      "status": (prior or {}).get("status") or "waiting", "output": (prior or {}).get("output") or "",
                      "history": (prior or {}).get("history") or []}
        nxt = start
        if s["kind"] == "work" and not user:
            warnings.append(s["label"] + ": needs an assignee before release.")
        if not workday(due, user, True, cfg):
            warnings.append(s["label"] + ": deadline falls on a holiday, non-working day or leave.")
        if start < store.today():
            warnings.append(s["label"] + ": suggested start is in the past; adjust dates or record an urgent-plan reason.")
        if due > target:
            warnings.append(s["label"] + ": falls after the requested delivery date.")
        if user:
            person = security.get_user(user)
            capacity = float(person["daily_hours"] or 8) * 60
            load = steps[sid]["estimate_minutes"] / days
            for other in store.records("task"):
                if other["id"] == r["id"] or other["status"] in ("published", "archived"):
                    continue
                for os_ in (other["data"].get("delivery") or {}).get("steps") or []:
                    if to_int(os_.get("user_id")) == user and os_.get("status") != "done" and os_["start_date"] <= due and os_["due_date"] >= start:
                        load += to_int(os_.get("estimate_minutes")) / max(1, to_int(os_.get("days"), 1))
            if load > capacity:
                warnings.append(s["label"] + ": estimated load overlaps daily capacity.")
    ordered = [steps[s["id"]] for s in defs]
    for s in ordered:
        for dep in s["depends"]:
            for p in ordered:
                if p["id"] == dep and p["due_date"] >= s["start_date"]:
                    warnings.append(s["label"] + ": overlaps prerequisite " + p["label"] + ".")
    if r["project_id"]:
        project = store.get(r["project_id"])
        if project and project["data"].get("end_date") and target > project["data"]["end_date"]:
            warnings.append("Target is after the WPD end date; confirm the remaining work with the client.")
    if not workday(target, 0, True, cfg):
        warnings.append("Target date is a non-working day; it remains unchanged.")
    new = {"state": old.get("state") or "planned", "template_id": t["id"],
           "template_version": old.get("template_version", cfg["version"]),
           "client_approval": old.get("client_approval", t["client_approval"]),
           "evidence_rules": old.get("evidence_rules", t["evidence"]), "target_date": target, "steps": ordered,
           "calendar_version": cfg["version"]}
    plan_out = {**old, **new}
    if plan_out["state"] == "unplanned":
        plan_out["state"] = "planned"
    brief = textarea(b["brief"] if "brief" in b and b["brief"] is not None else r["data"].get("description") or "")
    title = text(b["title"] if b.get("title") is not None else r["title"])
    if not title:
        raise err("Add a task title.")
    digest = sha256(jenc([plan_out, warnings, brief, title, owner, r["version"]]))
    if not b.get("confirm"):
        return {"plan": plan_out, "warnings": list(dict.fromkeys(warnings)), "preview_hash": digest,
                "old_target": old.get("target_date") or r["due_date"]}
    if digest != str(b.get("preview_hash") or ""):
        raise err("Preview the current schedule before saving.", 409)
    reason = textarea(b.get("reason"))
    if (warnings or old.get("released_at")) and not reason:
        raise err("Record a reason for warnings or changes to released work.")
    plan_out.update({"reason": reason, "planned_by": uid(), "planned_at": iso_now()})
    d = copy.deepcopy(r["data"])
    d["delivery"] = plan_out
    d["description"] = brief
    return save(r, d, "plan", {"assigned_to": owner, "title": title, "due_date": target}, reason)


def ready(s: dict, steps: list) -> bool:
    for dep in s.get("depends") or []:
        for p in steps:
            if p["id"] == dep and p.get("status") != "done":
                return False
    return True


def production_done(r: dict) -> bool:
    return all(s.get("status") == "done" for s in (r["data"].get("delivery") or {}).get("steps") or [] if s["kind"] == "work")


def save(r: dict, d: dict, action: str, row: dict | None = None, note: str = "") -> dict:
    d["delivery"]["updated_at"] = iso_now()
    out = store.update(r["id"], r["version"], {"data": d, **(row or {})})
    store.audit("delivery." + action, r["id"], {"note": note, "before": r["data"].get("delivery") or {}, "after": d["delivery"]})
    automation.emit("record.updated", out)
    if r["status"] != out["status"]:
        automation.emit("status.changed", out)
    return policy.public_record(out)


def act(rid: int, b: dict) -> dict:
    r = task(rid)
    if not r:
        raise denied()
    if to_int(b.get("version")) != r["version"]:
        raise err("Task changed. Refresh before acting.", 409)
    d = copy.deepcopy(r["data"])
    p = d.get("delivery")
    if not p:
        raise err("Prepare a delivery plan first.")
    a = b.get("action") or ""
    note = textarea(b.get("note"))
    mgr = policy.manager()
    row = {}
    me = uid()
    if r["status"] in ("published", "archived"):
        raise err("Completed / archived work is locked.")
    if a == "release":
        if not mgr:
            raise denied()
        if p.get("state") != "planned" or not p.get("target_date") or not (d.get("description") or "").strip() or not r["assigned_to"]:
            raise err("Add the brief, owner and reviewed schedule first.")
        if not available(r):
            raise err("Activate the client and approved WPD before releasing work.")
        for s in p["steps"]:
            if s["kind"] == "work" and not policy.eligible(s.get("user_id")):
                raise err("Assign each production step before release.")
        p["state"] = "released"
        p["released_at"] = iso_now()
        row = {"status": "in_progress"}
    elif a in ("block", "unblock"):
        if not mgr and r["assigned_to"] != me and not assigned(r):
            raise denied()
        if a == "block":
            if not note or not valid_date(b.get("follow_up")) or not str(b.get("waiting_on") or "").strip():
                raise err("Add the blocker, responsible party and follow-up date.")
            p["blocker"] = {"note": note, "waiting_on": text(b["waiting_on"]), "follow_up": b["follow_up"], "by": me, "at": iso_now()}
        else:
            if not note:
                raise err("Add a resolution note.")
            p.pop("blocker", None)
    elif a in ("start", "finish_step", "return_step"):
        if not p.get("released_at") or p.get("blocker"):
            raise err("Release the plan and resolve its blocker first.")
        idx = next((i for i, s in enumerate(p["steps"]) if s["id"] == (b.get("step_id") or "")), None)
        if idx is None:
            raise err("Choose a workflow step.")
        s = p["steps"][idx]
        if s["kind"] != "work":
            raise err("Review and publication use their own approval / completion actions.")
        if a == "return_step":
            if not mgr or not note:
                raise err("A manager must explain the correction.")
            if r["status"] in ("client_review", "approved") or (d.get("approval") or {}).get("status") == "pending":
                raise err("Request changes / withdraw approval before returning work.")
            reset = [s["id"]]
            for part in p["steps"]:
                if part["id"] in reset or set(part.get("depends") or []) & set(reset) or part["kind"] != "work":
                    reset.append(part["id"])
                    part.setdefault("history", []).append({"user_id": part.get("user_id"), "status": part.get("status"),
                                                           "output": part.get("output") or "", "at": iso_now(), "note": note})
                    part["status"] = "waiting"
            for k in ("approval", "decision_name", "decided_at"):
                d.pop(k, None)
            row = {"status": "changes_requested", "visible": 0}
        else:
            if to_int(s.get("user_id")) != me:
                raise denied()
            if not available(r, True) or not ready(s, p["steps"]) or r["status"] in ("internal_review", "internal_approved", "client_review", "approved"):
                raise err("This step is waiting for prerequisites, active scope or review.")
            if s.get("status") == "done":
                raise err("This step is already completed.")
            if a == "start":
                s["status"] = "in_progress"
                s["started_at"] = iso_now()
            else:
                if not note:
                    raise err("Add a short handover note or output link.")
                s.update({"status": "done", "output": note, "completed_by": me, "completed_at": iso_now()})
                s.setdefault("history", []).append({"user_id": me, "status": "done", "output": note, "at": iso_now()})
            row = {"status": "in_progress"}
    elif a in ("evidence", "complete"):
        if not mgr and r["assigned_to"] != me:
            raise denied()
        ev = {}
        given = b.get("evidence") or {}
        for rule in p.get("evidence_rules") or []:
            eid = rule["id"]
            v = given[eid] if eid in given else (p.get("evidence") or {}).get(eid, "")
            if eid in ("published_url", "output_url"):
                raw = v
                v = https_url(v)
                if given.get(eid) and not v:
                    raise err("Evidence links must use HTTPS.")
            elif eid == "actual_date":
                v = valid_date(v)
                if v is False or (v and v > store.today()):
                    raise err("Actual completion date cannot be in the future.")
            elif eid == "screenshot":
                v = absint(v)
                if v and not file_for_task(v, r["id"]):
                    raise err("Choose a screenshot uploaded to this task.")
            else:
                v = textarea(v)
            ev[eid] = v
        p["evidence"] = ev
        reportable = [e["id"] for e in p.get("evidence_rules") or [] if e.get("report")]
        shared = b["report_shared"] if b.get("report_shared") is not None else (p.get("report_shared") or [])
        p["report_shared"] = [x for x in shared if x in reportable]
        if a == "complete":
            if not p.get("released_at") or not production_done(r) or p.get("blocker"):
                raise err("Finish the required production steps and clear blockers.")
            if p.get("client_approval") and r["status"] != "approved":
                raise err("Explicit client approval is required before completion.")
            if not p.get("client_approval") and r["status"] not in ("internal_approved", "approved"):
                raise err("Complete internal approval before delivery.")
            missing = [e["label"] for e in p["evidence_rules"] if e.get("required") and not ev.get(e["id"])]
            if missing and (not mgr or len(note) < 10):
                raise err("Missing evidence: " + ", ".join(missing) + ". A manager may record an evidence-only exception with a reason.")
            if missing:
                p["evidence_exception"] = {"missing": missing, "reason": note, "by": me, "at": iso_now()}
            p["state"] = "completed"
            p["completed_at"] = iso_now()
            for s in p["steps"]:
                if s["kind"] == "finish":
                    s["status"] = "done"
                    s["completed_at"] = iso_now()
            d["published_at"] = ev.get("actual_date") or store.today()
            row = {"status": "published", "visible": 1}
    else:
        raise err("Unknown delivery action.")
    return save(r, d, a, row, note)


def guard(row: dict, old: dict | None) -> None:
    if not old or not old["data"].get("delivery"):
        return
    if row["status"] == "internal_review" and not production_done(old):
        raise err("Complete production steps before internal review.")
    if row["status"] == "published" and old["status"] != "published":
        raise err("Use Complete delivery to validate evidence and approval.")
    if row["status"] in ("in_progress", "internal_review") and not old["data"]["delivery"].get("released_at"):
        raise err("Plan and release this deliverable first.")
    if row.get("due_date") != old["due_date"] or row.get("assigned_to") != old["assigned_to"]:
        raise err("Use Plan dates & people to preview schedule changes.")


def sync_review(r: dict) -> dict:
    if r["type"] != "task" or not r["data"].get("delivery"):
        return r
    d = copy.deepcopy(r["data"])
    for s in d["delivery"].get("steps") or []:
        if s["kind"] == "internal_review":
            s["status"] = "done" if r["status"] in ("internal_approved", "client_review", "approved", "published") else (
                "in_progress" if r["status"] == "internal_review" else "waiting")
        if s["kind"] == "client_review":
            s["status"] = "done" if r["status"] in ("approved", "published") else ("in_progress" if r["status"] == "client_review" else "waiting")
    try:
        return store.update(r["id"], r["version"], {"data": d})
    except ApiError:
        return r


def file_for_task(fid: int, task_id: int) -> dict | None:
    return db.one("SELECT id,task_id,mime,name FROM files WHERE id=? AND task_id=?", (fid, task_id))


def upload(rid: int, filename: str, content: bytes) -> dict:
    from .images import validate_image
    r = task(rid)
    if not r or (not policy.manager() and r["assigned_to"] != uid() and not assigned(r)):
        raise denied()
    if r["status"] in ("published", "archived"):
        raise err("Completed evidence is locked.")
    if not content or len(content) > 5 * 1024 * 1024:
        raise err("Upload a screenshot up to 5 MB.")
    mime = validate_image(content, 10000)
    if not mime:
        raise err("Use a JPEG, PNG or WebP screenshot, up to 10,000 pixels per side.")
    name = re.sub(r"[^A-Za-z0-9._-]", "-", filename or "screenshot")[:200] or "screenshot"
    fid = db.insert("files", {"task_id": r["id"], "name": name, "mime": mime, "bytes": content,
                              "created_by": uid(), "created_at": gmnow()})
    store.audit("evidence.uploaded", r["id"], {"file_id": fid})
    return {"id": fid, "name": name}


def file(fid: int) -> dict:
    f = db.one("SELECT * FROM files WHERE id=?", (fid,))
    if not f:
        raise err("Screenshot not found.", 404)
    t = store.get(f["task_id"])
    allowed = not policy.client() and policy.read(t)
    if policy.client():
        for report in store.records("report"):
            if report["status"] != "published" or not policy.read(report):
                continue
            for line in (report["data"].get("snapshot") or {}).get("deliverables") or []:
                if to_int((line.get("evidence") or {}).get("screenshot")) == f["id"]:
                    allowed = True
    if not allowed:
        raise denied()
    return f


def report_preview(b: dict) -> dict:
    cid = absint(b.get("client_id"))
    c = store.get(cid)
    if not policy.manager() and not can("onespace_finance"):
        raise denied()
    if not c or c["type"] != "client":
        raise err("Choose a client first.")
    start = valid_date(b.get("period_start"))
    end = valid_date(b.get("period_end"))
    if not start or not end or start > end:
        raise err("Choose valid report dates.")
    return api_core.snapshot(cid, absint(b.get("project_id")), start, end)


def report_data(cid: int, pid: int, start: str, end: str) -> dict:
    lines = []
    committed = done = carry = extras = planned = approved = 0
    for r in store.records("task"):
        if r["client_id"] != cid or (pid and r["project_id"] != pid) or r["status"] == "archived":
            continue
        d = r["data"]
        month = d.get("service_month") or (r["due_date"] or "")[:7]
        actual = d.get("published_at") or ""
        inplan = start[:7] <= month <= end[:7] if month else False
        finished = r["status"] == "published" and bool(actual) and start <= actual <= end
        pending_carry = bool(month) and month < start[:7] and r["status"] != "published"
        if not inplan and not finished and not pending_carry:
            continue
        is_commit = (d.get("work_kind") or "committed") == "committed"
        if inplan:
            planned += 1
            if is_commit:
                committed += 1
            else:
                extras += 1
        if finished:
            done += 1
        if pending_carry:
            carry += 1
        if r["status"] == "approved":
            approved += 1
        p = d.get("delivery") or {}
        evidence = {}
        if r["status"] == "published":
            for k in p.get("report_shared") or []:
                if (p.get("evidence") or {}).get(k):
                    evidence[k] = p["evidence"][k]
        lines.append({"id": r["id"], "code": r["task_code"], "title": r["title"], "deliverable": d.get("deliverable") or "",
                      "status": r["status"], "work_kind": d.get("work_kind") or "committed", "service_month": month,
                      "target_date": r["due_date"], "actual_date": actual, "completed_in_period": bool(finished),
                      "carryover": bool(month) and month < start[:7], "evidence": evidence})
    return {"planned": planned, "committed": committed, "delivered": done, "approved": approved, "additional": extras,
            "carryover_pending": carry, "deliverables": lines,
            "measurement_note": "Commitments use the service month. Delivered counts actual completion within the selected dates, "
                                "including carryovers. Each parent task counts once. Only evidence explicitly included by the owner "
                                "is shared. Campaign metrics use fully contained measurement periods, entered or imported separately."}
