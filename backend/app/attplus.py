"""Attendance requests and reports (0.8).

Request kinds, each with its own code prefix and the same approval chain as leave (Team Head, then HR):
- late_early (LE-): permission to arrive late and/or leave early; an approved one is not counted as late or short.
- regularize (MIS-): fix missed or wrong punches for a past day; the last approval replaces that day's punches.
- overtime (OT-): time worked after the shift end; approved minutes show in reports (and payroll later).
- break (BP-): hours off within a working day; approved minutes are not counted as shortage.

Shifts: HR defines shifts (S1, S2…) and assigns one per person; people without one use the first shift. The first
shift is created from the attendance rules (day start / day end). All times are local (Asia/Kolkata by default)
HH:MM; timestamps stay UTC in the database.
"""
from __future__ import annotations

import datetime as dt
import json

from . import db, store
from .hr import (chain_for, holiday_dates, iso, is_hr, local_hm, name_of, parse, require_agency, require_hr,
                 rules, scope_ids, uid, utc_now, _logs, _minutes, _on_leave, recompute, agency_users)
from .security import get_user
from .util import absint, denied, err, text, textarea, valid_date

KINDS = {"late_early": "LE", "regularize": "MIS", "overtime": "OT", "break": "BP"}
KIND_LABEL = {"late_early": "Late in / early out", "regularize": "Regularization", "overtime": "Overtime", "break": "Break permission"}


# ---- small helpers ----------------------------------------------------------------------

def hm(v) -> str:
    """Validate HH:MM (24 h) and return it zero-padded, else ''."""
    try:
        h, m = (int(x) for x in str(v or "").strip().split(":")[:2])
    except (TypeError, ValueError):
        return ""
    return f"{h:02d}:{m:02d}" if 0 <= h <= 23 and 0 <= m <= 59 else ""


def to_min(v: str) -> int:
    h, m = (int(x) for x in v.split(":"))
    return h * 60 + m


def fmt_min(n: int) -> str:
    n = int(n or 0)
    return f"{n // 60}:{n % 60:02d}"


def _local_ts(day: str, at: str) -> str:
    """Local date + HH:MM → UTC ISO timestamp."""
    t = dt.datetime.fromisoformat(f"{day}T{at}:00").replace(tzinfo=store.tz())
    return iso(t.astimezone(dt.timezone.utc))


def _local_min(ts: str | None) -> int | None:
    if not ts:
        return None
    t = parse(ts).astimezone(store.tz())
    return t.hour * 60 + t.minute


def _month_bounds(day: str) -> tuple[str, str]:
    d = dt.date.fromisoformat(day)
    first = d.replace(day=1)
    nxt = (first + dt.timedelta(days=32)).replace(day=1)
    return first.isoformat(), (nxt - dt.timedelta(days=1)).isoformat()


# ---- shifts -----------------------------------------------------------------------------

def ensure_shifts() -> None:
    if not db.val("SELECT COUNT(*) FROM shifts"):
        r = rules()
        db.insert("shifts", {"code": "S1", "name": "General", "start_time": hm(r.get("day_start")) or "09:30",
                             "end_time": hm(r.get("day_end")) or "18:30", "active": 1})


def shifts() -> list[dict]:
    ensure_shifts()
    return db.q("SELECT * FROM shifts ORDER BY id")


def shift_for(employee_id: int) -> dict:
    ensure_shifts()
    row = db.one("SELECT s.* FROM employee_shifts e JOIN shifts s ON s.id=e.shift_id WHERE e.employee_id=? AND s.active=1", (employee_id,))
    return row or db.one("SELECT * FROM shifts WHERE active=1 ORDER BY id LIMIT 1") or db.one("SELECT * FROM shifts ORDER BY id LIMIT 1")


def shifts_view() -> dict:
    require_agency()
    people = [u for u in agency_users() if u["id"] in scope_ids()]
    assigned = {r["employee_id"]: r["shift_id"] for r in db.q("SELECT * FROM employee_shifts")}
    default = shift_for(0)["id"]
    return {"shifts": shifts(), "can_edit": is_hr(), "rules": rules(),
            "people": [{"id": u["id"], "name": u["name"], "shift_id": assigned.get(u["id"], default)} for u in people]}


def shift_save(b: dict) -> dict:
    require_hr()
    code, name = text(b.get("code")).upper()[:10], text(b.get("name"))[:60]
    start, end = hm(b.get("start_time")), hm(b.get("end_time"))
    if not code or not start or not end:
        raise err("Add the shift code, start and end time (HH:MM).")
    if to_min(end) <= to_min(start):
        raise err("The shift must end after it starts (night shifts are not supported yet).")
    sid = absint(b.get("id"))
    clash = db.one("SELECT id FROM shifts WHERE code=? AND id<>?", (code, sid))
    if clash:
        raise err("Another shift already uses that code.", 409)
    row = {"code": code, "name": name, "start_time": start, "end_time": end, "active": 0 if b.get("active") is False else 1}
    if sid:
        db.run("UPDATE shifts SET code=?, name=?, start_time=?, end_time=?, active=? WHERE id=?",
               (row["code"], row["name"], row["start_time"], row["end_time"], row["active"], sid))
    else:
        sid = db.insert("shifts", row)
    store.audit("attendance.shift_saved", 0, {"shift": code, "start": start, "end": end})
    return shifts_view()


def shift_assign(b: dict) -> dict:
    require_hr()
    emp, sid = absint(b.get("employee_id")), absint(b.get("shift_id"))
    if not get_user(emp) or not db.one("SELECT id FROM shifts WHERE id=?", (sid,)):
        raise err("Choose a person and a shift.")
    db.run("INSERT INTO employee_shifts (employee_id, shift_id) VALUES (?,?) ON CONFLICT(employee_id) DO UPDATE SET shift_id=excluded.shift_id", (emp, sid))
    store.audit("attendance.shift_assigned", 0, {"employee_id": emp, "shift_id": sid})
    return shifts_view()


# ---- per-day facts ----------------------------------------------------------------------

def _approved(employee_id: int, day: str, kind: str) -> list[dict]:
    return db.q("SELECT * FROM att_requests WHERE employee_id=? AND date=? AND kind=? AND status='approved'", (employee_id, day, kind))


def excused_late(employee_id: int, day: str) -> bool:
    return any(r["sub_type"] in ("late", "both") for r in _approved(employee_id, day, "late_early"))


def day_facts(employee_id: int, day: str, now: dt.datetime | None = None) -> dict:
    """Everything the calendar, report and day sheet show for one person and one day."""
    r = rules()
    today = store.today()
    sh = shift_for(employee_id)
    logs = _logs(employee_id, day)
    open_in = bool(logs) and logs[-1]["type"] == "in"
    worked = _minutes(logs, (now or utc_now()) if day == today else None)
    first_in = next((x["timestamp"] for x in logs if x["type"] == "in"), None)
    last_out = next((x["timestamp"] for x in reversed(logs) if x["type"] == "out"), None)
    wd = dt.date.fromisoformat(day).weekday()
    working = wd in (r.get("working_days") or [])
    holiday = day in holiday_dates(employee_id) if r.get("skip_holidays", True) else False
    leave = _on_leave(employee_id, day)
    late_min = 0
    if first_in:
        late_min = max(0, (_local_min(first_in) or 0) - to_min(sh["start_time"]))
        if late_min <= int(r.get("late_grace") or 0):
            late_min = 0
    excused = excused_late(employee_id, day)
    breaks = sum(x["minutes"] for x in _approved(employee_id, day, "break"))
    le = _approved(employee_id, day, "late_early")
    excused_min = sum(x["minutes"] for x in le)
    required = int(r.get("required_minutes") or 480)
    short = max(0, required - worked - breaks - excused_min) if logs and not open_in and day <= today else 0
    if leave:
        status = "leave"
    elif holiday and not logs:
        status = "holiday"
    elif not working and not logs:
        status = "weekoff"
    elif day > today:
        status = "future"
    elif not logs:
        status = "absent" if day < today else "not_in"
    elif open_in and day == today:
        status = "in"
    else:
        status = "late" if late_min and not excused else ("short" if short else "present")
    ot = sum(x["minutes"] for x in _approved(employee_id, day, "overtime"))
    return {"date": day, "status": status, "working_day": working, "holiday": holiday, "leave": leave,
            "shift": {"code": sh["code"], "start": sh["start_time"], "end": sh["end_time"]},
            "first_in": local_hm(first_in) if first_in else "", "last_out": local_hm(last_out) if last_out and not open_in else "",
            "worked_minutes": worked, "late_minutes": 0 if excused else late_min, "short_minutes": short, "break_minutes": breaks,
            "overtime_minutes": ot, "excused_late": excused, "punched_in": open_in}


def _can_view(employee_id: int) -> bool:
    return employee_id == uid() or employee_id in scope_ids()


def report(start: str = "", end: str = "", employee_id: int = 0) -> dict:
    require_agency()
    emp = absint(employee_id) or uid()
    if not _can_view(emp):
        raise denied()
    today = store.today()
    start = valid_date(start) or _month_bounds(today)[0]
    end = valid_date(end) or _month_bounds(today)[1]
    if end < start:
        raise err("The To date cannot be before the From date.")
    if (dt.date.fromisoformat(end) - dt.date.fromisoformat(start)).days > 92:
        raise err("Choose up to three months at a time.")
    now = utc_now()
    days, d = [], dt.date.fromisoformat(start)
    while d.isoformat() <= end:
        days.append(day_facts(emp, d.isoformat(), now))
        d += dt.timedelta(days=1)
    seen = [x for x in days if x["first_in"]]

    def avg(key: str) -> str:
        vals = []
        for x in seen:
            logs = _logs(emp, x["date"])
            ts = (next((y["timestamp"] for y in logs if y["type"] == "in"), None) if key == "in"
                  else next((y["timestamp"] for y in reversed(logs) if y["type"] == "out"), None))
            if ts and not (key == "out" and x["punched_in"]):
                vals.append(_local_min(ts))
        if not vals:
            return ""
        n = round(sum(vals) / len(vals))
        return f"{n // 60:02d}:{n % 60:02d}"

    count = lambda *s: sum(1 for x in days if x["status"] in s)  # noqa: E731
    totals = {"present": count("present", "late", "short", "in"), "late": count("late"), "short": count("short"),
              "absent": count("absent"), "leave": count("leave"), "holiday": count("holiday"), "weekoff": count("weekoff"),
              "worked_minutes": sum(x["worked_minutes"] for x in days), "short_minutes": sum(x["short_minutes"] for x in days),
              "overtime_minutes": sum(x["overtime_minutes"] for x in days), "expected_minutes": int(rules().get("required_minutes") or 480) * sum(
                  1 for x in days if x["status"] in ("present", "late", "short", "in", "absent")),
              "avg_in": avg("in"), "avg_out": avg("out")}
    u = get_user(emp) or {}
    return {"employee_id": emp, "name": u.get("name", ""), "from": start, "to": end, "today": today, "days": days, "totals": totals,
            "shift": days[0]["shift"] if days else {}}


def day_detail(day: str = "", employee_id: int = 0) -> dict:
    require_agency()
    emp = absint(employee_id) or uid()
    if not _can_view(emp):
        raise denied()
    day = valid_date(day) or store.today()
    out = day_facts(emp, day)
    out["logs"] = [{"type": x["type"], "local": local_hm(x["timestamp"]), "source": x["source"], "has_location": x["lat"] is not None,
                    "lat": x["lat"] if emp == uid() or is_hr() else None, "lng": x["lng"] if emp == uid() or is_hr() else None}
                   for x in _logs(emp, day)]
    out["requests"] = [request_out(r) for r in db.q("SELECT * FROM att_requests WHERE employee_id=? AND date=? ORDER BY id DESC", (emp, day))]
    out["can_regularize"] = emp == uid() and day <= store.today() and day >= (
        dt.date.fromisoformat(store.today()) - dt.timedelta(days=int(rules().get("regularize_days") or 30))).isoformat()
    out["name"] = name_of(emp)
    return out


# ---- requests ---------------------------------------------------------------------------

def _used(employee_id: int, kind: str, day: str) -> tuple[int, int]:
    """(requests, minutes) pending or approved in the month of `day`."""
    a, b = _month_bounds(day)
    rows = db.q("SELECT minutes FROM att_requests WHERE employee_id=? AND kind=? AND status IN ('pending','approved') AND date BETWEEN ? AND ?",
                (employee_id, kind, a, b))
    return len(rows), sum(r["minutes"] for r in rows)


def summary() -> dict:
    """Numbers for the Attendance home tiles."""
    require_agency()
    r, me_id, today = rules(), uid(), store.today()
    le, _ = _used(me_id, "late_early", today)
    rg, _ = _used(me_id, "regularize", today)
    _, br = _used(me_id, "break", today)
    a, b = _month_bounds(today)
    ot_ok = db.val("SELECT COALESCE(SUM(minutes),0) FROM att_requests WHERE employee_id=? AND kind='overtime' AND status='approved' AND date BETWEEN ? AND ?", (me_id, a, b)) or 0
    ot_wait = db.val("SELECT COALESCE(SUM(minutes),0) FROM att_requests WHERE employee_id=? AND kind='overtime' AND status='pending' AND date BETWEEN ? AND ?", (me_id, a, b)) or 0
    pending = {k: db.val("SELECT COUNT(*) FROM att_requests WHERE employee_id=? AND kind=? AND status='pending'", (me_id, k)) or 0 for k in KINDS}
    sh = shift_for(me_id)
    team = None
    if len(scope_ids()) > 1:
        rows = [day_facts(u["id"], today) for u in agency_users() if u["id"] in scope_ids()]
        team = {"in": sum(1 for x in rows if x["first_in"]), "total": len(rows)}
    return {"limits": {"late_early": int(r["late_early_limit"]), "regularize": int(r["regularize_limit"]), "break_minutes": int(r["break_limit_minutes"]),
                       "regularize_days": int(r["regularize_days"]), "ot_min_minutes": int(r["ot_min_minutes"])},
            "used": {"late_early": le, "regularize": rg, "break_minutes": br, "overtime_minutes": ot_ok, "overtime_pending_minutes": ot_wait},
            "pending": pending, "waiting_for_me": waiting_count(), "team": team,
            "shift": {"code": sh["code"], "name": sh["name"], "start": sh["start_time"], "end": sh["end_time"]}}


def _create(row: dict) -> dict:
    chain = chain_for(row["employee_id"])
    rid = db.insert("att_requests", {"code": f"TMP-{utc_now().timestamp()}", "status": "pending", "approver_id": chain[0], "step": 1,
                                     "created_at": iso(utc_now()), **row})
    db.run("UPDATE att_requests SET code=? WHERE id=?", (f"{KINDS[row['kind']]}-{rid:07d}", rid))
    for i, who in enumerate(chain, start=1):
        db.insert("att_approvals", {"request_id": rid, "step": i, "approver_id": who, "status": "pending" if i == 1 else "waiting"})
    return db.one("SELECT * FROM att_requests WHERE id=?", (rid,))


def create(b: dict) -> dict:
    require_agency()
    kind = b.get("kind")
    if kind not in KINDS:
        raise err("Choose a request type.")
    r, me_id, today = rules(), uid(), store.today()
    day = valid_date(b.get("date"))
    if not day:
        raise err("Choose the date.")
    reason = textarea(b.get("reason"))
    if not reason:
        raise err("Add a reason." if kind != "break" else "Add the purpose.")
    sh = shift_for(me_id)
    s_start, s_end = to_min(sh["start_time"]), to_min(sh["end_time"])
    past_limit = (dt.date.fromisoformat(today) - dt.timedelta(days=int(r["regularize_days"]))).isoformat()
    future_limit = (dt.date.fromisoformat(today) + dt.timedelta(days=60)).isoformat()
    row = {"kind": kind, "employee_id": me_id, "date": day, "reason": reason}

    if kind == "late_early":
        sub = b.get("sub_type")
        if sub not in ("late", "early", "both"):
            raise err("Choose Late in, Early out or Both.")
        if not past_limit <= day <= future_limit:
            raise err("Choose a date in the last 30 days or the next 60.")
        mins, arrive, leave = 0, "", ""
        if sub in ("late", "both"):
            arrive = hm(b.get("from_time"))
            if not arrive:
                raise err("Add the time you will arrive.")
            mins += to_min(arrive) - s_start
            if to_min(arrive) <= s_start:
                raise err(f"Your shift starts at {sh['start_time']}. Choose a later arrival time.")
        if sub in ("early", "both"):
            leave = hm(b.get("to_time"))
            if not leave:
                raise err("Add the time you will leave.")
            if to_min(leave) >= s_end:
                raise err(f"Your shift ends at {sh['end_time']}. Choose an earlier time.")
            mins += s_end - to_min(leave)
        if arrive and leave and to_min(leave) <= to_min(arrive):
            raise err("The leaving time must be after the arrival time.")
        n, _ = _used(me_id, kind, day)
        if n >= int(r["late_early_limit"]):
            raise err(f"You have used all {r['late_early_limit']} late in / early out requests for that month.", 422)
        if db.one("SELECT id FROM att_requests WHERE employee_id=? AND kind=? AND date=? AND status IN ('pending','approved')", (me_id, kind, day)):
            raise err("You already have a late in / early out request for that day.", 409)
        row.update(sub_type=sub, from_time=arrive, to_time=leave, minutes=mins)

    elif kind == "regularize":
        if day > today or day < past_limit:
            raise err(f"You can regularize days in the last {r['regularize_days']} days.")
        if b.get("as_per_shift"):
            punches = [{"type": "in", "time": sh["start_time"]}, {"type": "out", "time": sh["end_time"]}]
        else:
            punches = []
            for p in b.get("punches") or []:
                t = hm((p or {}).get("time"))
                if not t or (p or {}).get("type") not in ("in", "out"):
                    raise err("Each punch needs Log in or Log out and a time.")
                punches.append({"type": p["type"], "time": t})
        if len(punches) < 2 or len(punches) > 12:
            raise err("Add at least a log in and a log out.")
        for i, p in enumerate(punches):
            if p["type"] != ("in" if i % 2 == 0 else "out"):
                raise err("Punches must go Log in, Log out, Log in, Log out…")
            if i and to_min(p["time"]) <= to_min(punches[i - 1]["time"]):
                raise err("Each punch must be later than the one before.")
        if day == today and to_min(punches[-1]["time"]) > (utc_now().astimezone(store.tz()).hour * 60 + utc_now().astimezone(store.tz()).minute):
            raise err("A punch cannot be in the future.")
        n, _ = _used(me_id, kind, day)
        if n >= int(r["regularize_limit"]):
            raise err(f"You have used all {r['regularize_limit']} regularizations for that month.", 422)
        if db.one("SELECT id FROM att_requests WHERE employee_id=? AND kind=? AND date=? AND status='pending'", (me_id, kind, day)):
            raise err("A regularization for that day is already waiting for approval.", 409)
        worked = sum(to_min(punches[i + 1]["time"]) - to_min(punches[i]["time"]) for i in range(0, len(punches) - 1, 2))
        row.update(punches=json.dumps(punches), from_time=punches[0]["time"], to_time=punches[-1]["time"], minutes=worked,
                   sub_type="shift" if b.get("as_per_shift") else "custom")

    else:  # overtime and break: a from–to time range
        start, end = hm(b.get("from_time")), hm(b.get("to_time"))
        if not start or not end:
            raise err("Add the from and to times.")
        mins = to_min(end) - to_min(start)
        if mins <= 0:
            raise err("The To time must be after the From time.")
        if kind == "overtime":
            if day > today or day < past_limit:
                raise err(f"Overtime can be asked for days in the last {r['regularize_days']} days.")
            if to_min(start) < s_end:
                raise err(f"Overtime starts after your shift ends ({sh['end_time']}).")
            if mins < int(r["ot_min_minutes"]):
                raise err(f"Overtime must be at least {r['ot_min_minutes']} minutes.")
            logs = _logs(me_id, day)
            if not logs:
                raise err("There are no punches on that day.")
            last = next((x["timestamp"] for x in reversed(logs) if x["type"] == "out"), None)
            if last and to_min(end) > (_local_min(last) or 0):
                raise err(f"You punched out at {local_hm(last)}. Overtime must end by then.")
            if db.one("SELECT id FROM att_requests WHERE employee_id=? AND kind=? AND date=? AND status IN ('pending','approved')", (me_id, kind, day)):
                raise err("You already asked for overtime on that day.", 409)
        else:
            if not past_limit <= day <= future_limit:
                raise err("Choose a date in the last 30 days or the next 60.")
            if to_min(start) < s_start or to_min(end) > s_end:
                raise err(f"A break must be inside your shift ({sh['start_time']}–{sh['end_time']}).")
            _, used = _used(me_id, kind, day)
            if used + mins > int(r["break_limit_minutes"]):
                left = max(0, int(r["break_limit_minutes"]) - used)
                raise err(f"Only {fmt_min(left)} h of break permission is left for that month.", 422)
            clash = db.q("SELECT from_time,to_time FROM att_requests WHERE employee_id=? AND kind='break' AND date=? AND status IN ('pending','approved')", (me_id, day))
            if any(to_min(start) < to_min(c["to_time"]) and to_min(c["from_time"]) < to_min(end) for c in clash):
                raise err("That time overlaps another break request.", 409)
        row.update(from_time=start, to_time=end, minutes=mins)

    out = _create(row)
    store.audit(f"attendance.{kind}_requested", 0, {"request": out["code"], "date": day, "minutes": out["minutes"]})
    return request_out(out)


def _steps(r: dict) -> list[dict]:
    return db.q("SELECT * FROM att_approvals WHERE request_id=? ORDER BY step", (r["id"],))


def can_decide(r: dict) -> bool:
    if r["status"] != "pending" or r["employee_id"] == uid():
        return False
    cur = next((a for a in _steps(r) if a["status"] == "pending"), None)
    if not cur:
        return False
    return (cur["approver_id"] and cur["approver_id"] == uid()) or is_hr()


def _visible(r: dict) -> bool:
    return r["employee_id"] in scope_ids() or is_hr() or any(a["approver_id"] == uid() or a["decided_by"] == uid() for a in _steps(r))


def request_out(r: dict, timeline: bool = False) -> dict:
    out = dict(r)
    out["punches"] = json.loads(r["punches"] or "[]")
    steps = _steps(r)
    cur = next((a for a in steps if a["status"] == "pending"), None)
    out["kind_label"] = KIND_LABEL[r["kind"]]
    out["employee_name"] = name_of(r["employee_id"])
    out["approver_name"] = (name_of(cur["approver_id"]) if cur["approver_id"] else "HR") if cur else ""
    out["steps"], out["step_now"] = len(steps), cur["step"] if cur else len(steps)
    out["can_decide"] = can_decide(r)
    out["mine"] = r["employee_id"] == uid()
    out["can_delete"] = out["mine"] and r["status"] == "pending"
    out["hours"] = fmt_min(r["minutes"])
    if timeline:
        tl = []
        for a in steps:
            if a["approver_id"]:
                name, by = name_of(a["approver_id"]), (name_of(a["decided_by"]) if a["decided_by"] and a["decided_by"] != a["approver_id"] else "")
            else:
                name, by = (name_of(a["decided_by"]) if a["decided_by"] else "HR team"), ""
            initials = "".join(p[0] for p in name.split()[:2]).upper() if (a["approver_id"] or a["decided_by"]) else "HR"
            tl.append({"step": a["step"], "name": name, "initials": initials, "role": "HR" if not a["approver_id"] else ("Team Head" if len(steps) > 1 else "Approver"),
                       "status": a["status"], "remark": a["remark"], "decided_at": a["decided_at"], "decided_by_name": by})
        out["timeline"] = tl
    return out


def request_detail(rid: int) -> dict:
    require_agency()
    r = db.one("SELECT * FROM att_requests WHERE id=?", (absint(rid),))
    if not r or not _visible(r):
        raise err("Request not found.", 404)
    return request_out(r, timeline=True)


def requests(kind: str = "", status: str = "", scope: str = "mine", page: int = 1, per_page: int = 20) -> dict:
    require_agency()
    rows = db.q("SELECT * FROM att_requests ORDER BY id DESC")
    rows = [r for r in rows if r["employee_id"] == uid()] if scope == "mine" else [r for r in rows if _visible(r)]
    if kind in KINDS:
        rows = [r for r in rows if r["kind"] == kind]
    counts = {s: sum(1 for r in rows if r["status"] == s) for s in ("pending", "approved", "rejected")}
    if status:
        rows = [r for r in rows if r["status"] == status]
    total, page, per_page = len(rows), absint(page) or 1, min(absint(per_page) or 20, 100)
    rows = rows[(page - 1) * per_page: page * per_page]
    return {"requests": [request_out(r) for r in rows], "counts": counts, "total": total, "page": page, "has_more": page * per_page < total}


def waiting_count() -> int:
    return sum(1 for r in db.q("SELECT * FROM att_requests WHERE status='pending'") if can_decide(r))


def approvals_view() -> dict:
    require_agency()
    rows = [r for r in db.q("SELECT * FROM att_requests WHERE status='pending' ORDER BY id") if can_decide(r)]
    return {"requests": [request_out(r) for r in rows], "waiting": len(rows),
            "counts": {k: sum(1 for r in rows if r["kind"] == k) for k in KINDS}}


def _finalise(r: dict) -> None:
    if r["kind"] != "regularize":
        return  # the others are read by day_facts() from approved requests
    old = _logs(r["employee_id"], r["date"])
    db.run("DELETE FROM attendance_logs WHERE employee_id=? AND work_date=?", (r["employee_id"], r["date"]))
    for p in json.loads(r["punches"] or "[]"):
        db.insert("attendance_logs", {"employee_id": r["employee_id"], "type": p["type"], "timestamp": _local_ts(r["date"], p["time"]),
                                      "work_date": r["date"], "lat": None, "lng": None, "source": "regularized"})
    recompute(r["employee_id"], r["date"])
    store.audit("attendance.regularized", 0, {"request": r["code"], "employee_id": r["employee_id"], "date": r["date"],
                                              "old_punches": [{"type": x["type"], "at": local_hm(x["timestamp"]), "source": x["source"]} for x in old],
                                              "new_punches": json.loads(r["punches"] or "[]")})


def decide(rid: int, b: dict) -> dict:
    require_agency()
    r = db.one("SELECT * FROM att_requests WHERE id=?", (absint(rid),))
    if not r:
        raise err("Request not found.", 404)
    action, note, now = b.get("action"), textarea(b.get("note") or b.get("remark")), iso(utc_now())
    if action == "delete":
        if r["employee_id"] != uid() or r["status"] != "pending":
            raise err("Only your own pending request can be deleted.")
        db.run("DELETE FROM att_approvals WHERE request_id=?", (r["id"],))
        db.run("DELETE FROM att_requests WHERE id=?", (r["id"],))
        store.audit("attendance.request_deleted", 0, {"request": r["code"], "kind": r["kind"], "date": r["date"]})
        return {"deleted": True, "code": r["code"]}
    if action not in ("approve", "reject"):
        raise err("Choose approve or reject.")
    if not can_decide(r):
        raise denied()
    cur = next(a for a in _steps(r) if a["status"] == "pending")
    if action == "reject":
        db.run("UPDATE att_approvals SET status='rejected', remark=?, decided_by=?, decided_at=? WHERE id=?", (note, uid(), now, cur["id"]))
        db.run("UPDATE att_approvals SET status='skipped' WHERE request_id=? AND status='waiting'", (r["id"],))
        db.run("UPDATE att_requests SET status='rejected', decided_by=?, decided_at=?, note=? WHERE id=?", (uid(), now, note, r["id"]))
        store.audit("attendance.request_rejected", 0, {"request": r["code"], "step": cur["step"], "note": note})
    else:
        nxt = db.one("SELECT * FROM att_approvals WHERE request_id=? AND step>? ORDER BY step LIMIT 1", (r["id"], cur["step"]))
        db.run("UPDATE att_approvals SET status='approved', remark=?, decided_by=?, decided_at=? WHERE id=?", (note, uid(), now, cur["id"]))
        if nxt:
            db.run("UPDATE att_approvals SET status='pending' WHERE id=?", (nxt["id"],))
            db.run("UPDATE att_requests SET step=?, approver_id=? WHERE id=?", (nxt["step"], nxt["approver_id"], r["id"]))
            store.audit("attendance.request_step_approved", 0, {"request": r["code"], "step": cur["step"]})
        else:
            _finalise(r)
            db.run("UPDATE att_requests SET status='approved', decided_by=?, decided_at=?, note=? WHERE id=?", (uid(), now, note, r["id"]))
            store.audit("attendance.request_approved", 0, {"request": r["code"], "kind": r["kind"], "date": r["date"], "minutes": r["minutes"]})
    return request_out(db.one("SELECT * FROM att_requests WHERE id=?", (r["id"],)), timeline=True)


def rules_save(b: dict) -> dict:
    """Extra attendance rules (limits); the shared HR rules (day start, grace, working days) stay in hr.rules_save."""
    require_hr()
    s = store.settings()
    cur = dict(s.get("hr") or {})
    spec = {"late_early_limit": (0, 31), "regularize_limit": (0, 31), "regularize_days": (1, 90), "break_limit_minutes": (0, 2400),
            "ot_min_minutes": (0, 240), "required_minutes": (60, 960)}
    for k, (lo, hi) in spec.items():
        if k in b:
            try:
                v = int(b[k])
            except (TypeError, ValueError):
                raise err(f"{k.replace('_', ' ')} must be a number.") from None
            if not lo <= v <= hi:
                raise err(f"{k.replace('_', ' ')} must be {lo}–{hi}.")
            cur[k] = v
    s["hr"] = cur
    db.update_option("onespace_settings", s)
    store.audit("attendance.rules_saved", 0, {k: cur.get(k) for k in spec})
    return {"rules": rules()}


__all__ = ["create", "decide", "request_detail", "requests", "approvals_view", "summary", "report", "day_detail", "shifts_view",
           "shift_save", "shift_assign", "rules_save", "excused_late", "waiting_count"]
