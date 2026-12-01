# Onespace API reference (0.4.0)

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
