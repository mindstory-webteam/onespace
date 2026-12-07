"""HR module (phase 1): roles, attendance punches, leave balance, overlap rules and approvals.

Runs after test_api.py (pytest runs files in name order), on the same throwaway database.
"""
import datetime as dt

from app import db, hr, store

from test_api import User

H: dict = {}


def next_weekday(start: dt.date, weekday: int) -> dt.date:
    return start + dt.timedelta(days=(weekday - start.weekday()) % 7 or 7)


def test_roles_and_reporting_lines():
    admin = User("owner@agency.test")
    H["admin"] = admin
    admin.ok("team", {"name": "Hema HR", "email": "hema@agency.test", "role": "onespace_hr", "capacity": 8})
    admin.ok("team", {"name": "Tara Head", "email": "tara@agency.test", "role": "onespace_manager", "team": "Design", "capacity": 8})
    H["hrp"], H["head"] = User("hema@agency.test"), User("tara@agency.test")
    admin.ok("team", {"name": "Mo Member", "email": "mo@agency.test", "role": "onespace_member", "team": "Design",
                      "reports_to": H["head"].id, "capacity": 8})
    admin.ok("team", {"name": "Lone Member", "email": "lone@agency.test", "role": "onespace_member", "capacity": 8})
    H["mo"], H["lone"] = User("mo@agency.test"), User("lone@agency.test")

    assert H["hrp"].boot()["user"]["role"] == "hr"
    assert H["hrp"].boot()["permissions"]["hr"] is True
    assert H["head"].boot()["user"]["role"] == "head"
    assert H["mo"].boot()["user"]["role"] == "member"
    assert H["mo"].boot()["user"]["reports_to"] == H["head"].id

    # HR can manage people but cannot create a Main Admin or hand out Finance.
    status, _ = H["hrp"].post("team", {"name": "X", "email": "x@agency.test", "role": "onespace_admin"})
    assert status == 403
    status, _ = H["hrp"].post("team", {"id": H["lone"].id, "name": "Lone Member", "role": "onespace_member", "finance": True})
    assert status == 403
    # A reporting loop is refused.
    status, out = admin.post("team", {"id": H["head"].id, "name": "Tara Head", "role": "onespace_manager", "reports_to": H["mo"].id})
    assert status == 422 and "loop" in out["message"]


def test_punch_in_out_rules():
    mo = H["mo"]
    status, out = mo.post("hr/attendance/punch", {"type": "out"})
    assert status == 409, "cannot punch out before punching in"
    out = mo.ok("hr/attendance/punch", {"type": "in", "lat": 9.97, "lng": 76.28, "source": "mobile"})
    assert out["me"]["punched_in"] is True and out["me"]["logs"][0]["has_location"] is True
    assert out["me"]["logs"][0]["timestamp"].endswith("Z"), "stored in UTC"
    status, out = mo.post("hr/attendance/punch", {"type": "in"})
    assert status == 409, "no double punch-in"
    out = mo.ok("hr/attendance/punch", {"type": "out"})
    assert out["me"]["punched_in"] is False and len(out["me"]["logs"]) == 2
    status, _ = mo.post("hr/attendance/punch", {"type": "in", "lat": 200, "lng": 0})
    assert status == 422


def test_attendance_scope_by_role():
    head_view = H["head"].get("hr/attendance/today")[1]
    assert {r["employee_id"] for r in head_view["team"]} == {H["mo"].id}, "Team Head sees self plus direct reports"
    member_view = H["mo"].get("hr/attendance/today")[1]
    assert member_view["team"] == [] and member_view["scope"] == "self"
    hr_view = H["hrp"].get("hr/attendance/today")[1]
    assert H["lone"].id in {r["employee_id"] for r in hr_view["team"]}, "HR sees everyone"
    status, _ = H["mo"].get(f"hr/leave/balance?employee_id={H['lone'].id}")
    assert status == 403, "a member cannot read someone else's balance"


def test_leave_apply_validation_and_overlap():
    mo = H["mo"]
    monday = next_weekday(dt.date.fromisoformat(store.today()), 0)
    if monday.year != dt.date.fromisoformat(store.today()).year or monday.month >= 10:  # later tests go ~12 weeks ahead
        monday = dt.date(monday.year + (1 if monday.month == 12 else 0), 2, 2)  # keep the dates inside one year
        monday = next_weekday(monday - dt.timedelta(days=1), 0)
    H["monday"] = monday
    wed = monday + dt.timedelta(days=2)
    bal = mo.get(f"hr/leave/balance?year={monday.year}")[1]
    cl = next(b for b in bal["balances"] if b["code"] == "CL")
    assert cl["balance"] == 12 and cl["availed"] == 0

    status, out = mo.post("hr/leave/apply", {"type": "CL", "from": wed.isoformat(), "to": monday.isoformat(), "reason": "Personal"})
    assert status == 422, "end before start"
    status, out = mo.post("hr/leave/apply", {"type": "CL", "from": monday.isoformat(), "to": (monday + dt.timedelta(days=20)).isoformat(), "reason": "Personal"})
    assert status == 422 and "Not enough CL" in out["message"], "no leave over balance"

    req = mo.ok("hr/leave/apply", {"type": "CL", "from": monday.isoformat(), "to": wed.isoformat(), "reason": "Family function"})
    assert req["code"].startswith("LV-") and len(req["code"]) == 10 and req["days"] == 3
    assert req["approver_id"] == H["head"].id, "routed to the reporting manager"
    H["req"] = req

    status, out = mo.post("hr/leave/apply", {"type": "SL", "from": wed.isoformat(), "to": wed.isoformat(), "reason": "Personal"})
    assert status == 409 and "overlap" in out["message"]

    # LOP is allowed beyond any balance.
    later = monday + dt.timedelta(days=7)
    lop = mo.ok("hr/leave/apply", {"type": "LOP", "from": later.isoformat(), "to": (later + dt.timedelta(days=5)).isoformat(), "reason": "Personal"})
    assert lop["days"] == 6, "Mon–Sat are working days by default"
    H["lop"] = lop
    # Pending requests reserve balance: a second CL that would exceed 12 − 3 is refused.
    far = monday + dt.timedelta(days=21)
    status, out = mo.post("hr/leave/apply", {"type": "CL", "from": far.isoformat(), "to": (far + dt.timedelta(days=12)).isoformat(), "reason": "Personal"})
    assert status == 422


def test_approval_routing_and_balance_deduction():
    mo, head, hrp, lone = H["mo"], H["head"], H["hrp"], H["lone"]
    req = H["req"]
    assert head.boot()["hr"]["leave_waiting"] == 2
    status, _ = mo.post(f"hr/leave/requests/{req['id']}/decision", {"action": "approve"})
    assert status == 403, "nobody approves their own leave"
    status, _ = lone.post(f"hr/leave/requests/{req['id']}/decision", {"action": "approve"})
    assert status == 403, "an unrelated member cannot decide"

    out = head.ok(f"hr/leave/requests/{req['id']}/decision", {"action": "approve", "note": "Enjoy"})
    assert out["status"] == "pending" and out["step_now"] == 2 and out["approver_name"] == "HR", "Team Head first, then HR"
    status, _ = head.post(f"hr/leave/requests/{req['id']}/decision", {"action": "approve"})
    assert status == 403, "the Team Head's step is done"
    out = hrp.ok(f"hr/leave/requests/{req['id']}/decision", {"action": "approve"})
    assert out["status"] == "approved"
    cl = next(b for b in mo.get(f"hr/leave/balance?year={H['monday'].year}")[1]["balances"] if b["code"] == "CL")
    assert cl["balance"] == 9 and cl["availed"] == 3, "approval deducts the balance"
    status, _ = hrp.post(f"hr/leave/requests/{req['id']}/decision", {"action": "approve"})
    assert status == 403, "a decided request cannot be decided again"

    out = head.ok(f"hr/leave/requests/{H['lop']['id']}/decision", {"action": "reject", "note": "Project deadline"})
    assert out["status"] == "rejected"
    lop = next(b for b in mo.get(f"hr/leave/balance?year={H['monday'].year}")[1]["balances"] if b["code"] == "LOP")
    assert lop["availed"] == 0, "rejection changes nothing"

    # No reporting manager: HR decides.
    day = H["monday"] + dt.timedelta(days=1)
    r2 = lone.ok("hr/leave/apply", {"type": "SL", "from": day.isoformat(), "to": day.isoformat(), "reason": "Personal"})
    assert r2["approver_id"] == 0 and r2["approver_name"] == "HR"
    assert hrp.ok(f"hr/leave/requests/{r2['id']}/decision", {"action": "approve"})["status"] == "approved"

    pending = mo.get("hr/leave/requests?status=approved")[1]
    assert pending["counts"]["approved"] >= 1 and pending["counts"]["rejected"] == 1

    actions = [r["action"] for r in db.q("SELECT action FROM audit ORDER BY id")]
    for a in ("leave.applied", "leave.approved", "leave.rejected", "attendance.punch_in", "attendance.punch_out"):
        assert a in actions, f"{a} is written to the audit trail"


def test_leave_types_only_hr():
    status, _ = H["mo"].post("hr/leave/types", {"code": "CO", "name": "Comp off", "yearly_quota": 0})
    assert status == 403
    out = H["hrp"].ok("hr/leave/types", {"code": "CL", "name": "Casual leave", "yearly_quota": 15})
    assert next(t for t in out["types"] if t["code"] == "CL")["yearly_quota"] == 15
    out = H["hrp"].ok("hr/rules", {"day_start": "10:00", "late_grace": 10, "working_days": [0, 1, 2, 3, 4]})
    assert out["rules"]["working_days"] == [0, 1, 2, 3, 4]
    assert hr.rules()["day_start"] == "10:00"
