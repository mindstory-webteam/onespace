"""SQLite storage. One shared connection guarded by a lock: every API request runs as one
serialized transaction, which replaces the MySQL GET_LOCK() calls the plugin used."""
import json
import sqlite3
import threading

from . import config

lock = threading.RLock()
_conn: sqlite3.Connection | None = None

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  roles TEXT NOT NULL DEFAULT '[]',
  is_owner INTEGER NOT NULL DEFAULT 0,
  client_id INTEGER NOT NULL DEFAULT 0,
  daily_hours REAL NOT NULL DEFAULT 8,
  verified_email TEXT NOT NULL DEFAULT '',
  verified_at TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  job_title TEXT NOT NULL DEFAULT '',
  photo_id INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  csrf TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS options (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes BLOB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes BLOB NOT NULL,
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS files_task ON files(task_id);
CREATE TABLE IF NOT EXISTS auth (
  token TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  expires INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  client_id INTEGER NOT NULL DEFAULT 0,
  project_id INTEGER NOT NULL DEFAULT 0,
  assigned_to INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  visible INTEGER NOT NULL DEFAULT 0,
  due_date TEXT DEFAULT NULL,
  data TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  unique_key TEXT DEFAULT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS records_scope ON records(type, client_id, status);
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  campaign_id INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,
  entry_date TEXT NOT NULL,
  note TEXT NOT NULL,
  external_id TEXT NOT NULL UNIQUE,
  reversal_of INTEGER DEFAULT NULL UNIQUE,
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS time (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  task_id INTEGER NOT NULL,
  step_id TEXT NOT NULL DEFAULT '',
  minutes INTEGER NOT NULL,
  work_date TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS timers (
  user_id INTEGER PRIMARY KEY,
  task_id INTEGER NOT NULL,
  started_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  record_id INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unique_key TEXT NOT NULL UNIQUE,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at TEXT NOT NULL,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS attendance_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('in', 'out')),
  timestamp TEXT NOT NULL,
  work_date TEXT NOT NULL,
  lat REAL DEFAULT NULL,
  lng REAL DEFAULT NULL,
  source TEXT NOT NULL DEFAULT 'web'
);
CREATE INDEX IF NOT EXISTS attendance_logs_day ON attendance_logs(employee_id, work_date);
CREATE TABLE IF NOT EXISTS attendance_daily (
  employee_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  first_in TEXT DEFAULT NULL,
  last_out TEXT DEFAULT NULL,
  total_minutes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'present',
  PRIMARY KEY (employee_id, date)
);
CREATE TABLE IF NOT EXISTS leave_types (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  yearly_quota REAL NOT NULL DEFAULT 0,
  carry_forward INTEGER NOT NULL DEFAULT 0,
  unlimited INTEGER NOT NULL DEFAULT 0,
  deduct INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS leave_balances (
  employee_id INTEGER NOT NULL,
  leave_type TEXT NOT NULL,
  year INTEGER NOT NULL,
  balance REAL NOT NULL,
  availed REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (employee_id, leave_type, year)
);
CREATE TABLE IF NOT EXISTS leave_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  employee_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  days REAL NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  approver_id INTEGER NOT NULL DEFAULT 0,
  decided_by INTEGER NOT NULL DEFAULT 0,
  decided_at TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS leave_requests_emp ON leave_requests(employee_id, status);
CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS employee_shifts (
  employee_id INTEGER PRIMARY KEY,
  shift_id INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS att_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  employee_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  sub_type TEXT NOT NULL DEFAULT '',
  from_time TEXT NOT NULL DEFAULT '',
  to_time TEXT NOT NULL DEFAULT '',
  minutes INTEGER NOT NULL DEFAULT 0,
  punches TEXT NOT NULL DEFAULT '[]',
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  step INTEGER NOT NULL DEFAULT 1,
  approver_id INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  decided_by INTEGER NOT NULL DEFAULT 0,
  decided_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS att_requests_emp ON att_requests(employee_id, date, status);
CREATE TABLE IF NOT EXISTS att_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL,
  step INTEGER NOT NULL,
  approver_id INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'waiting',
  remark TEXT NOT NULL DEFAULT '',
  decided_by INTEGER NOT NULL DEFAULT 0,
  decided_at TEXT NOT NULL DEFAULT '',
  UNIQUE(request_id, step)
);
CREATE TABLE IF NOT EXISTS leave_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL,
  step INTEGER NOT NULL,
  approver_id INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'waiting',
  remark TEXT NOT NULL DEFAULT '',
  decided_by INTEGER NOT NULL DEFAULT 0,
  decided_at TEXT NOT NULL DEFAULT '',
  UNIQUE(request_id, step)
);
CREATE TABLE IF NOT EXISTS holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'national'
);
CREATE TABLE IF NOT EXISTS holiday_picks (
  employee_id INTEGER NOT NULL,
  holiday_id INTEGER NOT NULL,
  year INTEGER NOT NULL,
  PRIMARY KEY (employee_id, holiday_id)
);
CREATE TABLE IF NOT EXISTS salaries (
  employee_id INTEGER PRIMARY KEY,
  basic REAL NOT NULL DEFAULT 0,
  hra REAL NOT NULL DEFAULT 0,
  special REAL NOT NULL DEFAULT 0,
  pf_percent REAL NOT NULL DEFAULT 12,
  professional_tax REAL NOT NULL DEFAULT 200,
  tds REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS payslips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL,
  month TEXT NOT NULL,
  data TEXT NOT NULL,
  net REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  published_at TEXT NOT NULL DEFAULT '',
  UNIQUE (employee_id, month)
);
CREATE TABLE IF NOT EXISTS hr_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'personal',
  status TEXT NOT NULL DEFAULT 'uploaded',
  ack_required INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  bytes BLOB DEFAULT NULL,
  note TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '',
  created_by INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hr_document_acks (
  document_id INTEGER NOT NULL,
  employee_id INTEGER NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (document_id, employee_id)
);
CREATE TABLE IF NOT EXISTS polls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'poll',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  questions TEXT NOT NULL,
  anonymous INTEGER NOT NULL DEFAULT 1,
  closes_on TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS poll_answers (
  poll_id INTEGER NOT NULL,
  employee_id INTEGER NOT NULL,
  answers TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (poll_id, employee_id)
);
CREATE TABLE IF NOT EXISTS ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  anonymous INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS idea_votes (
  idea_id INTEGER NOT NULL,
  employee_id INTEGER NOT NULL,
  PRIMARY KEY (idea_id, employee_id)
);
"""

# Columns added after the first release. Each is added once, only if missing, so existing
# databases keep their data (SQLite has no "ADD COLUMN IF NOT EXISTS").
MIGRATIONS = [
    ("users", "team", "TEXT NOT NULL DEFAULT ''"),
    ("users", "reports_to", "INTEGER NOT NULL DEFAULT 0"),
    # 0.7 leave management: request kind, half day, contact while away, cancellation link, approval step
    ("leave_requests", "kind", "TEXT NOT NULL DEFAULT 'leave'"),
    ("leave_requests", "day_type", "TEXT NOT NULL DEFAULT 'full'"),
    ("leave_requests", "contact_phone", "TEXT NOT NULL DEFAULT ''"),
    ("leave_requests", "contact_address", "TEXT NOT NULL DEFAULT ''"),
    ("leave_requests", "parent_id", "INTEGER NOT NULL DEFAULT 0"),
    ("leave_requests", "step", "INTEGER NOT NULL DEFAULT 1"),
]


def _migrate(c: sqlite3.Connection) -> None:
    for table, column, ddl in MIGRATIONS:
        cols = {r[1] for r in c.execute(f"PRAGMA table_info({table})").fetchall()}
        if column not in cols:
            c.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")


def conn() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        c = sqlite3.connect(str(config.DB_PATH), check_same_thread=False, isolation_level=None)
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA journal_mode=WAL")
        c.execute("PRAGMA foreign_keys=ON")
        c.executescript(SCHEMA)
        _migrate(c)
        _conn = c
    return _conn


def reset_connection():
    """Close the connection (used by tests that switch database files)."""
    global _conn
    if _conn is not None:
        _conn.close()
    _conn = None


def q(sql: str, params=()) -> list[dict]:
    return [dict(r) for r in conn().execute(sql, params).fetchall()]


def one(sql: str, params=()) -> dict | None:
    r = conn().execute(sql, params).fetchone()
    return dict(r) if r else None


def val(sql: str, params=()):
    r = conn().execute(sql, params).fetchone()
    return r[0] if r else None


def run(sql: str, params=()) -> sqlite3.Cursor:
    return conn().execute(sql, params)


def insert(table: str, row: dict) -> int:
    cols = ",".join(row)
    marks = ",".join("?" for _ in row)
    return conn().execute(f"INSERT INTO {table} ({cols}) VALUES ({marks})", tuple(row.values())).lastrowid


def get_option(name: str, default=None):
    v = val("SELECT value FROM options WHERE name=?", (name,))
    return default if v is None else json.loads(v)


def update_option(name: str, value) -> None:
    run("INSERT INTO options(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
        (name, json.dumps(value, ensure_ascii=False)))


def delete_option(name: str) -> None:
    run("DELETE FROM options WHERE name=?", (name,))


class transaction:
    """Serialize a unit of work: take the global lock, BEGIN, COMMIT or ROLLBACK."""

    def __enter__(self):
        lock.acquire()
        try:
            conn().execute("BEGIN IMMEDIATE")
        except Exception:
            lock.release()
            raise
        return self

    def __exit__(self, exc_type, exc, tb):
        from .util import KeepChanges
        try:
            keep = exc_type is None or (isinstance(exc, KeepChanges))
            conn().execute("COMMIT" if keep else "ROLLBACK")
        finally:
            lock.release()
        return False
