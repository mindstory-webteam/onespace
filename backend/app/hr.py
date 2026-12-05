"""HR module, phase 1: roles, attendance (punch in/out) and leave.

Roles shown in the apps are derived from the existing role list:
  owner or onespace_admin -> "admin"   (Main Admin)
  onespace_hr             -> "hr"      (HR)
  onespace_manager        -> "head"    (Team Head)
  anything else (agency)  -> "member"  (Team Member)
  onespace_client         -> "client"  (client portal, unchanged)
Finance stays an add-on (onespace_finance) on top of any agency role.

Times are stored in UTC (ISO 8601) and every date is the agency's local date (settings timezone,
Asia/Kolkata by default). The apps display times in that timezone.
"""
import datetime as dt

from . import db, policy, security, store
from .security import can, uid
from .util import absint, denied, err, text, textarea, valid_date

DEFAULT_TYPES = [
    # code, name, yearly quota, carry forward, unlimited, deduct
    ("CL", "Casual leave", 12, 0, 0, 1),
    ("SL", "Sick leave", 12, 0, 0, 1),
    ("LOP", "Loss of pay", 0, 0, 1, 1),
    ("WH", "Work from home", 24, 0, 0, 1),
    ("WO", "Week off", 0, 0, 1, 0),
    ("CO", "Comp-off", 0, 0, 0, 1),
]
DEFAULT_RULES = {"day_start": "09:30", "late_grace": 15, "working_days": [0, 1, 2, 3, 4, 5],  # Mon–Sat
                 "leave_chain": "head_hr", "balance_exempt": ["LOP", "WH"], "co_expiry_days": 60, "skip_holidays": True,
                 # 0.8 attendance requests
                 "day_end": "18:30", "required_minutes": 480, "late_early_limit": 3, "regularize_limit": 3, "regularize_days": 30,
                 "break_limit_minutes": 240, "ot_min_minutes": 30}


# ---- roles and scope --------------------------------------------------------------------

def role_key(u: dict | None) -> str:
    if not u:
        return ""
    roles = u.get("roles") or []
    if "onespace_client" in roles:
        return "client"
    if u.get("is_owner") or "onespace_admin" in roles:
        return "admin"
    if "onespace_hr" in roles:
        return "hr"
    if "onespace_manager" in roles:
        return "head"
    return "member"


def me() -> dict:
    return security.current_user() or {}


def is_hr() -> bool:
    """HR or Main Admin: sees everyone and configures HR."""
    return not policy.client() and can("onespace_hr")


def agency_users() -> list[dict]:
    return [u for u in security.all_users() if policy.eligible(u["id"])]


def reports_of(head_id: int) -> list[int]:
    return [int(u["id"]) for u in agency_users() if int(u.get("reports_to") or 0) == head_id and int(u["id"]) != head_id]


def scope_ids() -> list[int]:
    """Whose HR data the current person may see: everyone (HR/Admin), self + direct reports
    (Team Head), or only themselves."""
    if policy.client():
        return []
    if is_hr():
        return [int(u["id"]) for u in agency_users()]
    ids = [uid()]
    if role_key(me()) == "head":
        ids += reports_of(uid())
    return ids


def require_agency() -> None:
    if policy.client() or not policy.eligible(uid()):
        raise denied()


def require_hr() -> None:
    if not is_hr():
        raise denied()


def name_of(user_id: int) -> str:
    u = security.get_user(user_id)
    return u["name"] if u else "HR"


# ---- time helpers -----------------------------------------------------------------------

def utc_now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0)


def iso(t: dt.datetime) -> str:
    return t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse(ts: str) -> dt.datetime:
    return dt.datetime.strptime(ts, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)


def local_date(t: dt.datetime) -> str:
    return t.astimezone(store.tz()).strftime("%Y-%m-%d")


def local_hm(ts: str | None) -> str:
    return parse(ts).astimezone(store.tz()).strftime("%H:%M") if ts else ""


def rules() -> dict:
    r = dict(DEFAULT_RULES)
    r.update(store.settings().get("hr") or {})
    return r


# ---- attendance -------------------------------------------------------------------------

def _logs(employee_id: int, day: str) -> list[dict]:
    return db.q("SELECT * FROM attendance_logs WHERE employee_id=? AND work_date=? ORDER BY timestamp, id", (employee_id, day))


def _minutes(logs: list[dict], until: dt.datetime | None = None) -> int:
    total, start = 0, None
    for log in logs:
        if log["type"] == "in":
            start = parse(log["timestamp"])
        elif start:
            total += int((parse(log["timestamp"]) - start).total_seconds() // 60)
            start = None
    if start and until:
        total += int((until - start).total_seconds() // 60)
    return max(0, total)


def _late(first_in: str | None) -> bool:
    if not first_in:
        return False
    r = rules()
    hh, mm = (int(x) for x in str(r["day_start"]).split(":"))
    limit = hh * 60 + mm + int(r.get("late_grace") or 0)
    t = parse(first_in).astimezone(store.tz())
    return t.hour * 60 + t.minute > limit


def recompute(employee_id: int, day: str) -> dict:
    logs = _logs(employee_id, day)
    ins = [x["timestamp"] for x in logs if x["type"] == "in"]
    outs = [x["timestamp"] for x in logs if x["type"] == "out"]
    first_in, last_out = (ins[0] if ins else None), (outs[-1] if outs else None)
    status = "late" if _late(first_in) else "present"
    db.run("INSERT INTO attendance_daily (employee_id,date,first_in,last_out,total_minutes,status) VALUES (?,?,?,?,?,?) "
           "ON CONFLICT(employee_id,date) DO UPDATE SET first_in=excluded.first_in,last_out=excluded.last_out,"
           "total_minutes=excluded.total_minutes,status=excluded.status",
           (employee_id, day, first_in, last_out, _minutes(logs), status))
    return db.one("SELECT * FROM attendance_daily WHERE employee_id=? AND date=?", (employee_id, day))


def punch(b: dict) -> dict:
    require_agency()
    kind = b.get("type")
    if kind not in ("in", "out"):
        raise err("Choose punch in or punch out.")
    lat, lng = b.get("lat"), b.get("lng")
    try:
        lat = None if lat in (None, "") else float(lat)
        lng = None if lng in (None, "") else float(lng)
    except (TypeError, ValueError):
        raise err("Location must be numbers.") from None
    if (lat is not None and not -90 <= lat <= 90) or (lng is not None and not -180 <= lng <= 180):
        raise err("Location is out of range.")
    source = b.get("source") if b.get("source") in ("web", "mobile") else "web"
    now = utc_now()
    day = local_date(now)
    logs = _logs(uid(), day)
    is_in = bool(logs) and logs[-1]["type"] == "in"
    if kind == "in" and is_in:
        raise err("You are already punched in. Punch out first.", 409)
    if kind == "out" and not is_in:
        raise err("You are not punched in.", 409)
    db.insert("attendance_logs", {"employee_id": uid(), "type": kind, "timestamp": iso(now), "work_date": day,
                                  "lat": lat, "lng": lng, "source": source})
    recompute(uid(), day)
    store.audit("attendance.punch_" + kind, 0, {"date": day, "source": source, "location": lat is not None})
    return today_view()


def _on_leave(employee_id: int, day: str) -> dict | None:
    return db.one("SELECT code,type FROM leave_requests WHERE employee_id=? AND status='approved' AND from_date<=? AND to_date>=?",
                  (employee_id, day, day))


def person_day(u: dict, day: str, now: dt.datetime | None = None) -> dict:
    logs = _logs(u["id"], day)
    daily = db.one("SELECT * FROM attendance_daily WHERE employee_id=? AND date=?", (u["id"], day))
    leave = _on_leave(u["id"], day)
    open_in = logs[-1]["timestamp"] if logs and logs[-1]["type"] == "in" else None
    if leave and not logs:
        status = "on_leave"
    elif not logs:
        status = "not_in"
    else:
        status = daily["status"] if daily else "present"
        if status == "late":
            from . import attplus  # an approved late-in request means not late
            if attplus.excused_late(u["id"], day):
                status = "present"
    return {
        "employee_id": u["id"], "name": u["name"], "team": u.get("team") or "", "date": day, "status": status,
        "leave": leave, "first_in": daily["first_in"] if daily else None, "last_out": daily["last_out"] if daily else None,
        "first_in_local": local_hm(daily["first_in"]) if daily else "", "last_out_local": local_hm(daily["last_out"]) if daily and not open_in else "",
        "total_minutes": _minutes(logs, now), "punched_in": bool(open_in), "open_since": open_in,
        "logs": [{"type": x["type"], "timestamp": x["timestamp"], "local": local_hm(x["timestamp"]), "source": x["source"],
                  "has_location": x["lat"] is not None} for x in logs],
    }


def today_view() -> dict:
    require_agency()
    now = utc_now()
    day = local_date(now)
    people = [u for u in agency_users() if u["id"] in scope_ids()]
    rows = [person_day(u, day, now) for u in people]
    mine = next((r for r in rows if r["employee_id"] == uid()), None) or person_day(me(), day, now)
    others = [r for r in rows if r["employee_id"] != uid()]
    counts = {k: sum(1 for r in rows if r["status"] == k) for k in ("present", "late", "on_leave", "not_in")}
    counts["present"] += counts["late"]
    return {"date": day, "timezone": str(store.tz()), "server_time": iso(now), "me": mine, "team": others, "counts": counts,
            "rules": rules(), "scope": "all" if is_hr() else ("team" if len(rows) > 1 else "self")}


def attendance_day(day: str = "") -> dict:
    require_agency()
    day = valid_date(day) if day else store.today()
    if not day:
        raise err("Use a YYYY-MM-DD date.")
    now = utc_now() if day == store.today() else None
    rows = [person_day(u, day, now) for u in agency_users() if u["id"] in scope_ids()]
    return {"date": day, "rows": rows}


# ---- leave ------------------------------------------------------------------------------

def ensure_types() -> None:
    have = {r["code"] for r in db.q("SELECT code FROM leave_types")}
    for code, name, quota, cf, unlimited, deduct in DEFAULT_TYPES:
        if not have or (code == "CO" and "CO" not in have):  # Comp-off arrived in 0.7: add it to existing lists too
            db.insert("leave_types", {"code": code, "name": name, "yearly_quota": quota, "carry_forward": cf,
                                      "unlimited": unlimited, "deduct": deduct, "active": 1})


def types(include_inactive: bool = False) -> list[dict]:
    ensure_types()
    rows = db.q("SELECT * FROM leave_types ORDER BY rowid")
    return rows if include_inactive else [r for r in rows if r["active"]]


def leave_type(code: str) -> dict | None:
    ensure_types()
    return db.one("SELECT * FROM leave_types WHERE code=?", (code,))


def balance_row(employee_id: int, code: str, year: int) -> dict:
    row = db.one("SELECT * FROM leave_balances WHERE employee_id=? AND leave_type=? AND year=?", (employee_id, code, year))
    if row:
        return row
    t = leave_type(code)
    opening = float(t["yearly_quota"] or 0) if t else 0.0
    if t and t["carry_forward"]:
        prev = db.one("SELECT balance FROM leave_balances WHERE employee_id=? AND leave_type=? AND year=?", (employee_id, code, year - 1))
        opening += float(prev["balance"]) if prev else 0.0
    db.insert("leave_balances", {"employee_id": employee_id, "leave_type": code, "year": year, "balance": opening, "availed": 0})
    return db.one("SELECT * FROM leave_balances WHERE employee_id=? AND leave_type=? AND year=?", (employee_id, code, year))


def _pending_days(employee_id: int, code: str, year: int, skip_id: int = 0) -> float:
    return float(db.val("SELECT COALESCE(SUM(days),0) FROM leave_requests WHERE employee_id=? AND type=? AND kind='leave' AND status='pending' "
                        "AND substr(from_date,1,4)=? AND id<>?", (employee_id, code, str(year), skip_id)) or 0)


def balances(employee_id: int, year: int) -> list[dict]:
    out = []
    for t in types():
        b = balance_row(employee_id, t["code"], year)
        bal = None if t["unlimited"] else b["balance"]
        extra = {}
        if t["code"] == "CO":
            co = co_status(employee_id)
            bal, extra = co["available"], {"next_expiry": co["next_expiry"]}
        out.append({"code": t["code"], "name": t["name"], "quota": t["yearly_quota"], "unlimited": bool(t["unlimited"]),
                    "deduct": bool(t["deduct"]), "balance": bal, "availed": b["availed"], "exempt": _balance_exempt(t["code"]),
                    "pending": _pending_days(employee_id, t["code"], year), **extra})
    return out


def balance_view(employee_id=0, year=0) -> dict:
    require_agency()
    employee_id = absint(employee_id) or uid()
    if employee_id not in scope_ids():
        raise denied()
    year = absint(year) or int(store.today()[:4])
    return {"employee_id": employee_id, "name": name_of(employee_id), "year": year, "balances": balances(employee_id, year)}


def holiday_dates(employee_id: int = 0) -> set[str]:
    """Days off for everyone (national and company holidays) plus this person's optional picks."""
    days = {r["date"] for r in db.q("SELECT date FROM holidays WHERE kind IN ('national','company')")}
    if employee_id:
        days |= {r["date"] for r in db.q("SELECT h.date FROM holidays h JOIN holiday_picks p ON p.holiday_id=h.id WHERE p.employee_id=?", (employee_id,))}
    return days


def working_days(start: str, end: str, employee_id: int = 0) -> float:
    d0, d1 = dt.date.fromisoformat(start), dt.date.fromisoformat(end)
    allowed = {int(x) for x in rules().get("working_days") or []}
    off = holiday_dates(employee_id) if rules().get("skip_holidays", True) else set()
    n, d = 0, d0
    while d <= d1:
        if d.weekday() in allowed and d.isoformat() not in off:
            n += 1
        d += dt.timedelta(days=1)
    return float(n)


def approver_for(employee_id: int) -> int:
    """The reporting manager, or 0 (= HR / Main Admin) when none is set."""
    u = security.get_user(employee_id)
    boss = int((u or {}).get("reports_to") or 0)
    return boss if boss and boss != employee_id and policy.eligible(boss) else 0


def chain_for(employee_id: int) -> list[int]:
    """Approvers in order: the Team Head (reporting manager), then HR (0 = any HR / Main Admin).
    With no manager it is HR alone; with `leave_chain` set to "head" in the HR rules, the manager alone."""
    boss = approver_for(employee_id)
    if not boss:
        return [0]
    if rules().get("leave_chain") == "head":
        return [boss]
    return [boss, 0]


CO_EXPIRY_DEFAULT = 60


def _code(prefix: str, rid: int) -> str:
    return f"{prefix}-{rid:07d}"


def _create_request(row: dict, prefix: str = "LV") -> dict:
    """Insert a request with its approval chain; returns the stored row."""
    chain = chain_for(row["employee_id"])
    rid = db.insert("leave_requests", {"code": f"{prefix}-PENDING-{utc_now().timestamp()}", "status": "pending",
                                       "approver_id": chain[0], "step": 1, "created_at": iso(utc_now()), **row})
    db.run("UPDATE leave_requests SET code=? WHERE id=?", (_code(prefix, rid), rid))
    for i, who in enumerate(chain, start=1):
        db.insert("leave_approvals", {"request_id": rid, "step": i, "approver_id": who, "status": "pending" if i == 1 else "waiting"})
    return db.one("SELECT * FROM leave_requests WHERE id=?", (rid,))


def _approvals(r: dict) -> list[dict]:
    """The approval steps; requests from before 0.7 get theirs written from the old single-approver fields."""
    rows = db.q("SELECT * FROM leave_approvals WHERE request_id=? ORDER BY step", (r["id"],))
    if rows:
        return rows
    st = {"pending": "pending", "approved": "approved", "rejected": "rejected"}.get(r["status"], "skipped")
    db.insert("leave_approvals", {"request_id": r["id"], "step": 1, "approver_id": r["approver_id"], "status": st,
                                  "remark": r.get("note") or "", "decided_by": r.get("decided_by") or 0, "decided_at": r.get("decided_at") or ""})
    return db.q("SELECT * FROM leave_approvals WHERE request_id=? ORDER BY step", (r["id"],))


def _count_days(start: str, end: str, day_type: str, employee_id: int) -> float:
    if day_type == "half":
        if start != end:
            raise err("Half day is only for a single date (From and To the same).")
        return 0.5 if working_days(start, end, employee_id) else 0.0
    return working_days(start, end, employee_id)


def _balance_exempt(code: str) -> bool:
    return code in (rules().get("balance_exempt") or ["LOP", "WH"])


def co_status(employee_id: int, today: str = "") -> dict:
    """Comp-off: credits come from approved comp-off requests and expire after N days; CO leave uses
    the oldest credits first. Returns available days and the next expiry."""
    today = today or store.today()
    days_valid = int(rules().get("co_expiry_days") or CO_EXPIRY_DEFAULT)
    credits = []
    for r in db.q("SELECT days, from_date FROM leave_requests WHERE employee_id=? AND kind='compoff' AND status='approved' ORDER BY from_date",
                  (employee_id,)):
        exp = (dt.date.fromisoformat(r["from_date"]) + dt.timedelta(days=days_valid)).isoformat()
        credits.append([float(r["days"]), exp])
    used = float(db.val("SELECT COALESCE(SUM(days),0) FROM leave_requests WHERE employee_id=? AND kind='leave' AND type='CO' AND status='approved'",
                        (employee_id,)) or 0)
    for c in credits:
        take = min(c[0], used)
        c[0] -= take
        used -= take
    live = [c for c in credits if c[0] > 0 and c[1] >= today]
    return {"available": sum(c[0] for c in live), "next_expiry": min((c[1] for c in live), default=""), "expiry_days": days_valid,
            "earned": sum(float(r["days"]) for r in db.q("SELECT days FROM leave_requests WHERE employee_id=? AND kind='compoff' AND status='approved'", (employee_id,))),
            "used": float(db.val("SELECT COALESCE(SUM(days),0) FROM leave_requests WHERE employee_id=? AND kind='leave' AND type='CO' AND status='approved'", (employee_id,)) or 0)}


def _available(employee_id: int, code: str, year: int, skip_id: int = 0) -> float:
    if code == "CO":
        return co_status(employee_id)["available"] - _pending_days(employee_id, code, year, skip_id)
    return balance_row(employee_id, code, year)["balance"] - _pending_days(employee_id, code, year, skip_id)


def apply(b: dict) -> dict:
    require_agency()
    code = str(b.get("type") or "").upper()
    t = leave_type(code)
    if not t or not t["active"]:
        raise err("Choose a leave type.")
    start, end = valid_date(b.get("from")), valid_date(b.get("to") or b.get("from"))
    if not start or not end:
        raise err("Choose the from and to dates.")
    if end < start:
        raise err("The To date cannot be before the From date.")
    if start[:4] != end[:4]:
        raise err("Split leave that crosses into a new year into two requests.")
    day_type = "half" if b.get("day_type") == "half" else "full"
    me_id = uid()
    days = _count_days(start, end, day_type, me_id)
    if days <= 0:
        raise err("Those dates have no working days (weekly offs and holidays are skipped).")
    reason = textarea(b.get("reason"))
    if not reason:
        raise err("Add a reason.")
    phone, address = "", ""
    if b.get("new_contact"):
        phone, address = text(b.get("contact_phone"))[:30], textarea(b.get("contact_address"))[:500]
        if not phone:
            raise err("Add the contact number, or untick “Enter new contact details”.")
    clash = db.one("SELECT code FROM leave_requests WHERE employee_id=? AND kind='leave' AND status IN ('pending','approved') "
                   "AND from_date<=? AND to_date>=?", (me_id, end, start))
    if clash:
        raise err(f"These dates overlap {clash['code']}. Cancel or change that request first.", 409)
    year = int(start[:4])
    if t["deduct"] and not t["unlimited"] and not _balance_exempt(code):
        available = _available(me_id, code, year)
        if days > available:
            raise err(f"Not enough {code} balance: {available:g} day(s) available after pending requests. "
                      "Use LOP for the extra days.", 422)
    r = _create_request({"employee_id": me_id, "type": code, "kind": "leave", "from_date": start, "to_date": end, "days": days,
                         "day_type": day_type, "reason": reason, "contact_phone": phone, "contact_address": address})
    store.audit("leave.applied", 0, {"leave": r["code"], "type": code, "from": start, "to": end, "days": days, "day_type": day_type})
    return request_out(r)


def days_preview(start: str, end: str, day_type: str = "full") -> dict:
    """How many leave days a date range counts for the signed-in person (week offs and holidays skipped)."""
    require_agency()
    start, end = valid_date(start), valid_date(end)
    if not start or not end or end < start:
        raise err("Choose the from and to dates.")
    if (dt.date.fromisoformat(end) - dt.date.fromisoformat(start)).days > 366:
        raise err("Choose a shorter range.")
    return {"days": _count_days(start, end, "half" if day_type == "half" else "full", uid())}


def compoff_apply(b: dict) -> dict:
    """Ask for comp-off for a week off or holiday you worked. Approved → CO days you can take later."""
    require_agency()
    day = valid_date(b.get("date") or b.get("from"))
    if not day:
        raise err("Choose the day you worked.")
    if day > store.today():
        raise err("Comp-off is for a day you have already worked.")
    me_id = uid()
    if working_days(day, day, me_id):
        raise err("That is a working day. Comp-off is for a week off or holiday you worked.")
    reason = textarea(b.get("reason"))
    if not reason:
        raise err("Add a reason.")
    day_type = "half" if b.get("day_type") == "half" else "full"
    if db.one("SELECT id FROM leave_requests WHERE employee_id=? AND kind='compoff' AND from_date=? AND status IN ('pending','approved')", (me_id, day)):
        raise err("You already asked for comp-off for that day.", 409)
    r = _create_request({"employee_id": me_id, "type": "CO", "kind": "compoff", "from_date": day, "to_date": day,
                         "days": 0.5 if day_type == "half" else 1.0, "day_type": day_type, "reason": reason}, prefix="CO")
    store.audit("leave.compoff_requested", 0, {"request": r["code"], "date": day})
    return request_out(r)


def cancel_request(rid: int, b: dict) -> dict:
    """Ask to cancel your own approved leave. Goes through the same approvers; approval returns the days."""
    require_agency()
    p = db.one("SELECT * FROM leave_requests WHERE id=?", (absint(rid),))
    if not p or p["employee_id"] != uid():
        raise err("Leave request not found.", 404)
    if p["kind"] != "leave" or p["status"] != "approved":
        raise err("Only approved leave can be cancelled this way.")
    if p["to_date"] < store.today():
        raise err("That leave is already over.")
    if db.one("SELECT id FROM leave_requests WHERE parent_id=? AND kind='cancel' AND status='pending'", (p["id"],)):
        raise err("A cancellation for this leave is already waiting for approval.", 409)
    r = _create_request({"employee_id": p["employee_id"], "type": p["type"], "kind": "cancel", "parent_id": p["id"],
                         "from_date": p["from_date"], "to_date": p["to_date"], "days": p["days"], "day_type": p["day_type"],
                         "reason": textarea(b.get("reason")) or f"Cancel {p['code']}"})
    store.audit("leave.cancel_requested", 0, {"request": r["code"], "leave": p["code"]})
    return request_out(r)


def _current(r: dict) -> dict | None:
    return next((a for a in _approvals(r) if a["status"] == "pending"), None)


def can_decide(r: dict) -> bool:
    if r["status"] != "pending" or r["employee_id"] == uid() or policy.client():
        return False
    a = _current(r)
    if not a:
        return False
    if a["approver_id"] and a["approver_id"] == uid():
        return True
    return is_hr()  # HR / Main Admin decide the HR step, and can step in for any step


def request_out(r: dict) -> dict:
    out = dict(r)
    out["employee_name"] = name_of(r["employee_id"])
    steps = _approvals(r)
    cur = next((a for a in steps if a["status"] == "pending"), None)
    who = cur["approver_id"] if cur else r["approver_id"]
    out["approver_name"] = name_of(who) if who else "HR"
    out["steps"], out["step_now"] = len(steps), (cur["step"] if cur else len(steps))
    out["can_decide"] = can_decide(r)
    out["mine"] = r["employee_id"] == uid()
    out["can_delete"] = out["mine"] and r["status"] == "pending"
    out["cancel_pending"] = bool(r["kind"] == "leave" and db.one(
        "SELECT id FROM leave_requests WHERE parent_id=? AND kind='cancel' AND status='pending'", (r["id"],)))
    out["can_request_cancel"] = (out["mine"] and r["kind"] == "leave" and r["status"] == "approved"
                                 and r["to_date"] >= store.today() and not out["cancel_pending"])
    if r["parent_id"]:
        par = db.one("SELECT code FROM leave_requests WHERE id=?", (r["parent_id"],))
        out["parent_code"] = par["code"] if par else ""
    return out


def _initials(name: str) -> str:
    parts = [p for p in (name or "").split() if p]
    return ("".join(p[0] for p in parts[:2]) or "?").upper()


def request_detail(rid: int) -> dict:
    require_agency()
    r = db.one("SELECT * FROM leave_requests WHERE id=?", (absint(rid),))
    if not r or not _visible(r):
        raise err("Leave request not found.", 404)
    out = request_out(r)
    timeline = []
    for a in _approvals(r):
        if a["approver_id"]:
            name = name_of(a["approver_id"])
            by = name_of(a["decided_by"]) if a["decided_by"] and a["decided_by"] != a["approver_id"] else ""
        else:  # the HR step: show who decided it, else the team
            name, by = (name_of(a["decided_by"]) if a["decided_by"] else "HR team"), ""
        timeline.append({"step": a["step"], "approver_id": a["approver_id"], "name": name, "initials": _initials(name) if (a["approver_id"] or a["decided_by"]) else "HR",
                         "role": "HR" if not a["approver_id"] else ("Team Head" if a["step"] == 1 and len(_approvals(r)) > 1 else "Approver"),
                         "status": a["status"], "remark": a["remark"], "decided_at": a["decided_at"], "decided_by_name": by})
    out["timeline"] = timeline
    out["type_name"] = (leave_type(r["type"]) or {}).get("name", r["type"])
    return out


def _visible(r: dict) -> bool:
    me = uid()
    if r["employee_id"] in scope_ids():
        return True
    return any(a["approver_id"] == me or a["decided_by"] == me for a in _approvals(r)) or (is_hr())


def requests(status: str = "", scope: str = "", kind: str = "", page: int = 0, per_page: int = 0) -> dict:
    require_agency()
    rows = db.q("SELECT * FROM leave_requests ORDER BY id DESC")
    if scope == "mine":
        rows = [r for r in rows if r["employee_id"] == uid()]
    else:
        rows = [r for r in rows if _visible(r)]
    if kind in ("leave", "cancel", "compoff"):
        rows = [r for r in rows if r["kind"] == kind]
    counts = {s: sum(1 for r in rows if r["status"] == s) for s in ("pending", "approved", "rejected", "cancelled")}
    if status:
        rows = [r for r in rows if r["status"] == status]
    total = len(rows)
    page, per_page = absint(page) or 1, min(absint(per_page), 100)
    if per_page:
        rows = rows[(page - 1) * per_page: page * per_page]
    return {"requests": [request_out(r) for r in rows], "counts": counts, "waiting_for_me": waiting_count(),
            "page": page, "per_page": per_page, "total": total, "has_more": bool(per_page and page * per_page < total)}


def approvals_view() -> dict:
    require_agency()
    rows = [r for r in db.q("SELECT * FROM leave_requests WHERE status='pending' ORDER BY id") if can_decide(r)]
    me = uid()
    month = store.today()[:7]
    done = db.val("SELECT COUNT(*) FROM leave_approvals WHERE decided_by=? AND substr(decided_at,1,7)=?", (me, month)) or 0
    return {"requests": [request_out(r) for r in rows], "waiting": len(rows), "done_this_month": done}


def waiting_count() -> int:
    if policy.client():
        return 0
    return sum(1 for r in db.q("SELECT * FROM leave_requests WHERE status='pending'") if can_decide(r))


def _finalise(r: dict) -> None:
    """Last approval: apply the effect of the request."""
    year = int(r["from_date"][:4])
    if r["kind"] == "leave":
        t = leave_type(r["type"]) or {"deduct": 1, "unlimited": 0}
        bal = balance_row(r["employee_id"], r["type"], year)
        counted = t["deduct"] and not t["unlimited"] and r["type"] != "CO"
        if counted and not _balance_exempt(r["type"]) and r["days"] > bal["balance"]:
            raise err("The balance is no longer enough for this request.", 409)
        if r["type"] == "CO" and r["days"] > co_status(r["employee_id"])["available"]:
            raise err("The comp-off balance is no longer enough for this request.", 409)
        new_balance = bal["balance"] - r["days"] if counted else bal["balance"]
        db.run("UPDATE leave_balances SET balance=?, availed=availed+? WHERE employee_id=? AND leave_type=? AND year=?",
               (new_balance, r["days"], r["employee_id"], r["type"], year))
    elif r["kind"] == "cancel":
        p = db.one("SELECT * FROM leave_requests WHERE id=?", (r["parent_id"],))
        if p and p["status"] == "approved":
            t = leave_type(p["type"]) or {"deduct": 1, "unlimited": 0}
            counted = t["deduct"] and not t["unlimited"] and p["type"] != "CO"
            db.run("UPDATE leave_balances SET balance=balance+?, availed=MAX(availed-?,0) WHERE employee_id=? AND leave_type=? AND year=?",
                   (p["days"] if counted else 0, p["days"], p["employee_id"], p["type"], year))
            db.run("UPDATE leave_requests SET status='cancelled', decided_by=?, decided_at=?, note=? WHERE id=?",
                   (uid(), iso(utc_now()), "Cancelled by " + r["code"], p["id"]))
    # compoff: nothing to write; co_status() counts approved comp-off requests as credits


def decide(rid: int, b: dict) -> dict:
    require_agency()
    r = db.one("SELECT * FROM leave_requests WHERE id=?", (absint(rid),))
    if not r:
        raise err("Leave request not found.", 404)
    action = b.get("action")
    note = textarea(b.get("note") or b.get("remark"))
    if action in ("cancel", "delete"):
        if r["employee_id"] != uid() or r["status"] != "pending":
            raise err("Only your own pending request can be withdrawn.")
        if action == "delete":
            db.run("DELETE FROM leave_approvals WHERE request_id=?", (r["id"],))
            db.run("DELETE FROM leave_requests WHERE id=?", (r["id"],))
            store.audit("leave.deleted", 0, {"leave": r["code"], "type": r["type"], "from": r["from_date"], "to": r["to_date"]})
            return {"deleted": True, "code": r["code"]}
        db.run("UPDATE leave_requests SET status='cancelled', decided_by=?, decided_at=? WHERE id=?", (uid(), iso(utc_now()), r["id"]))
        db.run("UPDATE leave_approvals SET status='skipped' WHERE request_id=? AND status IN ('pending','waiting')", (r["id"],))
        store.audit("leave.cancelled", 0, {"leave": r["code"]})
        return request_out(db.one("SELECT * FROM leave_requests WHERE id=?", (r["id"],)))
    if action not in ("approve", "reject"):
        raise err("Choose approve or reject.")
    if not can_decide(r):
        raise denied()
    cur = _current(r)
    now = iso(utc_now())
    if action == "reject":
        db.run("UPDATE leave_approvals SET status='rejected', remark=?, decided_by=?, decided_at=? WHERE id=?", (note, uid(), now, cur["id"]))
        db.run("UPDATE leave_approvals SET status='skipped' WHERE request_id=? AND status='waiting'", (r["id"],))
        db.run("UPDATE leave_requests SET status='rejected', decided_by=?, decided_at=?, note=? WHERE id=?", (uid(), now, note, r["id"]))
        store.audit("leave.rejected", 0, {"leave": r["code"], "employee_id": r["employee_id"], "type": r["type"], "kind": r["kind"],
                                          "days": r["days"], "step": cur["step"], "note": note})
        return request_out(db.one("SELECT * FROM leave_requests WHERE id=?", (r["id"],)))
    nxt = db.one("SELECT * FROM leave_approvals WHERE request_id=? AND step>? ORDER BY step LIMIT 1", (r["id"], cur["step"]))
    if not nxt:
        _finalise(r)  # raises before anything is written when the balance is short
    db.run("UPDATE leave_approvals SET status='approved', remark=?, decided_by=?, decided_at=? WHERE id=?", (note, uid(), now, cur["id"]))
    if nxt:
        db.run("UPDATE leave_approvals SET status='pending' WHERE id=?", (nxt["id"],))
        db.run("UPDATE leave_requests SET step=?, approver_id=? WHERE id=?", (nxt["step"], nxt["approver_id"], r["id"]))
        store.audit("leave.step_approved", 0, {"leave": r["code"], "step": cur["step"], "next": nxt["approver_id"], "note": note})
    else:
        db.run("UPDATE leave_requests SET status='approved', decided_by=?, decided_at=?, note=? WHERE id=?", (uid(), now, note, r["id"]))
        store.audit("leave.approved", 0, {"leave": r["code"], "employee_id": r["employee_id"], "type": r["type"], "kind": r["kind"],
                                          "days": r["days"], "note": note})
    return request_out(db.one("SELECT * FROM leave_requests WHERE id=?", (r["id"],)))


def types_view() -> dict:
    require_agency()
    return {"types": types(include_inactive=is_hr()), "can_edit": is_hr(), "rules": rules()}


def type_save(b: dict) -> dict:
    require_hr()
    code = str(b.get("code") or "").upper().strip()
    if not code.isalnum() or not 1 <= len(code) <= 6:
        raise err("Use a short code of letters and numbers, such as CL.")
    name = text(b.get("name"))
    if not name:
        raise err("Name the leave type.")
    try:
        quota = float(b.get("yearly_quota") or 0)
    except (TypeError, ValueError):
        raise err("Yearly quota must be a number.") from None
    if quota < 0 or quota > 366:
        raise err("Yearly quota must be 0–366 days.")
    row = {"name": name, "yearly_quota": quota, "carry_forward": 1 if b.get("carry_forward") else 0,
           "unlimited": 1 if b.get("unlimited") else 0, "deduct": 0 if b.get("deduct") is False else 1,
           "active": 0 if b.get("active") is False else 1}
    old = leave_type(code)
    if old:
        db.run("UPDATE leave_types SET name=?,yearly_quota=?,carry_forward=?,unlimited=?,deduct=?,active=? WHERE code=?",
               (*row.values(), code))
    else:
        db.insert("leave_types", {"code": code, **row})
    store.audit("leave.type_saved", 0, {"code": code, "before": old, "after": row})
    return types_view()


def rules_save(b: dict) -> dict:
    require_hr()
    r = rules()
    if "day_start" in b:
        v = str(b["day_start"])
        try:
            hh, mm = (int(x) for x in v.split(":"))
            assert 0 <= hh < 24 and 0 <= mm < 60
        except Exception:  # noqa: BLE001
            raise err("Day start must look like 09:30.") from None
        r["day_start"] = f"{hh:02d}:{mm:02d}"
    if "late_grace" in b:
        g = absint(b["late_grace"])
        if g > 240:
            raise err("Grace must be 0–240 minutes.")
        r["late_grace"] = g
    if "working_days" in b:
        days = sorted({absint(x) for x in (b["working_days"] or []) if str(x).isdigit() and 0 <= int(x) <= 6})
        if not days:
            raise err("Choose at least one working day.")
        r["working_days"] = days
    if "leave_chain" in b:
        if b["leave_chain"] not in ("head_hr", "head"):
            raise err("Approval chain must be head_hr (Team Head, then HR) or head (Team Head only).")
        r["leave_chain"] = b["leave_chain"]
    if "balance_exempt" in b:
        codes = [str(x).upper() for x in (b["balance_exempt"] or []) if leave_type(str(x).upper())]
        r["balance_exempt"] = codes
    if "co_expiry_days" in b:
        n = absint(b["co_expiry_days"])
        if not 1 <= n <= 365:
            raise err("Comp-off expiry must be 1–365 days.")
        r["co_expiry_days"] = n
    if "skip_holidays" in b:
        r["skip_holidays"] = bool(b["skip_holidays"])
    s = store.settings()
    s["hr"] = r
    db.update_option("onespace_settings", s)
    store.audit("hr.rules_saved", 0, r)
    return {"rules": r}


# ---- overview / bootstrap ---------------------------------------------------------------

def overview() -> dict:
    require_agency()
    att = today_view()
    year = int(store.today()[:4])
    req = requests("pending")
    return {"attendance": att, "balance": balances(uid(), year),
            "waiting": [r for r in req["requests"] if r["can_decide"]], "pending_count": req["counts"]["pending"],
            "my_requests": [request_out(r) for r in db.q("SELECT * FROM leave_requests WHERE employee_id=? ORDER BY id DESC LIMIT 5", (uid(),))]}


def boot_block() -> dict:
    """Small summary added to /api/bootstrap so menus and badges can be drawn without extra calls."""
    if policy.client():
        return {}
    from . import attplus, hrplus
    return {"role": role_key(me()), "leave_waiting": waiting_count(), "att_waiting": attplus.waiting_count(),
            "scope_ids": scope_ids(), "quick": hrplus.badges()}
