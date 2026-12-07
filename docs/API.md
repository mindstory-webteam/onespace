# Onespace API reference (0.8.5)

The Python backend (`backend/`, FastAPI) serves one REST API used by both the web dashboard (`frontend/`) and the Android / iOS app (`mobile/`). Interactive documentation with request schemas is built in at **`/api/docs`** (OpenAPI JSON at `/api/openapi.json`).

## Base URL

`https://<your-server>/api` — locally `http://localhost:8000/api`.

## Authentication

Sign-in is passwordless: a 6-digit code is emailed to a registered address.

| Step | Request | Response |
|---|---|---|
| 1 | `POST /api/auth/request` `{"email": "you@company.com"}` | `{"challenge": "<64 chars>", "message": "..."}` |
| 2a — **mobile app** | `POST /api/auth/verify` `{"challenge": "...", "code": "123456", "client": "mobile"}` | `{"token": "...", "expires_in": 1209600, "user": {"id", "name", "email"}}` |
| 2b — web browser | `POST /api/auth/verify` `{"challenge": "...", "code": "123456"}` | Sets the `onespace_session` cookie, returns `{"redirect": "/"}` |
| Sign out | `POST /api/auth/logout` | Revokes the token / cookie session |

**Demo mode** (`ONESPACE_DEMO_OTP=1`): `POST /api/auth/request` also returns `"demo": true` and `"demo_code": "123456"`, and refuses unknown emails with `404 no_account` (inactive accounts `403 not_eligible`) instead of the generic answer. No email is sent. `GET /api/health` reports `"demo_otp": true|false` so the login screens can show a demo banner.

Rate limits: one code per email per minute and six per hour. Codes expire after 10 minutes and work once; five wrong attempts lock the code.

**Mobile (bearer token).** Send `Authorization: Bearer <token>` on every request. Bearer requests do not need CSRF tokens. Sessions last 14 days; a `401` means the token expired or was revoked, so sign in again. The app stores the token in the iOS Keychain / Android Keystore (expo-secure-store).

**Web (cookie).** Browsers send the `onespace_session` cookie and, on every `POST`, the header `X-CSRF-Token` with the `csrf` value from `GET /api/bootstrap`.

## Conventions

* `GET` reads, `POST` writes; bodies are JSON unless marked multipart.
* Money is stored in **minor units** (`amount_minor: 150000` = ₹1,500.00). Currency comes from settings.
* Dates are `YYYY-MM-DD`, months `YYYY-MM`. Audit timestamps are UTC.
* Records carry a `version`. Send the version you edited; a stale version returns `409` so nobody overwrites someone else's change.
* Errors: `{"code": "...", "message": "Human readable", "data": {"status": 4xx}}`. `400` invalid input or wrong sign-in code, `401` signed out, `403` not allowed, `404` not found or not shared, `409` conflict / stale version, `422` validation or a business rule (for example “Explicit client approval is required before completion.”), `429` rate limited.
* Permissions are enforced on the server for every call. Clients only ever receive records of their own client that are shared with the portal.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| POST | `/api/auth/request` | Request a sign-in code `{email}` |
| POST | `/api/auth/verify` | Verify `{challenge, code}`; sets the session cookie |
| POST | `/api/auth/logout` | Sign out |
| GET | `/api/bootstrap` | Everything the signed-in user may see: user, permissions, records, team, ledger, time, timer, settings, jobs, audit, delivery config, profile, approval flows, templates, csrf |
| POST | `/api/records` | Create a record `{type, title, client_id, project_id, assigned_to, status, due_date, visible, data}` |
| POST | `/api/records/{id}` | Update a record (include `version`) |
| POST | `/api/records/{id}/decision` | Client portal decision `{version, decision: approve|changes, name, feedback}` |
| POST | `/api/workflow/{id}` | Approval workflow `{version, action: submit|approve|changes|withdraw|reopen|share|activate|publish|revise, note}` |
| POST | `/api/approval-flows` | Save named approval routes |
| POST | `/api/templates` | Save an agreement template |
| POST | `/api/templates/render` | Fill a template `{id, variables}` |
| POST | `/api/ledger` | Funds entry `{client_id, kind, amount_minor, entry_date, external_id, campaign_id, note}` |
| POST | `/api/ledger/{id}/reverse` | Reverse an entry `{note}` |
| POST | `/api/time` | Log time `{task_id, minutes, work_date, note, step_id}` |
| POST | `/api/timer` | Timer `{action: start|stop|discard, task_id}` |
| POST | `/api/team` | Add or edit a person `{id, name, email, role, client_id, capacity, send_invite}` |
| POST | `/api/settings` | Agency settings `{agency, currency, timezone, daily_hours, deliverable_types}` |
| POST | `/api/retainers/run` | Prepare this month's retainer slots |
| POST | `/api/automations/run` | Run pending automation jobs now |
| POST | `/api/connections/{id}/test` | Test an integration endpoint |
| POST | `/api/profile` | Update own profile `{name, phone, job_title}` |
| POST | `/api/profile/photo` | Upload profile photo (multipart field `photo`) |
| POST | `/api/profile/email` | Change sign-in email `{action: request|verify, email, code}` |
| GET | `/api/media/{id}` | Profile photo image |
| GET | `/api/billing?month=YYYY-MM&client_id=` | Monthly billing rows |
| POST | `/api/billing/{id}` | Update invoice tracking `{version, invoice_status, invoice_reference, billing_note}` |
| GET | `/api/audit?page=&actor=&from=&to=` | Audit trail (administrators) |
| GET / POST | `/api/delivery/config` | Delivery workflows and working calendar |
| POST | `/api/delivery/generate` | Prepare monthly slots `{month, project_id}` |
| POST | `/api/delivery/report-preview` | Preview report evidence `{client_id, project_id, period_start, period_end}` |
| POST | `/api/delivery/{id}/plan` | Preview (`confirm` false) or save (`confirm` true + `preview_hash`) a delivery plan |
| POST | `/api/delivery/{id}/action` | `release`, `start`, `finish_step`, `return_step`, `block`, `unblock`, `evidence`, `complete` |
| POST | `/api/delivery/{id}/evidence` | Upload a screenshot (multipart field `file`) |
| GET | `/api/delivery/files/{id}` | Screenshot image (permission-checked) |

## Record types

`client`, `project` (engagement / retainer / WPD), `task` (deliverable), `campaign`, `agreement`, `report`, `connection`, `automation`. Type-specific fields live in `data`; see the create / edit forms in `mobile/src/forms/RecordForm.js` for every field and its default.

## Bootstrap payload

`GET /api/bootstrap` returns everything the signed-in person may see: `user` (`id`, `name`, `client`, `client_id`, `portal_sections`), `permissions` (`manage`, `finance`, `team`, `settings`), `records`, `team`, `ledger`, `time`, `timer`, `settings`, `jobs`, `audit`, `delivery_config`, `profile`, `approval_flows`, `templates`, `version` and `csrf`. Both apps reload it after every change.

## Images

`/api/media/{id}` (profile photos) and `/api/delivery/files/{id}` (evidence screenshots) need the same authentication. The mobile app sends the bearer header with image requests.

## Example (curl)

```bash
API=http://localhost:8000/api
CH=$(curl -s -X POST $API/auth/request -H 'Content-Type: application/json' -d '{"email":"admin@onespace.local"}' | python -c 'import sys,json;print(json.load(sys.stdin)["challenge"])')
# read the code from backend/data/mail.log (or your inbox)
TOKEN=$(curl -s -X POST $API/auth/verify -H 'Content-Type: application/json' -d "{\"challenge\":\"$CH\",\"code\":\"123456\",\"client\":\"mobile\"}" | python -c 'import sys,json;print(json.load(sys.stdin)["token"])')
curl -s $API/bootstrap -H "Authorization: Bearer $TOKEN" | head -c 400
curl -s -X POST $API/timer -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"action":"start","task_id":7}'
```

## Roles and HR (0.5)

`GET /api/bootstrap` now also returns:

- `user.role`: `admin` (Main Admin), `hr`, `head` (Team Head), `member` (Team Member) or `client`, plus `user.team`, `user.reports_to` and `user.job_title`.
- `permissions.hr` and `permissions.head`.
- `hr`: `{ "role", "leave_waiting", "scope_ids" }`. `leave_waiting` is the number of leave requests the signed-in person can decide.
- Each `team[]` entry also has `role`, `owner`, `team`, `reports_to` and `job_title`.

| Role | Based on | Sees |
|---|---|---|
| Main Admin | owner or `onespace_admin` | everything, plus roles, audit trail and settings |
| HR | `onespace_hr` (new) | employees, everyone's attendance and leave, leave types and rules |
| Team Head | `onespace_manager` | own team (direct reports): attendance, leave approvals, workload |
| Team Member | `onespace_member` | own tasks, attendance and leave |

Finance (`onespace_finance`) stays an add-on. `POST /api/team` accepts `team`, `reports_to`, `job_title` and `finance: true` (Main Admin only). HR can add and edit people but cannot create a Main Admin. Reporting loops are refused.

All HR routes need an agency account. Times are stored in UTC (`2026-12-03T04:12:00Z`). Dates are local dates in the settings time zone (Asia/Kolkata by default).

| Method and path | Body or query | Notes |
|---|---|---|
| `POST /api/hr/attendance/punch` | `{"type": "in"\|"out", "lat"?, "lng"?, "source": "web"\|"mobile"}` | No double punch-in; no punch-out without an open punch-in (`409`). Location is optional. |
| `GET /api/hr/attendance/today` | — | `me` (logs, total minutes, `punched_in`), `team` (by scope), `counts`, `rules`, `scope`: `all`, `team` or `self` |
| `GET /api/hr/attendance?date=YYYY-MM-DD` | — | Daily summary rows for everyone in scope |
| `GET /api/hr/leave/balance?employee_id=&year=` | — | Defaults to yourself; others need scope |
| `POST /api/hr/leave/apply` | `{"type": "CL", "from": "2026-12-07", "to": "2026-12-09", "reason"}` | Counts working days. Refuses leave over the balance (LOP excepted; pending requests reserve balance), overlapping dates (`409`) and ranges that cross a year boundary. Returns `LV-0000001`-style codes. Routed to `reports_to`; HR when none is set. |
| `GET /api/hr/leave/requests?status=&scope=mine` | — | `requests` (with `can_decide`), `counts` by status, `waiting_for_me` |
| `POST /api/hr/leave/requests/{id}/decision` | `{"action": "approve"\|"reject"\|"cancel", "note"}` | Approver or HR/Main Admin decides; nobody decides their own. A note is required to reject. Approve deducts the balance; reject changes nothing. Cancel is for your own pending request. |
| `GET /api/hr/leave/types` / `POST /api/hr/leave/types` | `{"code", "name", "yearly_quota", "carry_forward", "unlimited", "deduct", "active"}` | Saving is for HR and Main Admin only |
| `POST /api/hr/rules` | `{"day_start": "09:30", "late_grace": 15, "working_days": [0,1,2,3,4,5]}` | HR and Main Admin only. Late in = first punch after day start + grace. Days are Mon=0 … Sun=6. |
| `GET /api/hr/overview` | — | Attendance today, own balance, leave waiting for you, own recent requests |

Every punch, leave request, decision, leave type change and rule change is written to the Audit trail.

New tables (created automatically on start): `attendance_logs`, `attendance_daily`, `leave_types`, `leave_balances`, `leave_requests`. The `users` table gains `team` and `reports_to`, added in place with existing data kept.

## Quick actions (0.6)

All need a signed-in agency user. "HR" means Main Admin or HR. Timestamps are UTC; dates are Asia/Kolkata.

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/hr/holidays?year=` | all | list, `next`, `optional_allowed`, `optional_used`, `can_edit` |
| POST | `/api/hr/holidays` | HR | `{id?, name, date, kind: national\|company\|optional, delete?}` |
| POST | `/api/hr/holidays/{id}/pick` | all | `{pick: true\|false}` — max 2 optional a year |
| POST | `/api/hr/salary` | HR | `{employee_id, basic, hra, special, pf_percent, professional_tax, tds}` |
| GET | `/api/hr/payroll?month=YYYY-MM` | HR | rows with status `no_salary`, `not_generated`, `draft`, `published` |
| POST | `/api/hr/payroll/generate` · `/publish` | HR | `{month}` |
| GET | `/api/hr/payslips?employee_id=` | self / HR | published payslips |
| GET | `/api/hr/payslips/{id}` | self / HR | includes `print_url` (signed, short-lived) |
| GET | `/api/hr/payslips/{id}/print?t=` | link | printable HTML payslip |
| GET | `/api/hr/documents` | all | `documents`, `needs_action`, `to_verify` (HR) |
| POST | `/api/hr/documents/upload` | all | multipart: `file`, `id?` (requested doc), `title`, `category`, `employee_id` (HR), `ack_required` |
| POST | `/api/hr/documents/request` | HR | `{employee_id, title, due_date?, note?}` |
| POST | `/api/hr/documents/{id}/review` | all / HR | `{action: acknowledge\|verify\|return\|delete, note?}` |
| GET | `/api/hr/documents/{id}/link` | owner / HR | `{url}` signed link to the file |
| GET | `/api/hr/opinions` | all | `polls`, `ideas`, `can_manage` |
| POST | `/api/hr/opinions` | HR | create poll/survey `{kind, title, options \| questions, closes_on?, anonymous}` or `{id, close: true}` |
| POST | `/api/hr/opinions/{id}/answer` | all | `{answers: [...]}` one per question |
| POST | `/api/hr/ideas` | all | create `{title, body, anonymous}`, vote `{id, vote}`, status (HR) `{id, status}` |

`/api/bootstrap` → `hr.quick` carries badge counts: `documents`, `opinions`, `payslip_new`, `next_holiday`.

## Leave management (0.7)

Request kinds: `leave` (LV-0000000), `cancel` (a cancellation of approved leave, also LV-), `compoff` (CO-0000000).
Each request has an approval chain in `leave_approvals`: Team Head (step 1), then HR (step 2, `approver_id` 0 = any HR / Main Admin). Without a Team Head there is one HR step. Step statuses: `pending`, `waiting`, `approved`, `rejected`, `skipped`.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/hr/leave/balance?year=` | each type has `balance`, `availed`, `pending`, `exempt`; CO adds `next_expiry` |
| GET | `/api/hr/leave/days?from=&to=&day_type=full\|half` | `{days}` for the signed-in person: week offs and holidays skipped |
| POST | `/api/hr/leave/apply` | `{type, from, to, day_type, reason*, new_contact, contact_phone, contact_address}`; 422 short balance (LOP/WH exempt), 409 overlap |
| GET | `/api/hr/leave/requests?status=&scope=mine\|team&kind=leave\|cancel\|compoff&page=&per_page=` | `requests`, `counts`, `total`, `has_more`; each request has `steps`, `step_now`, `approver_name`, `can_decide`, `can_delete`, `can_request_cancel`, `cancel_pending` |
| GET | `/api/hr/leave/requests/{id}` | the request plus `timeline` [{step, name, initials, role, status, remark, decided_at, decided_by_name}] |
| POST | `/api/hr/leave/requests/{id}/decision` | `{action: approve\|reject\|delete\|cancel, note?}`: approve moves to the next step, and the last approval applies the request |
| POST | `/api/hr/leave/requests/{id}/cancel-request` | `{reason?}` on your own approved leave that is not over yet |
| GET | `/api/hr/leave/approvals` | requests waiting for you, `waiting`, `done_this_month` |
| POST | `/api/hr/leave/compoff` | `{date, day_type, reason*}`: a past week off or holiday you worked |
| GET | `/api/hr/leave/compoff` | `{available, used, earned, next_expiry, expiry_days}` |
| POST | `/api/hr/rules` | adds `leave_chain` (`head_hr` \| `head`), `co_expiry_days`, `skip_holidays`, `balance_exempt` [codes] |

## Attendance requests and reports (0.8)

Request kinds and codes: `late_early` (LE-), `regularize` (MIS-), `overtime` (OT-), `break` (BP-). Each has an approval chain in `att_approvals`: Team Head, then HR. Times are local `HH:MM`.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/hr/attendance/summary` | `limits`, `used` this month, `pending` per kind, `waiting_for_me`, `team` {in,total} for heads/HR, `shift` |
| GET | `/api/hr/attendance/report?from=&to=&employee_id=` | `days` [{date, status, first_in, last_out, worked/late/short/break/overtime_minutes, shift}] and `totals`; up to 92 days; yourself or people in your scope |
| GET | `/api/hr/attendance/day?date=&employee_id=` | one day plus `logs` (with location for yourself/HR), `requests`, `can_regularize` |
| POST | `/api/hr/attendance/requests` | `{kind, date, reason*}` plus: late_early `{sub_type: late\|early\|both, from_time, to_time}`; regularize `{as_per_shift}` or `{punches: [{type: in\|out, time}]}`; overtime/break `{from_time, to_time}` |
| GET | `/api/hr/attendance/requests?kind=&status=&scope=mine\|team&page=&per_page=` | `requests`, `counts`, `has_more` |
| GET | `/api/hr/attendance/requests/{id}` | with `timeline` |
| POST | `/api/hr/attendance/requests/{id}/decision` | `{action: approve\|reject\|delete, note?}` |
| GET | `/api/hr/attendance/approvals` | waiting for you, `counts` per kind |
| GET/POST | `/api/hr/shifts` | list (with people and their shift) / save `{id?, code, name, start_time, end_time, active}` (HR) |
| POST | `/api/hr/shifts/assign` | `{employee_id, shift_id}` (HR) |
| POST | `/api/hr/attendance/rules` | `late_early_limit`, `regularize_limit`, `regularize_days`, `break_limit_minutes`, `ot_min_minutes`, `required_minutes` (HR) |

`/api/bootstrap` → `hr.att_waiting` is the attendance approval count.
