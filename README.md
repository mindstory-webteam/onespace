# Onespace 0.8.2 — Python API + React web + React Native mobile

Onespace is an agency workspace for clients, engagements, deliverables, approvals, agreements, client funds, time, monthly billing, reports and a client portal. This project is the **WordPress plugin rebuilt as a Python API with two front ends**:

| Part | Technology | Folder |
|---|---|---|
| API backend | Python 3.10+, FastAPI, Uvicorn, SQLite | `backend/` |
| Web frontend | React 18, Vite 5 | `frontend/` |
| Mobile app (Android & iOS) | React Native, Expo SDK 58, Expo Router | `mobile/` — see [mobile/README.md](mobile/README.md) |
| API reference | Markdown + live OpenAPI at `/api/docs` | [docs/API.md](docs/API.md) |

The frontend keeps the original design. It uses the plugin's `app.css` unchanged, with the same markup, class names, logo and favicon, so every screen looks as it did before. The mobile app follows the same design system (colours, type, badges, cards) adapted for phones; its approved designs are at https://claude.ai/artifact/1yoWvms6xjgJWvNLwnS4Vi.

---

## What's new in 0.8: attendance redesign and requests

The Attendance page follows the "18 · App · Attendance (new)" designs, **Option B · Month calendar** with **tap a day**.

- **Mobile Attendance**:
  - A punch strip (punch in or out, with location if allowed) and a month calendar coloured by day: present, late or short, leave, absent, holiday, week off.
  - Month totals (present, late, absent, overtime) and an alert for the last short or absent day, with Regularize.
  - Request tiles with pending badges: Late in / early out, Regularize, Report, Overtime, Break, and Team report (Team Head, HR and Main Admin).
  - Today's logs.
  - **Tapping a day** opens a sheet with in, out, worked, late or short, every punch, the requests for that day, and Late in / early out and Regularize buttons.
- **Requests** (Team Head approves, then HR; monthly limits are set by HR):
  - **Late in / early out (LE-)**: arrive later and/or leave earlier on a date. Approved ones are not marked late or short. 3 a month.
  - **Regularization (MIS-)**: correct the punches of a day in the last 30 days, using "As per shift time" or your own log in and log out pairs. Once approved, they replace that day's punches; the old punches are kept in the Audit trail. 3 a month.
  - **Overtime (OT-)**: time after your shift end, at least 30 minutes and inside your punched time. Shown in reports.
  - **Break permission (BP-)**: hours off inside your shift. Approved breaks are not counted as shortage. 4 hours a month.
- **My requests**: every request in one list, filtered by type and Pending / Approved / Rejected, with a ⋮ menu to view or delete. The detail shows the approval timeline.
- **Report**: Today, Week or Month, with average in and out, worked, shortage, present, late, absent, leave and overtime, and a detailed day-by-day list.
- **Team report**: present, on leave, late in and not in for any date. Tap a person for their report.
- **Approvals**: one queue for all four request types, with Approve and Reject (optional remark).
- **Shifts and limits** (web, HR): add shifts (S1, S2…), assign one per person, and set the monthly limits and required minutes per day.
- **Web Attendance page**: the existing summary and punch card, plus Attendance requests (with Approval), the monthly report (with Regularize) and Shifts & limits.

Database: new tables only (`shifts`, `employee_shifts`, `att_requests`, `att_approvals`), created automatically on start. Existing attendance data is unchanged. Approved regularizations replace that day's punches.

## What's new in 0.7: leave management

A full leave module on web and mobile, following the "17 · App · Leave management" designs.

- **Leave home**:
  - Three tabs: Leave application, Leave cancellation and Comp-off.
  - A balance table (Balance in green, Availed in red) and Pending / Approved / Rejected filters.
  - Each request shows its LV-0000000 code, reason, dates and type tag (for example SL:1), with a ⋮ menu: View, Request cancellation, Delete.
  - Pull to refresh, infinite scroll, loading skeleton, and empty and offline states.
  - An **Approval** button with a red count, for approvers only.
- **Apply leave**:
  - Leave type with its live balance, From → To dates and Full day / Half day (half day only for a single date).
  - A days counter that skips week offs and holidays, a required reason, and optional contact details while away.
  - Inline errors for missing fields, short balance (LOP and work from home are exempt) and overlapping dates.
- **Approval chain**: the Team Head approves first, then HR. Without a Team Head the request goes straight to HR, and a rejection at any step ends it. The remark is optional. The leave detail shows the timeline: who approved and when, who is waiting, and any rejection remark.
- **Delete**: your own request, while it is still pending (with a confirmation).
- **Cancellation**: cancelling approved leave goes through the same approvers. Once approved, the days return to your balance.
- **Comp-off**: request comp-off for a week off or holiday you worked. Once approved, it credits a CO balance that expires after 60 days (configurable), and you take it with Apply leave → Comp-off.
- **HR rules** (web → Leave → Attendance rules):
  - Approval chain: Team Head then HR, or Team Head only.
  - Comp-off expiry.
  - Whether holidays count as leave days.
  - Which leave types are not limited by balance.

Database: new columns are added to `leave_requests` and a new `leave_approvals` table is created automatically on start. Existing requests keep working and show their single approver. A reason is now required when applying for leave.

## What's new in 0.6: quick actions

Every home screen (web and mobile, all four roles) now has a **Quick actions** grid: Leave, Attendance, Payslip (Payroll for HR), Documents, Opinions and Holidays, plus a "next holiday" strip and a "View all" page.

- **Holidays** — national, company and optional holidays. Each person picks up to 2 optional days a year. Holidays are skipped when leave days are counted.
- **Payroll and payslips** — HR enters each person's monthly salary (basic, HRA, special allowance, PF %, professional tax, TDS), generates drafts and publishes. Loss-of-pay comes from approved LOP leave. People see only their own published payslips and can open a printable PDF.
- **Documents** — employees upload ID proofs (PDF/JPG/PNG/WebP, up to 10 MB); HR verifies or returns them, requests documents and publishes company policies that people acknowledge. Files open through short-lived signed links.
- **Opinions** — HR posts polls and surveys (one answer per person, changeable until closed); anyone can share ideas and upvote them.

The database upgrades itself on start (new tables only; no existing table changes). Mobile needs a new native build for `expo-document-picker`.

## What's new in 0.5: roles and HR (phase 1)

- **Four roles**, each with its own menu, home screen and permissions, on web and mobile: **Main Admin**, **HR** (new), **Team Head** and **Team Member**. Finance stays an add-on and the client portal is unchanged.
- **People** now have a team, a reporting manager ("Reports to") and a job title. Set these in People, or in Roles & permissions (Main Admin).
- **Attendance:** punch in and out with a live "Total hours today" timer. Location is optional. Times are stored in UTC and shown in India time. Late in is the first punch after the day start plus a grace period.
- **Leave:** CL, SL, LOP, WH and WO balances; apply; overlap and balance checks. Requests go to the reporting manager, or to HR when no manager is set. Pending, Approved and Rejected tabs. Approval deducts the balance. HR configures leave types and attendance rules.
- Every HR action is written to the Audit trail. Payroll, Claims and Policies appear as "coming later".
- API details are in [docs/API.md](docs/API.md#roles-and-hr-05). New tables are created automatically when the server starts.

## Contents

1. [How it fits together](#1-how-it-fits-together)
2. [Project files](#2-project-files)
3. [Requirements](#3-requirements)
4. [Quick start (copy and paste)](#4-quick-start-copy-and-paste)
5. [Step-by-step installation](#5-step-by-step-installation)
6. [Running the project](#6-running-the-project)
7. [First sign-in](#7-first-sign-in)
8. [Sample data and command-line tools](#8-sample-data-and-command-line-tools)
9. [Configuration reference](#9-configuration-reference)
10. [Email (SMTP) setup](#10-email-smtp-setup)
11. [Database](#11-database)
12. [Roles and permissions](#12-roles-and-permissions)
13. [API reference](#13-api-reference)
14. [Testing](#14-testing)
15. [Deploying to a server](#15-deploying-to-a-server)
16. [Updating](#16-updating)
17. [Differences from the WordPress plugin](#17-differences-from-the-wordpress-plugin)
18. [Troubleshooting](#18-troubleshooting)
19. [Mobile app (Android & iOS)](#19-mobile-app-android--ios)

---

## 1. How it fits together

```
 Browser ──► React app (frontend)
              │  every request goes to /api/...  (same origin, session cookie + CSRF header)
              ▼
            FastAPI (backend/app/main.py)
              │  permissions, workflows, validation (policy.py, workflow.py, delivery.py, ...)
              ▼
            SQLite database  backend/data/onespace.sqlite3
```

- **Development:** two processes. Vite serves React on port **5173** and forwards `/api` to FastAPI on port **8000**.
- **Single-server / production:** build React once (`npm run build`). FastAPI then serves the built app and the API together on port **8000**.

---

## 2. Project files

```
onespace-app/
├── README.md                      this guide
├── .gitignore
├── backend/
│   ├── requirements.txt           pinned Python dependencies
│   ├── .env.example               configuration template (copy to .env)
│   ├── app/
│   │   ├── __init__.py            version number
│   │   ├── main.py                FastAPI app: every /api route, cookies, CSRF, background worker, serves the built frontend
│   │   ├── config.py              reads .env (data folder, secret key, SMTP, cookies, worker interval)
│   │   ├── db.py                  SQLite schema (all tables), connection, transactions
│   │   ├── security.py            users, roles → capabilities, sessions
│   │   ├── auth.py                email one-time-code sign-in and rate limits
│   │   ├── policy.py              who can read/write which records and fields; client portal rules
│   │   ├── store.py               records, settings, audit trail, client duplicate rules
│   │   ├── api_core.py            bootstrap, record save, client decisions, ledger, time, timer, people, settings, report snapshots
│   │   ├── workflow.py            named sequential approvals, agreement templates, revisions
│   │   ├── delivery.py            delivery plans, working calendar, step handovers, evidence, screenshots, WPD, monthly slots
│   │   ├── automation.py          automation rules, job queue, webhooks, encrypted credentials
│   │   ├── account.py             profile, profile photo, email change, monthly billing, audit list
│   │   ├── images.py              JPEG/PNG/WebP validation for uploads
│   │   ├── mailer.py              email via SMTP, ZeptoMail or Brevo API; console + data/mail.log when off or failing
│   │   └── cli.py                 command-line tools (create-admin, seed-demo, tick, list-users)
│   └── tests/
│       ├── conftest.py            isolated temporary database for tests
│       └── test_api.py            end-to-end API test suite
└── frontend/
    ├── package.json               React/Vite dependencies and scripts
    ├── package-lock.json          exact dependency versions
    ├── vite.config.js             dev server (port 5173) and /api proxy to the backend
    ├── index.html                 page shell (title, favicon, #app)
    ├── public/favicon.svg
    └── src/
        ├── main.jsx               starts React
        ├── App.jsx                sign-in gate, sidebar, top bar, #hash routing, dialogs, toasts
        ├── Login.jsx              email code sign-in page
        ├── ui.jsx                 shared building blocks (badges, buttons, stats, inputs, forms)
        ├── actions.jsx            functions that open dialogs
        ├── app.css                the original Onespace stylesheet (unchanged)
        ├── mindstory-logo.png
        ├── lib/api.js             API client (cookies, CSRF, uploads)
        ├── lib/format.js          dates, money, labels, form helpers, CSV export
        ├── pages/                 Home, Clients, Work, Records (Performance/Agreements/Reports), Funds,
        │                          People (People/Time), Settings, Approvals, Billing, Profile, Audit, Common
        ├── dialogs/               Details, RecordEditor, Misc (people/funds/time/workflow/flows/templates/billing),
        │                          AgreementPreview
        └── delivery/              Pages (My work, Monthly delivery, Needs attention), Detail, Dialogs
```

Folders created when you install or run: `backend/.venv/` (Python packages), `backend/data/` (database, `secret.key`, `mail.log`), `frontend/node_modules/` (JavaScript packages) and `frontend/dist/` (built app). Do not edit or share these.

---

## 3. Requirements

| Tool | Version | How to check | Download |
|---|---|---|---|
| Python | 3.10 – 3.13 | `python --version` (Windows) / `python3 --version` (macOS, Linux) | https://www.python.org/downloads/ |
| Node.js | 18 or newer (LTS recommended) | `node --version` | https://nodejs.org/ |
| npm | comes with Node.js | `npm --version` | — |

- **Windows:** in the Python installer, tick **"Add python.exe to PATH"**.
- **Linux (Debian/Ubuntu):** also install the venv module with `sudo apt install python3-venv`.
- You do not need a database server, PHP or WordPress.

---

## 4. Quick start (copy and paste)

Unzip the project, open a terminal in the `onespace-app` folder, and run the block for your system.

**macOS / Linux**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```
Open a **second** terminal in `onespace-app`:
```bash
cd frontend
npm install
npm run dev
```

**Windows (PowerShell)**
```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --reload --port 8000
```
Open a **second** PowerShell window in `onespace-app`:
```powershell
cd frontend
npm install
npm run dev
```

Then open **http://localhost:5173** and follow [First sign-in](#7-first-sign-in).

---

## 5. Step-by-step installation

### 5.1 Backend

1. Open a terminal and go to the backend folder:
   ```
   cd path/to/onespace-app/backend
   ```
2. Create a virtual environment, which keeps this project's Python packages separate:
   - macOS / Linux: `python3 -m venv .venv`
   - Windows: `python -m venv .venv`
3. Activate it. You must do this in every new terminal before running backend commands. Your prompt then shows `(.venv)`:
   - macOS / Linux: `source .venv/bin/activate`
   - Windows PowerShell: `.venv\Scripts\Activate.ps1`
   - Windows Command Prompt: `.venv\Scripts\activate.bat`

   If PowerShell refuses to run the script, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, answer `Y`, and try again.
4. Install the dependencies:
   ```
   pip install -r requirements.txt
   ```
   This installs fastapi 0.115.6, uvicorn 0.32.1, python-multipart, httpx, cryptography, pillow, tzdata, python-dotenv and pytest.
5. Create your configuration file:
   - macOS / Linux: `cp .env.example .env`
   - Windows: `copy .env.example .env`
6. Open `.env` in a text editor and set `ONESPACE_ADMIN_EMAIL` to the email you want to sign in with. Every other value can stay as it is for local use. See [Configuration reference](#9-configuration-reference).

### 5.2 Frontend

1. Open a second terminal and go to the frontend folder:
   ```
   cd path/to/onespace-app/frontend
   ```
2. Install the dependencies (react 18.3.1, react-dom, vite 5.4.11, @vitejs/plugin-react):
   ```
   npm install
   ```

---

## 6. Running the project

### 6.1 Development mode (recommended while working on it)

| Terminal | Folder | Command |
|---|---|---|
| 1 | `backend/` (venv activated) | `uvicorn app.main:app --reload --port 8000` |
| 2 | `frontend/` | `npm run dev` |

Open **http://localhost:5173**. Changes to React files reload the page instantly, and changes to Python files restart the backend automatically (`--reload`).

To stop either one, press `Ctrl + C` in its terminal.

### 6.2 Single-server mode (one port, like production)

```bash
cd frontend
npm run build                    # creates frontend/dist
cd ../backend
# activate the venv as in 5.1 step 3, then:
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open **http://localhost:8000**. FastAPI serves the React app and the API together.

Build the frontend **before** starting the backend. The backend only serves `frontend/dist` if it exists when it starts. After a new build, restart the backend.

### 6.3 Useful addresses

| Address | What it is |
|---|---|
| http://localhost:5173 | React app (development mode) |
| http://localhost:8000 | React app + API (single-server mode) |
| http://localhost:8000/api/health | Backend health check: `{"ok":true,"version":"0.8.2"}` |
| http://localhost:8000/api/docs | Interactive API documentation (Swagger UI) |

---

## 7. First sign-in

1. The first time the backend starts, it creates the **owner administrator** from `ONESPACE_ADMIN_EMAIL` (default `admin@onespace.local`). The terminal shows:
   ```
   [onespace] Created the first administrator: admin@onespace.local
   ```
2. On the sign-in page, type that email and click **Send sign-in code**.
3. Until SMTP is configured, the email is **printed in the backend terminal** and also appended to `backend/data/mail.log`:
   ```
   ================================================================
   EMAIL (not sent: SMTP_HOST is empty)
   To: admin@onespace.local
   Subject: Your Onespace sign-in code

   Your Onespace code is: 482913
   ```
4. Type the 6-digit code into the page and click **Verify & sign in**.

Codes expire after 10 minutes and work once. You can request one code per email per minute, and six per hour. These limits come from the original plugin.

To add people, go to **People → + Add person**. Each person signs in the same way with their own email. Client portal users also need **Portal access: Active** on their client's profile.

---

## 8. Sample data and command-line tools

Run these in `backend/` with the virtual environment activated.

| Command | What it does |
|---|---|
| `python -m app.cli seed-demo` | Loads sample data into a database **without clients**: 3 clients, engagements, 8 deliverables (one planned and released), 2 campaigns, a sent agreement, a published report, funds, time entries, approval routes and 4 people |
| `python -m app.cli create-admin --email you@agency.com --name "Your Name"` | Creates an owner administrator, or promotes an existing account |
| `python -m app.cli list-users` | Lists all accounts and their roles |
| `python -m app.cli tick` | Runs the background jobs now: retainer slot preparation, overdue checks and automation jobs |

Sample accounts created by `seed-demo` (codes appear in the backend terminal):

| Email | Role |
|---|---|
| `anna@example.test` | Team member (has a released delivery step in **My work**) |
| `rohan@example.test` | Account / project manager (first agreement approver) |
| `neel@example.test` | Team member |
| `mira@example.test` | Client portal user for **Aster Living** |

---

## 9. Configuration reference

All settings live in `backend/.env`. Restart the backend after changing it.

| Setting | Default | Purpose |
|---|---|---|
| `ONESPACE_DATA_DIR` | `./data` | Folder for the database, `secret.key` and `mail.log`. Relative to `backend/` |
| `ONESPACE_SECRET_KEY` | *(empty)* | Signs sessions, hashes codes and encrypts integration tokens. If empty, a random key is generated once and kept in `data/secret.key`. Keep it stable: changing it signs everyone out and makes saved integration tokens unreadable |
| `ONESPACE_ADMIN_EMAIL` | `admin@onespace.local` | Owner administrator created on first start (only when no users exist) |
| `ONESPACE_ADMIN_NAME` | `Administrator` | Display name of that administrator |
| `ONESPACE_DEMO_OTP` | `0` | `1` = demo sign-in: the code is shown on the login screen (web and app) instead of emailed. Only for demos; anyone who knows a registered email can sign in |
| `EMAIL_PROVIDER` | *(empty)* | `smtp`, `zeptomail`, `brevo` or `log`. Empty = `smtp` if `SMTP_HOST` is set, otherwise `log` |
| `EMAIL_API_KEY` | *(empty)* | ZeptoMail Send Mail token or Brevo API key (API providers send over HTTPS) |
| `EMAIL_API_URL` | *(provider default)* | Optional override of the API endpoint |
| `EMAIL_FROM` | value of `SMTP_FROM` | Sender shown on emails |
| `SMTP_HOST` | *(empty)* | Mail server. Empty (and no API provider) means emails are printed to the console and `data/mail.log` instead of sent |
| `SMTP_PORT` | `587` | Mail server port |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | *(empty)* | Mail server login |
| `SMTP_FROM` | `Onespace <no-reply@onespace.local>` | Sender shown on emails |
| `SMTP_SECURITY` | `starttls` | `starttls` (port 587), `ssl` (port 465) or `none` |
| `ONESPACE_COOKIE_SECURE` | `0` | Set to `1` when the site is served over HTTPS |
| `ONESPACE_CORS_ORIGINS` | *(empty)* | Comma-separated origins allowed to call the API from another domain. Not needed with the Vite proxy or single-server mode |
| `ONESPACE_TICK_SECONDS` | `3600` | How often the background worker runs (retainer slots, overdue checks, automation jobs). `0` turns it off |

Frontend setting (optional): when starting the dev server, `ONESPACE_API_URL` points the `/api` proxy at a backend on another address. The default is `http://127.0.0.1:8000`.
- macOS / Linux: `ONESPACE_API_URL=http://127.0.0.1:8001 npm run dev`
- Windows PowerShell: `$env:ONESPACE_API_URL="http://127.0.0.1:8001"; npm run dev`

---

## 10. Email (SMTP) setup

Test any setup with `python -m app.cli test-email --to you@company.com` (on a server installed with the kit: `onespace-cli test-email --to …`). If sending fails, the message is also written to `data/mail.log`, so a sign-in code is never lost.

**Hosts that block SMTP ports.** DigitalOcean Droplets block ports 25, 465 and 587, so SMTP times out there. Use an HTTPS email API instead (details in [deploy/DEPLOY.md](deploy/DEPLOY.md), step 4):

```
EMAIL_PROVIDER=brevo          # or zeptomail (Zoho)
EMAIL_API_KEY=your-api-key
EMAIL_FROM=Onespace <web@yourcompany.com>
```

**SMTP.** Where SMTP ports are open (your PC, most other hosts), fill in the SMTP lines in `backend/.env` and restart the backend. Examples:

**Gmail / Google Workspace.** Create an App Password under Google Account → Security → 2-Step Verification → App passwords.
```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURITY=starttls
SMTP_USERNAME=you@gmail.com
SMTP_PASSWORD=your-16-character-app-password
SMTP_FROM=Onespace <you@gmail.com>
```

**Microsoft 365 / Outlook**
```
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_SECURITY=starttls
SMTP_USERNAME=you@yourdomain.com
SMTP_PASSWORD=your-password
SMTP_FROM=Onespace <you@yourdomain.com>
```

**Local mail catcher (Mailpit or MailHog) for testing**
```
SMTP_HOST=127.0.0.1
SMTP_PORT=1025
SMTP_SECURITY=none
```

If sending fails, the reason is logged in the backend terminal. Sign-in still shows the standard message, so it doesn't reveal which emails have accounts.

---

## 11. Database

- **Engine:** SQLite. The file is `backend/data/onespace.sqlite3`, created automatically, in WAL mode. Nothing to install.
- **Tables** (created on first start; defined in `backend/app/db.py`):

| Table | Holds |
|---|---|
| `users` | People, roles, linked client, capacity, verified email, phone, job title, photo |
| `sessions` | Signed-in browser sessions (hashed tokens, CSRF tokens, expiry) |
| `auth` | Pending sign-in / email-change codes and rate-limit counters |
| `records` | Clients, engagements (projects/retainers), deliverables, campaigns, agreements, reports, automations, connections. Versioned, details stored as JSON |
| `ledger` | Client funds: deposits, spend, tax, refunds, reversals (amounts in minor units) |
| `time`, `timers` | Logged time and running timers |
| `audit` | Audit trail of every change, sign-in and sign-out |
| `jobs` | Automation job queue |
| `files` | Evidence screenshots (stored in the database) |
| `media` | Profile photos |
| `options` | Agency settings, approval flows, agreement templates, delivery workflows and calendar |

- **Backup:** stop the backend and copy the whole `backend/data/` folder.
- **Restore:** stop the backend and put the copied `data/` folder back.
- **Start fresh:** stop the backend and delete `backend/data/onespace.sqlite3`, `onespace.sqlite3-wal` and `onespace.sqlite3-shm`. Keep `secret.key` if you want existing integration tokens to stay readable.

---

## 12. Roles and permissions

| Role | Can do |
|---|---|
| **Owner administrator** (first admin) | Everything; cannot be edited from the People screen |
| **Agency administrator** | Everything: clients, delivery, funds, billing, people, settings, audit trail, automations, integrations |
| **Account / project manager** | Manage clients, engagements, deliverables, plans, releases, agreements and reports; approve when named in an approval flow |
| **Finance** | Client funds ledger, monthly billing, agreements and reports; read clients, engagements and campaigns |
| **Team member** | See and work on assigned deliverables and steps, log time; no fees, money or settings |
| **Client** | Client portal only: their own shared records, approve work, accept or request changes to agreements, view published reports and (if enabled) funds |

Approvals follow the named people configured in **Settings → Approval flows**. Client approval is only recorded through the client portal.

---

## 13. API reference

All endpoints are under `/api`. Apart from sign-in and health, they need either a signed-in session cookie (`onespace_session`, web) or an `Authorization: Bearer <token>` header (mobile; obtained from `/api/auth/verify` with `"client": "mobile"`, no CSRF header needed). Full details: [docs/API.md](docs/API.md). Every `POST` must also send the header `X-CSRF-Token` with the `csrf` value returned by `GET /api/bootstrap`. Errors return `{"code": "...", "message": "...", "data": {"status": 4xx}}`. Full interactive documentation is at `/api/docs`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| POST | `/api/auth/request` | Request a sign-in code `{email}` |
| POST | `/api/auth/verify` | Verify `{challenge, code}`; sets the session cookie. With `client: "mobile"` returns `{token, expires_in, user}` instead |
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

---

## 14. Testing

Backend test suite (uses its own temporary database, so your data is untouched):

```bash
cd backend
# activate the venv, then:
python -m pytest -q
```

Expected result: `24 passed`. The 24 scenarios (about 110 checks) cover: anonymous access, CSRF, people, client duplicate rules, validation and optimistic locking, approval flows, engagement activation, retainer generation, member restrictions, delivery planning and steps, internal approval and sharing, client sign-in codes (wrong code, replay, browser binding), client decisions, evidence upload and completion, report snapshots and screenshot privacy, the agreement lifecycle and WPD, ledger rules, time and timers, billing, connection encryption, automations, delivery config validation, profile photo and email change, the audit trail and logout.

Frontend build check:

```bash
cd frontend
npm run build
```

Expected result: `✓ built in ...` with no errors.

---

## 15. Deploying to a server

A ready-made deployment kit for Ubuntu servers (tested for the DigitalOcean droplet 64.227.171.209) is in [`deploy/`](deploy/DEPLOY.md). From the extracted project folder on the server:

```bash
sudo bash deploy/setup.sh --admin-email web@mindstory.in --admin-name "Mindstory Admin"
# later, with a domain pointed at the server (adds free HTTPS):
sudo bash deploy/setup.sh --domain onespace.myndpixel.com --admin-email web@mindstory.in
```

It installs Python, nginx and the firewall, runs the API as a systemd service (one worker, on 127.0.0.1:8000, with the real client IP passed through from nginx), serves the web dashboard, keeps configuration in `/etc/onespace/onespace.env` and data in `/var/lib/onespace`, and backs the database up daily. Full step-by-step instructions, email setup, HTTPS, restore and troubleshooting: [deploy/DEPLOY.md](deploy/DEPLOY.md).

Other servers: run the backend with one worker behind any HTTPS reverse proxy, as `deploy/onespace.service` and `deploy/nginx-onespace.conf` show, set `ONESPACE_COOKIE_SECURE=1` once HTTPS is on, and back up the data folder.

---

## 16. Updating

On a server installed with the kit: upload and extract the new release, then run `sudo bash deploy/update.sh` from it. It backs up the database, replaces the code, reinstalls dependencies and restarts; configuration and data are kept.

Manual installs:

1. Stop the backend and back up `backend/data/`.
2. Replace everything **except** `backend/data/` and `backend/.env` with the new release.
3. `pip install -r requirements.txt` in the backend venv; `npm install && npm run build` in `frontend/` for single-server mode.
4. Start the backend again. Missing tables are created automatically.

---

## 17. Differences from the WordPress plugin

- **Sign-in:** email one-time codes, as before. WordPress password sign-in (`wp-login.php`) no longer exists; add administrators with `python -m app.cli create-admin`.
- **Features that needed a configured WordPress server now work locally:** sign-in and verification emails (console or SMTP), profile photo and screenshot uploads, integration tests, automations (hourly worker or **Run pending jobs**), **Print / save PDF** and **Export CSV**.
- **Updates:** WordPress plugin ZIP updates and the signed update feed don't apply. Settings → Updates explains how to update this app (section 16).
- **People:** the optional invite checkbox now sends a sign-in invitation email instead of a WordPress password email.
- **Wording:** a few lines of on-screen text that mentioned WordPress now describe this app. Layout and styling are unchanged.
- **Database:** SQLite replaces MySQL/MariaDB. Data from an existing WordPress install isn't migrated automatically.

---

## 18. Troubleshooting

| Problem | Cause and fix |
|---|---|
| `python` or `python3` not found | Install Python 3.10+. On Windows tick "Add python.exe to PATH", or use `py -3` instead of `python` |
| `No module named venv` / `ensurepip is not available` (Linux) | `sudo apt install python3-venv`, then create the venv again |
| `uvicorn: command not found` / `not recognized` | The virtual environment is not activated. Activate it (section 5.1 step 3), or run `python -m uvicorn app.main:app --reload --port 8000` |
| PowerShell: "running scripts is disabled" | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, then activate again |
| `pip install` fails building pillow or cryptography | Upgrade pip first: `python -m pip install --upgrade pip`, then retry. Use Python 3.10–3.13 |
| `npm` not found | Install Node.js LTS and open a new terminal |
| Page says **"Onespace could not open"** | The backend isn't running or isn't on port 8000. Start it and reload. Check http://localhost:8000/api/health |
| No sign-in code arrives | Without SMTP the code is in the backend terminal and `backend/data/mail.log`. If you requested twice within a minute, wait a minute and request again (max 6 per hour per email) |
| "The code is invalid or expired" | Use the newest code, within 10 minutes, in the same browser tab that requested it. After 5 wrong attempts, request a new code |
| A client user can't sign in or sees "Portal access" | On the client's profile set **Portal access: Active** and the client status **Active**. The person must have the Client role linked to that client |
| "Your session expired. Reload the page" | The CSRF token changed (for example after signing in elsewhere). Reload the page |
| `Address already in use` (port 8000 or 5173) | Another program is using the port. Stop it, or run the backend with `--port 8001` and start the frontend with `ONESPACE_API_URL=http://127.0.0.1:8001 npm run dev` |
| Single-server mode shows `{"detail":"Not Found"}` at `/` | `frontend/dist` didn't exist when the backend started. Run `npm run build`, then restart the backend |
| Integration test says "Private network addresses are blocked" | Connections must use a public HTTPS address; localhost and private IPs are refused on purpose |
| "Credential cannot be decrypted" | The secret key changed. Edit the connection and enter the token again |
| "Currency is locked after financial records are created" | Intended: the currency can only change before any funds, engagements or agreements exist |
| Start again with an empty database | Stop the backend and delete `backend/data/onespace.sqlite3*` |

---

## 19. Mobile app (Android & iOS)

The `mobile/` folder is a complete React Native (Expo) app for agency staff and clients, using the same API, accounts and permissions. Full instructions, including Android and iOS store builds, are in [mobile/README.md](mobile/README.md). Short version:

```bash
# 1. backend reachable from the phone
cd backend && source .venv/bin/activate        # Windows: .venv\Scripts\activate
uvicorn app.main:app --host 0.0.0.0 --port 8000

# 2. app
cd mobile
npm install
cp .env.example .env    # set EXPO_PUBLIC_API_URL=http://<your-LAN-IP>:8000
npx expo start          # scan the QR code with Expo Go
```

Release builds: `npx eas-cli@latest build --platform android --profile production` and `npx eas-cli@latest build --platform ios --profile production` (set your HTTPS server in `mobile/eas.json` first).

