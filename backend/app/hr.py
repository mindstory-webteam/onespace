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
]
DEFAULT_RULES = {"day_start": "09:30", "late_grace": 15, "working_days": [0, 1, 2, 3, 4, 5]}  # Mon–Sat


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
    if not db.val("SELECT COUNT(*) FROM leave_types"):
        for code, name, quota, cf, unlimited, deduct in DEFAULT_TYPES:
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
    return float(db.val("SELECT COALESCE(SUM(days),0) FROM leave_requests WHERE employee_id=? AND type=? AND status='pending' "
                        "AND substr(from_date,1,4)=? AND id<>?", (employee_id, code, str(year), skip_id)) or 0)


def balances(employee_id: int, year: int) -> list[dict]:
    out = []
    for t in types():
        b = balance_row(employee_id, t["code"], year)
        out.append({"code": t["code"], "name": t["name"], "quota": t["yearly_quota"], "unlimited": bool(t["unlimited"]),
                    "deduct": bool(t["deduct"]), "balance": None if t["unlimited"] else b["balance"], "availed": b["availed"],
                    "pending": _pending_days(employee_id, t["code"], year)})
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
    off = holiday_dates(employee_id)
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
        raise err("The end date is before the start date.")
    if start[:4] != end[:4]:
        raise err("Split leave that crosses into a new year into two requests.")
    days = working_days(start, end, uid())
    if days <= 0:
        raise err("Those dates have no working days (weekly offs and holidays are skipped).")
    reason = textarea(b.get("reason"))
    me_id = uid()
    clash = db.one("SELECT code FROM leave_requests WHERE employee_id=? AND status IN ('pending','approved') "
                   "AND from_date<=? AND to_date>=?", (me_id, end, start))
    if clash:
        raise err(f"These dates overlap {clash['code']}. Cancel or change that request first.", 409)
    year = int(start[:4])
    if t["deduct"] and not t["unlimited"]:
        available = balance_row(me_id, code, year)["balance"] - _pending_days(me_id, code, year)
        if days > available:
            raise err(f"Not enough {code} balance: {available:g} day(s) available after pending requests. "
                      "Use LOP for the extra days.", 422)
    rid = db.insert("leave_requests", {"code": "LV-PENDING-" + str(utc_now().timestamp()), "employee_id": me_id, "type": code,
                                       "from_date": start, "to_date": end, "days": days, "reason": reason, "status": "pending",
                                       "approver_id": approver_for(me_id), "created_at": iso(utc_now())})
    lv = f"LV-{rid:07d}"
    db.run("UPDATE leave_requests SET code=? WHERE id=?", (lv, rid))
    store.audit("leave.applied", 0, {"leave": lv, "type": code, "from": start, "to": end, "days": days})
    return request_out(db.one("SELECT * FROM leave_requests WHERE id=?", (rid,)))


def can_decide(r: dict) -> bool:
    if r["status"] != "pending" or r["employee_id"] == uid() or policy.client():
        return False
    if r["approver_id"] == uid():
        return True
    return is_hr()  # HR / Main Admin decide requests with no manager, and can step in for any request


def request_out(r: dict) -> dict:
    out = dict(r)
    out["employee_name"] = name_of(r["employee_id"])
    out["approver_name"] = name_of(r["approver_id"]) if r["approver_id"] else "HR"
    out["can_decide"] = can_decide(r)
    out["mine"] = r["employee_id"] == uid()
    return out


def requests(status: str = "", scope: str = "") -> dict:
    require_agency()
    ids = scope_ids()
    if scope == "mine":
        ids = [uid()]
    rows = [r for r in db.q("SELECT * FROM leave_requests ORDER BY id DESC")
            if r["employee_id"] in ids or r["approver_id"] == uid()]
    counts = {s: sum(1 for r in rows if r["status"] == s) for s in ("pending", "approved", "rejected", "cancelled")}
    if status:
        rows = [r for r in rows if r["status"] == status]
    return {"requests": [request_out(r) for r in rows], "counts": counts, "waiting_for_me": waiting_count()}


def waiting_count() -> int:
    if policy.client():
        return 0
    return sum(1 for r in db.q("SELECT * FROM leave_requests WHERE status='pending'") if can_decide(r))


def decide(rid: int, b: dict) -> dict:
    require_agency()
    r = db.one("SELECT * FROM leave_requests WHERE id=?", (absint(rid),))
    if not r:
        raise err("Leave request not found.", 404)
    action = b.get("action")
    note = textarea(b.get("note"))
    if action == "cancel":
        if r["employee_id"] != uid() or r["status"] != "pending":
            raise err("Only your own pending request can be cancelled.")
        db.run("UPDATE leave_requests SET status='cancelled', decided_by=?, decided_at=? WHERE id=?", (uid(), iso(utc_now()), r["id"]))
        store.audit("leave.cancelled", 0, {"leave": r["code"]})
        return request_out(db.one("SELECT * FROM leave_requests WHERE id=?", (r["id"],)))
    if action not in ("approve", "reject"):
        raise err("Choose approve or reject.")
    if not can_decide(r):
        raise denied()
    if action == "reject" and not note:
        raise err("Add a note so the person knows why.")
    if action == "approve":
        t = leave_type(r["type"]) or {"deduct": 1, "unlimited": 0}
        year = int(r["from_date"][:4])
        bal = balance_row(r["employee_id"], r["type"], year)
        if t["deduct"] and not t["unlimited"] and r["days"] > bal["balance"]:
            raise err("The balance is no longer enough for this request.", 409)
        new_balance = bal["balance"] - r["days"] if t["deduct"] and not t["unlimited"] else bal["balance"]
        db.run("UPDATE leave_balances SET balance=?, availed=availed+? WHERE employee_id=? AND leave_type=? AND year=?",
               (new_balance, r["days"], r["employee_id"], r["type"], year))
    status = "approved" if action == "approve" else "rejected"
    db.run("UPDATE leave_requests SET status=?, decided_by=?, decided_at=?, note=? WHERE id=?",
           (status, uid(), iso(utc_now()), note, r["id"]))
    store.audit("leave." + status, 0, {"leave": r["code"], "employee_id": r["employee_id"], "type": r["type"],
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
    from . import hrplus
    return {"role": role_key(me()), "leave_waiting": waiting_count(), "scope_ids": scope_ids(), "quick": hrplus.badges()}
