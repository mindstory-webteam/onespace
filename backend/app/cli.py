"""Command line tools.

  python -m app.cli create-admin --email you@agency.com --name "Your Name"
  python -m app.cli seed-demo        # load sample clients, work, campaigns, funds and people
  python -m app.cli tick             # run retainer preparation and automation jobs now
  python -m app.cli list-users
"""
import argparse
import sys

from . import api_core, automation, config, db, delivery, security, store, workflow
from .util import add_days, gmnow


def _as(user_id: int):
    return security.set_current(security.get_user(user_id))


def create_admin(email: str, name: str) -> None:
    with db.transaction():
        store.install()
        u = security.user_by_email(email)
        if u:
            db.run("UPDATE users SET roles='[\"onespace_admin\"]', is_owner=1, name=? WHERE id=?", (name or u["name"], u["id"]))
            print(f"Updated {email}: now an owner administrator.")
        else:
            security.create_user(email, name or "Administrator", ["onespace_admin"], owner=True)
            print(f"Created owner administrator {email}. Sign in with this email; the code prints in the backend console.")


def seed_demo() -> None:
    with db.transaction():
        store.install()
        if store.records("client"):
            print("Sample data skipped: this database already has clients.")
            return
        owner = db.one("SELECT id FROM users WHERE is_owner=1 ORDER BY id LIMIT 1")
        owner_id = owner["id"] if owner else security.create_user(config.ADMIN_EMAIL, config.ADMIN_NAME, ["onespace_admin"], owner=True)
        token = _as(owner_id)
        try:
            people = {}
            for email, name, role in [("anna@example.test", "Anna Mathew", "onespace_member"),
                                      ("rohan@example.test", "Rohan Dev", "onespace_manager"),
                                      ("neel@example.test", "Neel Thomas", "onespace_member"),
                                      ("hema@example.test", "Hema Nair", "onespace_hr")]:
                u = security.user_by_email(email)
                people[name] = u["id"] if u else security.create_user(email, name, [role], verified=True)
            # Teams and reporting lines for the HR module: Anna and Neel report to Rohan (Team Head).
            db.run("UPDATE users SET team='Design', reports_to=? WHERE id IN (?,?)", (people["Rohan Dev"], people["Anna Mathew"], people["Neel Thomas"]))
            db.run("UPDATE users SET team='Design' WHERE id=?", (people["Rohan Dev"],))
            db.run("UPDATE users SET team='HR' WHERE id=?", (people["Hema Nair"],))
            # A starter holiday list (edit in HR → Holidays).
            for day, name, kind in [("2026-12-25", "Christmas", "national"), ("2027-01-01", "New Year's Day", "company"),
                                    ("2027-01-14", "Makar Sankranti", "optional"), ("2027-01-26", "Republic Day", "national"),
                                    ("2027-08-15", "Independence Day", "national"), ("2027-08-25", "Onam", "optional")]:
                db.run("INSERT OR IGNORE INTO holidays (date, name, kind) VALUES (?,?,?)", (day, name, kind))
            today = store.today()
            month = today[:7]
            ins = store.insert
            aster = ins({"type": "client", "title": "Aster Living", "status": "active", "data": {
                "company": "Aster Living Pvt. Ltd.", "contact": "Mira Menon", "email": "mira@example.test", "phone": "+919800000001",
                "portal_enabled": True, "agreement_first": False,
                "portal_sections": ["agreement", "project", "task", "campaign", "report", "funds"]}})
            northline = ins({"type": "client", "title": "Northline Coffee", "status": "active", "data": {
                "company": "Northline Coffee Co.", "contact": "Arun Joseph", "email": "arun@example.test", "phone": "+919800000002"}})
            forma = ins({"type": "client", "title": "Forma Studio", "status": "active", "data": {
                "company": "Forma Architecture", "contact": "Neha Thomas", "email": "neha@example.test", "phone": "+919800000003"}})
            mira = security.user_by_email("mira@example.test")
            mira_id = mira["id"] if mira else security.create_user("mira@example.test", "Mira Menon", ["onespace_client"], verified=True)
            db.run("UPDATE users SET client_id=? WHERE id=?", (aster["id"], mira_id))
            first = month + "-01"
            p1 = ins({"type": "project", "title": "Social & brand presence", "client_id": aster["id"], "status": "active",
                      "visible": 1, "assigned_to": owner_id, "data": {
                          "kind": "retainer", "scope": "Monthly content planning, 8 social posts and 4 reels. Performance marketing managed separately.",
                          "fee_minor": 4500000, "start_date": first, "renewal_day": 1, "hour_budget": 60,
                          "members": [owner_id, people["Anna Mathew"], people["Rohan Dev"]],
                          "agreement_policy": "existing_signed", "existing_agreement_url": "https://example.com/signed/aster.pdf",
                          "existing_agreement_date": first,
                          "monthly_deliverables": [{"id": "social_post", "title": "Social media creative", "quantity": 8, "channel": "Organic",
                                                    "estimate_minutes": 90, "components": "Copy, design and scheduling"},
                                                   {"id": "reel", "title": "Reel", "quantity": 4, "channel": "Video",
                                                    "estimate_minutes": 180, "components": "Script, edit and publish"}]}})
            p2 = ins({"type": "project", "title": "November growth plan", "client_id": northline["id"], "status": "active",
                      "visible": 1, "assigned_to": people["Rohan Dev"], "data": {
                          "kind": "retainer", "scope": "Organic social content and performance creative.", "fee_minor": 3500000,
                          "start_date": first, "renewal_day": 1, "members": [owner_id, people["Anna Mathew"]],
                          "agreement_policy": "legacy_exception", "exception_reason": "Long-standing client; signed paper agreement on file.",
                          "monthly_deliverables": []}})
            p3 = ins({"type": "project", "title": "A new digital home", "client_id": forma["id"], "status": "active", "visible": 1,
                      "assigned_to": owner_id, "data": {
                          "kind": "project", "scope": "Website strategy, design and development.", "fee_minor": 12000000,
                          "start_date": first, "end_date": add_days(today, 25), "members": [owner_id, people["Neel Thomas"]],
                          "agreement_policy": "legacy_exception", "exception_reason": "Signed statement of work kept in the client folder."}})

            def task(title, client, project, status, who, due, data, visible=0):
                d = {"work_kind": "committed", "invoice_status": "not_required", "amount_minor": 0, "service_month": month,
                     "delivery": {"state": "unplanned", "steps": []}}
                d.update(data)
                return ins({"type": "task", "title": title, "client_id": client["id"], "project_id": project["id"], "status": status,
                            "assigned_to": who, "due_date": due, "visible": visible, "data": d})
            task("A home for every story", aster, p1, "client_review", people["Anna Mathew"], today,
                 {"channel": "Organic", "deliverable": "Carousel", "estimate_minutes": 120,
                  "description": "Create a carousel celebrating the little moments that make a house a home. Use warm, natural photography.",
                  "asset_url": "https://example.com/review/home-story"}, 1)
            task("November content calendar", northline, p2, "in_progress", people["Rohan Dev"], add_days(today, 1),
                 {"channel": "Organic", "deliverable": "Content plan", "estimate_minutes": 90,
                  "description": "Monthly content themes and publication schedule."})
            task("Website homepage direction", forma, p3, "in_progress", people["Neel Thomas"], add_days(today, 2),
                 {"channel": "Website", "deliverable": "Design", "estimate_minutes": 240,
                  "description": "A quiet, editorial direction that lets the architecture lead."})
            task("Meet your morning ritual", northline, p2, "planned", people["Anna Mathew"], add_days(today, 3),
                 {"channel": "Video", "deliverable": "Reel", "estimate_minutes": 180,
                  "description": "A 20-second reel focused on the first coffee of the morning."})
            extra = task("Performance creative set 02", aster, p1, "planned", owner_id, add_days(today, 6),
                         {"channel": "Performance", "deliverable": "Social media creative", "estimate_minutes": 120,
                          "description": "Three variations for the lead generation campaign.", "work_kind": "additional_billable",
                          "amount_minor": 1500000, "invoice_status": "to_invoice"})
            task("Foundations of good design", forma, p3, "planned", people["Anna Mathew"], add_days(today, 5),
                 {"channel": "Organic", "deliverable": "Social media creative", "estimate_minutes": 90, "description": "Project story for Instagram."})
            task("The details that matter", aster, p1, "published", people["Rohan Dev"], today,
                 {"channel": "Organic", "deliverable": "Carousel", "estimate_minutes": 90, "description": "Interior finish details.",
                  "published_at": today}, 1)
            task("Slow mornings, good coffee", northline, p2, "published", people["Anna Mathew"], today,
                 {"channel": "Organic", "deliverable": "Social media creative", "estimate_minutes": 60, "description": "Lifestyle brand post.",
                  "published_at": today})
            ins({"type": "campaign", "title": "November · Home enquiries", "client_id": aster["id"], "project_id": p1["id"],
                 "status": "active", "visible": 1, "data": {"platform": "Meta", "objective": "Qualified enquiries", "budget_minor": 6000000,
                                                            "spend_minor": 1850000, "leads": 74, "conversions": 3, "revenue_minor": 0,
                                                            "impressions": 85000, "clicks": 1080, "period_start": first, "period_end": today}})
            ins({"type": "campaign", "title": "Morning ritual · Sales", "client_id": northline["id"], "project_id": p2["id"],
                 "status": "active", "data": {"platform": "Meta", "objective": "Website purchases", "budget_minor": 3000000,
                                              "spend_minor": 920000, "leads": 0, "conversions": 28, "revenue_minor": 3360000,
                                              "impressions": 42000, "clicks": 760, "period_start": first, "period_end": today}})
            body = ("SAMPLE AGREEMENT — FOR DEMONSTRATION ONLY\n\nScope: Eight social posts and four reels each month.\n\n"
                    "One consolidated revision round per deliverable. Performance media spend is funded separately.\n\n"
                    "Fees: ₹45,000 per month, with taxes agreed separately.")
            agr = {"revision": 1, "scope": "Monthly social media content and reporting.", "fee_minor": 4500000, "body": body,
                   "party_type": "client", "party_name": "Aster Living Pvt. Ltd.", "engagement_kind": "retainer",
                   "monthly_deliverables": p1["data"]["monthly_deliverables"]}
            agr["document_hash"] = workflow.content_hash({"title": "Social media management · November", "client_id": aster["id"]}, agr)
            ins({"type": "agreement", "title": "Social media management · November", "client_id": aster["id"], "project_id": p1["id"],
                 "status": "sent", "visible": 1, "data": agr})
            snap = api_core.snapshot(aster["id"], 0, first, today)
            ins({"type": "report", "title": "November progress", "client_id": aster["id"], "status": "published", "visible": 1,
                 "data": {"kind": "monthly", "period_start": first, "period_end": today,
                          "summary": "Sample report showing how delivery and performance context come together. These figures are demonstration data.",
                          "next_steps": "Complete the next creative review and prepare the second content batch.", "snapshot": snap}})
            ins({"type": "automation", "title": "Follow up on overdue deliverables", "status": "paused", "data": {
                "trigger": "daily.overdue", "filter_type": "task", "filter_status": "",
                "actions": [{"type": "create_task", "title": "Follow up on overdue work", "days": 1}]}})
            for cid, kind, amount, ref, note in [(aster["id"], "deposit", 6000000, "SAMPLE-001", "November advertising funds"),
                                                 (aster["id"], "spend", -1850000, "SAMPLE-002", "Meta spend to date"),
                                                 (northline["id"], "deposit", 3000000, "SAMPLE-003", "Campaign funding")]:
                db.insert("ledger", {"client_id": cid, "campaign_id": 0, "kind": kind, "amount_minor": amount, "currency": "INR",
                                     "entry_date": today, "note": note, "external_id": f"client:{cid}:{ref}", "created_by": owner_id,
                                     "created_at": gmnow()})
            tasks = {t["title"]: t for t in store.records("task")}
            for who, title, minutes, note in [(people["Anna Mathew"], "A home for every story", 120, "Carousel design"),
                                              (people["Rohan Dev"], "November content calendar", 90, "Content planning"),
                                              (people["Neel Thomas"], "Website homepage direction", 180, "Homepage design")]:
                db.insert("time", {"user_id": who, "task_id": tasks[title]["id"], "step_id": "", "minutes": minutes, "work_date": today,
                                   "note": note, "created_at": gmnow()})
            db.update_option("onespace_flows", {"version": 2, "modules": {
                "agreement": [{"user_id": people["Rohan Dev"], "label": "General manager"}, {"user_id": owner_id, "label": "Promoter"}],
                "project": [{"user_id": owner_id, "label": "Promoter"}],
                "task": [{"user_id": people["Rohan Dev"], "label": "Creative lead"}],
                "report": [{"user_id": owner_id, "label": "Account review"}]}})
            # Plan and release one deliverable so "My work" shows a real step handover.
            target = add_days(today, 10)
            body_plan = {"version": extra["version"], "title": extra["title"], "brief": extra["data"]["description"], "owner_id": owner_id,
                         "target_date": target, "template_id": "social",
                         "steps": {sid: {"user_id": owner_id, "days": 1} for sid in ("strategy", "content", "design", "review", "client", "publish")}}
            preview = delivery.plan(extra["id"], body_plan)
            saved = delivery.plan(extra["id"], {**body_plan, "confirm": True, "preview_hash": preview["preview_hash"],
                                                "reason": "Sample plan prepared for the demo."})
            delivery.act(extra["id"], {"version": saved["version"], "action": "release"})
            store.audit("demo.seeded", 0, {"by": "cli"})
        finally:
            security.reset_current(token)
    print("Sample data loaded: 3 clients, engagements, deliverables, campaigns, an agreement, a report, funds and 4 people.")
    print("Client portal login for testing: mira@example.test (Aster Living).")


def tick() -> None:
    with db.transaction():
        token = security.set_current(None)
        try:
            automation.tick()
        finally:
            security.reset_current(token)
    print("Background jobs processed.")


def list_users() -> None:
    for u in security.all_users():
        print(f"{u['id']:>4}  {u['email']:<34} {u['name']:<22} {','.join(u['roles'])}")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="Onespace command line tools")
    sub = parser.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("create-admin", help="create or promote an owner administrator")
    a.add_argument("--email", required=True)
    a.add_argument("--name", default="")
    sub.add_parser("seed-demo", help="load sample data into an empty database")
    sub.add_parser("tick", help="run retainer preparation and automation jobs now")
    sub.add_parser("list-users", help="list accounts")
    t = sub.add_parser("test-email", help="send a test email with the current settings")
    t.add_argument("--to", required=True)
    args = parser.parse_args(argv)
    if args.cmd == "create-admin":
        create_admin(args.email.strip().lower(), args.name.strip())
    elif args.cmd == "seed-demo":
        seed_demo()
    elif args.cmd == "tick":
        tick()
    elif args.cmd == "list-users":
        list_users()
    elif args.cmd == "test-email":
        from . import mailer
        print("Email setup:", mailer.check())
        ok = mailer.send(args.to.strip(), "Onespace test email", "This is a test email from your Onespace server. Email is working.")
        print("Sent." if ok and config.EMAIL_PROVIDER != "log" else "Written to mail.log (email is not configured)." if ok else
              "FAILED. The reason is in the line above and in mail.log.")
        return 0 if ok else 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
