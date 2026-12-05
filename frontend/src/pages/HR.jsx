// HR module (phase 1) and the role-based dashboards: attendance, leave, team, roles & permissions.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { initials, roleNames, taskCode } from '../lib/format.js';
import { Area, Badge, Btn, Empty, Form, FormError, Header, Input, Select, Stat, useOS } from '../ui.jsx';
import { openDetails, openNew } from '../actions.jsx';
import { QuickActions } from './Quick.jsx';
import { AttMonthPanel, AttRequestsPanel, AttRulesPanel, openAttRequest } from './AttendanceRequests.jsx';

export const ROLE_LABEL = { admin: 'Main Admin', hr: 'HR', head: 'Team Head', member: 'Team Member', client: 'Client' };
const STATUS_TEXT = { present: 'Present', late: 'Late in', on_leave: 'On leave', not_in: 'Not in' };
const STATUS_CLS = { present: 'active', late: 'pending', on_leave: 'in_progress', not_in: '' };
const LEAVE_CLS = { pending: 'pending_approval', approved: 'approved', rejected: 'declined', cancelled: '' };

// ---- shared helpers -------------------------------------------------------------------------

export function useApi(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setData(await api(path)); setError(''); } catch (e) { setError(e.message); }
  }, [path]);
  useEffect(() => { load(); }, [load]);
  return [data, load, error];
}

const hm = mins => `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
const clock = secs => [Math.floor(secs / 3600), Math.floor(secs / 60) % 60, secs % 60].map(n => String(n).padStart(2, '0')).join(':');
const fmtDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
const range = r => r.from_date === r.to_date ? fmtDate(r.from_date) : `${fmtDate(r.from_date)} – ${fmtDate(r.to_date)}`;
const Person = ({ name, sub }) => <span className="person-chip"><span className="avatar">{initials(name)}</span><span><strong>{name}</strong>{sub && <small>{sub}</small>}</span></span>;
const StatusBadge = ({ s }) => <span className={'badge ' + (STATUS_CLS[s] || '')}><i></i>{STATUS_TEXT[s] || s}</span>;
const LeaveBadge = ({ s }) => <span className={'badge ' + (LEAVE_CLS[s] || '')}><i></i>{s[0].toUpperCase() + s.slice(1)}</span>;
const Scope = ({ text }) => <span className="scope-chip">{text}</span>;

// Live "Total hours today": minutes from the server plus seconds since the open punch.
export function PunchCard({ me, onChange, compact }) {
  const os = useOS();
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!me?.punched_in) return undefined; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [me?.punched_in]);
  if (!me) return null;
  const closed = me.logs.reduce((acc, l) => { if (l.type === 'in') acc.start = Date.parse(l.timestamp); else if (acc.start) { acc.total += Date.parse(l.timestamp) - acc.start; acc.start = 0; } return acc; }, { total: 0, start: 0 });
  const secs = Math.max(0, Math.floor((closed.total + (me.punched_in && closed.start ? now - closed.start : 0)) / 1000));
  async function punch() {
    setBusy(true);
    try {
      const type = me.punched_in ? 'out' : 'in';
      const coords = await new Promise(res => {
        if (!navigator.geolocation) return res(null);
        navigator.geolocation.getCurrentPosition(p => res(p.coords), () => res(null), { timeout: 5000, maximumAge: 60000 });
      });
      await api('hr/attendance/punch', { type, source: 'web', lat: coords?.latitude, lng: coords?.longitude });
      os.toast(type === 'in' ? 'Punched in.' : 'Punched out.');
      await onChange?.();
    } catch (e) { os.toast(e.message, true); }
    finally { setBusy(false); }
  }
  return (
    <section className="panel punch-card">
      <div className="panel-heading"><div><h2>My attendance</h2><p>{fmtDate(me.date)} · times in IST</p></div>
        <span className={'badge ' + (me.punched_in ? 'active' : '')}><i></i>{me.punched_in ? 'Punched in · ' + me.logs.filter(l => l.type === 'in').slice(-1)[0]?.local : me.logs.length ? 'Punched out' : 'Not punched in'}</span></div>
      <div className="punch-body">
        <div><span className="muted">Total hours today</span><div className="punch-clock">{clock(secs)}</div></div>
        <Btn action="punch" cls="button primary" disabled={busy} onClick={punch}>{me.punched_in ? 'Punch out' : 'Punch in'}</Btn>
      </div>
      {!compact && me.logs.length > 0 && <div className="table-wrap"><table>
        <thead><tr><th>Punch</th><th>Time (IST)</th><th>Source</th><th>Location</th></tr></thead>
        <tbody>{me.logs.map((l, i) => <tr key={i}><td><span className={'badge ' + (l.type === 'in' ? 'active' : 'pending')}><i></i>{l.type === 'in' ? 'In' : 'Out'}</span></td><td><strong>{l.local}</strong></td><td>{l.source === 'mobile' ? 'Mobile app' : 'Web'}</td><td>{l.has_location ? 'Captured' : 'Not shared'}</td></tr>)}</tbody>
      </table></div>}
    </section>
  );
}

function BalanceTable({ balances }) {
  return <div className="table-wrap"><table>
    <thead><tr><th>Type</th><th className="right">Quota</th><th className="right">Availed</th><th className="right">Pending</th><th className="right">Balance</th></tr></thead>
    <tbody>{balances.map(b => <tr key={b.code}><td><span className="badge">{b.code}</span> {b.name}</td><td className="right">{b.unlimited ? '—' : b.quota}</td><td className="right text-danger">{b.availed}</td><td className="right">{b.pending || '—'}</td><td className="right"><strong className="text-ok">{b.unlimited ? '—' : b.balance}</strong></td></tr>)}</tbody>
  </table></div>;
}

export function openApplyLeave(os, onDone) {
  os.openDialog('Apply leave', () => <ApplyLeave onDone={onDone} />);
}

function ApplyLeave({ onDone }) {
  const os = useOS(), S = os.S;
  const [bal] = useApi('hr/leave/balance');
  const [f, setF] = useState({ type: '', from: os.today(), to: os.today(), day_type: 'full', contact: false });
  const [days, setDays] = useState(null);
  const boss = S.team.find(u => u.id === S.user.reports_to);
  const single = f.from && f.from === f.to;
  useEffect(() => {
    if (!f.from || !f.to || f.to < f.from) return undefined;
    let live = true;
    api(`hr/leave/days?from=${f.from}&to=${f.to}&day_type=${single ? f.day_type : 'full'}`).then(d => live && setDays(d.days)).catch(() => live && setDays(null));
    return () => { live = false; };
  }, [f.from, f.to, f.day_type, single]);
  const b = bal?.balances.find(x => x.code === f.type);
  const set = k => e => setF(p => ({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  return (
    <Form onSubmit={async form => {
      const v = Object.fromEntries(new FormData(form));
      const r = await api('hr/leave/apply', { type: v.type, from: v.from, to: v.to || v.from, reason: v.reason, day_type: single ? f.day_type : 'full',
        new_contact: f.contact, contact_phone: v.contact_phone || '', contact_address: v.contact_address || '' });
      os.closeDialog(); os.toast(`${r.code} sent to ${r.approver_name} for approval.`);
      await os.refresh(); await onDone?.();
    }}>
      <div className="form-content">
        <label className="field"><span>Leave type <span className="req">*</span></span>
          <select name="type" required value={f.type} onChange={set('type')}><option value="">Select leave type</option>
            {(bal?.balances || []).map(x => <option key={x.code} value={x.code}>{x.code} · {x.name}{x.unlimited ? ' · no limit' : ` · ${x.balance - x.pending} available`}</option>)}</select></label>
        {b && <p className="hint">Balance: <strong className={!b.unlimited && b.balance - b.pending <= 0 ? 'text-danger' : ''}>{b.unlimited ? 'No limit' : b.balance - b.pending}</strong>{b.exempt ? ' · not limited by balance' : ''}</p>}
        <div className="form-grid">
          <label className="field"><span>From <span className="req">*</span></span><input name="from" type="date" required value={f.from} onChange={e => setF(p => ({ ...p, from: e.target.value, to: p.to < e.target.value ? e.target.value : p.to }))} /></label>
          <label className="field"><span>To <span className="req">*</span></span><input name="to" type="date" required min={f.from} value={f.to} onChange={set('to')} /></label>
        </div>
        <div className="form-grid">
          <div className="field"><span>Day type <span className="req">*</span></span>
            <div className="row-gap"><label className="check-label"><input type="radio" name="dt" checked={!single || f.day_type === 'full'} onChange={() => setF(p => ({ ...p, day_type: 'full' }))} /> Full day</label>
              <label className="check-label"><input type="radio" name="dt" disabled={!single} checked={single && f.day_type === 'half'} onChange={() => setF(p => ({ ...p, day_type: 'half' }))} /> Half day</label></div>
            {!single && <small className="hint">Half day only when From and To are the same day.</small>}</div>
          <div className="field"><span>Days</span><strong className="leave-days">{days ?? '—'}</strong><small className="hint">Week offs and holidays are skipped.</small></div>
        </div>
        <Area label="Reason *" name="reason" required />
        <label className="check-label"><input type="checkbox" checked={f.contact} onChange={set('contact')} /> Enter new contact details</label>
        {f.contact && <div className="form-grid"><Input label="Contact number *" name="contact_phone" type="tel" required /><Input label="Address while on leave" name="contact_address" /></div>}
        <p className="hint">Goes to {boss ? <><strong>{boss.name}</strong> (Team Head), then HR</> : 'HR'}. Leave over your balance (except LOP and work from home) or overlapping another request is refused.</p>
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Apply leave</button></div>
    </Form>
  );
}

export function openCompoff(os, onDone) {
  os.openDialog('Request comp-off', () => (
    <Form onSubmit={async form => {
      const v = Object.fromEntries(new FormData(form));
      const r = await api('hr/leave/compoff', { date: v.date, day_type: v.day_type, reason: v.reason });
      os.closeDialog(); os.toast(`${r.code} sent to ${r.approver_name} for approval.`); await os.refresh(); await onDone?.();
    }}>
      <div className="form-content">
        <Input label="Day you worked (week off or holiday) *" name="date" type="date" required max={os.today()} />
        <Select label="Day type" name="day_type" options={[['full', 'Full day (1)'], ['half', 'Half day (0.5)']]} />
        <Area label="Reason *" name="reason" required />
        <p className="hint">Once approved by your Team Head and HR, the days are added to your comp-off (CO) balance. They expire after the number of days set in the leave rules.</p>
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Send for approval</button></div>
    </Form>
  ));
}

export function openLeaveDecision(os, r, onDone) {
  os.openDialog(`${r.code} · ${r.employee_name}`, () => <LeaveDecision r={r} onDone={onDone} />);
}

function LeaveDecision({ r, onDone }) {
  const os = useOS();
  const [d] = useApi('hr/leave/requests/' + r.id);
  async function act(form, action) {
    const note = new FormData(form).get('note') || '';
    if (action === 'delete' && !window.confirm(`Delete ${r.code}? This cannot be undone.`)) return;
    if (action === 'cancel-request') {
      const out = await api(`hr/leave/requests/${r.id}/cancel-request`, { reason: note });
      os.closeDialog(); os.toast(`${out.code} sent to ${out.approver_name} for approval.`); await os.refresh(); await onDone?.(); return;
    }
    const out = await api(`hr/leave/requests/${r.id}/decision`, { action, note });
    os.closeDialog();
    os.toast(action === 'approve' ? (out.status === 'approved' ? 'Approved. Balance updated.' : `Approved. Sent to ${out.approver_name}.`) : action === 'reject' ? 'Rejected.' : 'Request deleted.');
    await os.refresh(); await onDone?.();
  }
  const x = d || r;
  const when = v => (v ? new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '');
  return (
    <Form onSubmit={async (form, e) => act(form, e.nativeEvent.submitter?.value || 'approve')}>
      <div className="form-content">
        <div className="detail-grid">
          <div><small>{x.kind === 'compoff' ? 'Comp-off' : x.kind === 'cancel' ? 'Cancellation of ' + (x.parent_code || '') : 'Type'}</small><strong>{x.type_name || x.type}</strong></div><div><small>Days</small><strong>{x.days}{x.day_type === 'half' ? ' (half day)' : ''}</strong></div>
          <div><small>Dates</small><strong>{range(x)}</strong></div><div><small>Status</small><strong><LeaveBadge s={x.status} />{x.cancel_pending ? ' · cancel pending' : ''}</strong></div>
          <div><small>Person</small><strong>{x.employee_name}</strong></div><div><small>Requested</small><strong>{when(x.created_at)}</strong></div>
          {x.contact_phone && <div><small>Contact while away</small><strong>{x.contact_phone}{x.contact_address ? ' · ' + x.contact_address : ''}</strong></div>}
        </div>
        {x.reason && <p className="prose mt">{x.reason}</p>}
        {d?.timeline && <><h3 className="mt">Approval</h3><ol className="timeline">{d.timeline.map(a => (
          <li key={a.step} className={'tl-' + a.status}><strong>{a.name}</strong> <small>· {a.role}</small><br />
            <span>{{ approved: 'Approved · ' + when(a.decided_at), pending: 'Waiting for approval', rejected: 'Rejected · ' + when(a.decided_at), waiting: 'Next, after the step above', skipped: 'Not needed' }[a.status]}</span>
            {a.decided_by_name && <small> · by {a.decided_by_name}</small>}{a.remark && <p className="hint">“{a.remark}”</p>}</li>))}</ol></>}
        {(x.can_decide || x.can_request_cancel) && <Area label={x.can_decide ? 'Remark (optional)' : 'Reason for cancelling (optional)'} name="note" />}
        <FormError />
      </div>
      <div className="form-footer">
        <Btn action="close" onClick={os.closeDialog}>Close</Btn>
        {x.can_delete && <button className="button" name="action" value="delete">Delete request</button>}
        {x.can_request_cancel && <button className="button" name="action" value="cancel-request">Request cancellation</button>}
        {x.can_decide && <><button className="button" name="action" value="reject">Reject</button><button className="button primary" name="action" value="approve">Approve</button></>}
      </div>
    </Form>
  );
}

// ---- Attendance -----------------------------------------------------------------------------

export function AttendancePage() {
  const os = useOS();
  const [day, setDay] = useState(os.today());
  const [today, reloadToday] = useApi('hr/attendance/today');
  const [list, reloadList] = useApi('hr/attendance?date=' + day);
  const reload = async () => { await reloadToday(); await reloadList(); };
  const rows = list?.rows || [];
  const count = s => rows.filter(r => s.includes(r.status)).length;
  const scope = today?.scope === 'all' ? 'Everyone' : today?.scope === 'team' ? 'You and your team' : 'Only you';
  return <>
    <Header kicker="PEOPLE & HR" heading="Attendance" sub={<>Punches are stored in UTC and shown in India time. <Scope text={scope} /></>}>
      <input className="date-input" type="date" value={day} max={os.today()} onChange={e => setDay(e.target.value)} aria-label="Date" />
      <Btn action="att-request" cls="button primary" onClick={() => openAttRequest(os)}>+ New request</Btn>
    </Header>
    <div className="stats">
      <Stat label="Present" value={count(['present', 'late'])} sub="Punched in" />
      <Stat label="On leave" value={count(['on_leave'])} sub="Approved leave" />
      <Stat label="Late in" value={count(['late'])} sub={today ? `After ${today.rules.day_start} + ${today.rules.late_grace} min` : ''} cls={count(['late']) ? 'warning' : ''} />
      <Stat label="Not in" value={count(['not_in'])} sub="No punch" />
    </div>
    <div className="dashboard-grid">
      <section className="panel">
        <div className="panel-heading"><div><h2>{day === os.today() ? 'Today' : fmtDate(day)}</h2><p>Daily summary · {scope.toLowerCase()}</p></div></div>
        {rows.length ? <div className="table-wrap"><table>
          <thead><tr><th>Person</th><th>First in</th><th>Last out</th><th>Total</th><th>Punches</th><th>Status</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.employee_id}><td><Person name={r.name} sub={r.team} /></td><td>{r.first_in_local || '—'}</td><td>{r.last_out_local || (r.punched_in ? 'Working' : '—')}</td><td><strong>{r.total_minutes ? hm(r.total_minutes) : '—'}</strong></td><td>{r.logs.length}</td><td><StatusBadge s={r.status} />{r.leave && <small>{r.leave.code}</small>}</td></tr>)}</tbody>
        </table></div> : <Empty text="No people in view" sub="Attendance appears here once people punch in." />}
      </section>
      {today && <PunchCard me={today.me} onChange={reload} />}
    </div>
    <AttRequestsPanel />
    <AttMonthPanel />
    <AttRulesPanel />
  </>;
}

// ---- Leave ----------------------------------------------------------------------------------

export function LeavePage() {
  const os = useOS(), S = os.S;
  const [kind, setKind] = useState('leave');
  const [tab, setTab] = useState('pending');
  const [pages, setPages] = useState(1);
  const [scope, setScope] = useState(S.permissions.hr ? '' : S.user.role === 'head' ? '' : 'mine');
  const [req, reloadReq] = useApi(`hr/leave/requests?status=${tab}&scope=${scope}&kind=${kind}&per_page=${pages * 25}`);
  const [bal, reloadBal] = useApi('hr/leave/balance');
  const [types, reloadTypes] = useApi('hr/leave/types');
  const [co, reloadCo] = useApi('hr/leave/compoff');
  const reload = async () => { await reloadReq(); await reloadBal(); await reloadTypes(); await reloadCo(); };
  const counts = req?.counts || {};
  const waiting = S.hr?.leave_waiting || 0;
  const statuses = kind === 'cancel' ? ['pending', 'approved', 'rejected'] : ['pending', 'approved', 'rejected', 'cancelled'];
  return <>
    <Header kicker="PEOPLE & HR" heading="Leave" sub={<>Requests, balances and decisions. Team Head approves first, then HR. Every action is written to the Audit trail. <Scope text={S.permissions.hr ? 'Everyone' : S.user.role === 'head' ? 'You and your team' : 'Only you'} /></>}>
      {waiting > 0 && <Btn action="approvals" onClick={() => { setKind('leave'); setTab('pending'); setScope(''); }}>Approval <span className="nav-count">{waiting}</span></Btn>}
      <Btn action="compoff" onClick={() => openCompoff(os, reload)}>Request comp-off</Btn>
      <Btn action="apply-leave" cls="button primary" onClick={() => openApplyLeave(os, reload)}>+ Apply leave</Btn>
    </Header>
    <div className="filters">
      <div className="segmented">{[['leave', 'Leave application'], ['cancel', 'Leave cancellation'], ['compoff', 'Comp-off']].map(([v, l]) => <button key={v} className={kind === v ? 'selected' : ''} onClick={() => { setKind(v); setTab('pending'); setPages(1); }}>{l}</button>)}</div>
      <div className="segmented">{statuses.map(s => <button key={s} className={tab === s ? 'selected' : ''} onClick={() => { setTab(s); setPages(1); }}>{s[0].toUpperCase() + s.slice(1)} · {counts[s] || 0}</button>)}</div>
      {(S.permissions.hr || S.user.role === 'head') && <div className="segmented">{[['mine', 'Mine'], ['', S.permissions.hr ? 'Everyone' : 'My team']].map(([v, l]) => <button key={v} className={scope === v ? 'selected' : ''} onClick={() => setScope(v)}>{l}</button>)}</div>}
    </div>
    <div className="dashboard-grid">
      <section className="panel">
        {req?.requests.length ? <div className="table-wrap"><table>
          <thead><tr><th>Request</th><th>Person</th><th>Type</th><th>Reason</th><th>Dates</th><th>Days</th><th>Waiting for</th><th>Status</th><th></th></tr></thead>
          <tbody>{req.requests.map(r => <tr key={r.id} data-open onClick={() => openLeaveDecision(os, r, reload)}>
            <td><strong>{r.code}</strong></td><td><Person name={r.employee_name} /></td><td><span className={'badge lv-' + r.type}>{r.type}:{r.days}</span>{r.day_type === 'half' ? <small> half</small> : null}</td>
            <td className="truncate">{r.reason}</td><td>{range(r)}</td><td>{r.days}</td><td>{r.status === 'pending' ? `${r.approver_name}${r.steps > 1 ? ` (${r.step_now}/${r.steps})` : ''}` : '—'}</td>
            <td><LeaveBadge s={r.status} />{r.cancel_pending ? <small> · cancel pending</small> : null}</td>
            <td>{r.can_decide ? <span className="text-link">Review →</span> : r.can_request_cancel ? <span className="text-link">Cancel…</span> : null}</td></tr>)}</tbody>
        </table></div> : <Empty text={`No ${tab} requests`} sub="Requests appear here as soon as they are sent." />}
        {req?.has_more && <div className="center mt"><button className="button" onClick={() => setPages(n => n + 1)}>Load more</button></div>}
        <p className="panel-note">The last approval deducts the balance; a rejection changes nothing. Cancelling approved leave goes to the same approvers and returns the days. LOP and work from home are not limited by balance.</p>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>My leave balance</h2><p>{bal?.year}</p></div></div>
        {bal && <BalanceTable balances={bal.balances} />}
        {co && <p className="panel-note">Comp-off: <strong>{co.available}</strong> available{co.next_expiry ? `, next expiry ${co.next_expiry}` : ''}. Comp-off days expire {co.expiry_days} days after the day worked.</p>}
      </section>
    </div>
    {types?.can_edit && <LeaveTypes types={types.types} rules={types.rules} onSaved={reload} />}
  </>;
}

function LeaveTypes({ types, rules, onSaved }) {
  const os = useOS();
  const edit = (t = null) => os.openDialog(t ? 'Edit ' + t.code : 'Add leave type', () => (
    <Form onSubmit={async form => {
      const b = Object.fromEntries(new FormData(form));
      await api('hr/leave/types', { code: b.code, name: b.name, yearly_quota: +b.yearly_quota, carry_forward: !!b.carry_forward, unlimited: !!b.unlimited, deduct: !!b.deduct, active: !!b.active });
      os.closeDialog(); os.toast('Leave type saved.'); await onSaved();
    }}>
      <div className="form-content">
        <div className="form-grid"><Input label="Code" name="code" value={t?.code || ''} readOnly={!!t} required maxLength={6} /><Input label="Name" name="name" value={t?.name || ''} required /></div>
        <Input label="Yearly quota (days)" name="yearly_quota" type="number" min="0" max="366" step="0.5" value={t?.yearly_quota ?? 0} />
        <label className="check-label"><input type="checkbox" name="carry_forward" defaultChecked={!!t?.carry_forward} /> Carry unused days into next year</label>
        <label className="check-label"><input type="checkbox" name="unlimited" defaultChecked={!!t?.unlimited} /> No limit (like LOP)</label>
        <label className="check-label"><input type="checkbox" name="deduct" defaultChecked={t ? !!t.deduct : true} /> Counts as leave taken</label>
        <label className="check-label"><input type="checkbox" name="active" defaultChecked={t ? !!t.active : true} /> Active</label>
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Save</button></div>
    </Form>
  ));
  const editRules = () => os.openDialog('Attendance & leave rules', () => (
    <Form onSubmit={async form => {
      const b = Object.fromEntries(new FormData(form));
      await api('hr/rules', { day_start: b.day_start, late_grace: +b.late_grace, working_days: [...form.querySelectorAll('[name="wd"]:checked')].map(x => +x.value),
        leave_chain: b.leave_chain, co_expiry_days: +b.co_expiry_days, skip_holidays: !!b.skip_holidays, balance_exempt: [...form.querySelectorAll('[name="ex"]:checked')].map(x => x.value) });
      os.closeDialog(); os.toast('Rules saved.'); await onSaved();
    }}>
      <div className="form-content">
        <div className="form-grid"><Input label="Day starts" name="day_start" type="time" value={rules.day_start} /><Input label="Late after (grace, minutes)" name="late_grace" type="number" min="0" max="240" value={rules.late_grace} /></div>
        <p className="hint">Working days (used to count leave days)</p>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => <label key={d} className="check-label"><input type="checkbox" name="wd" value={i} defaultChecked={rules.working_days.includes(i)} /> {d}</label>)}
        <label className="check-label"><input type="checkbox" name="skip_holidays" defaultChecked={rules.skip_holidays !== false} /> Don't count holidays as leave days</label>
        <Select label="Leave approval" name="leave_chain" value={rules.leave_chain || 'head_hr'} options={[['head_hr', 'Team Head, then HR'], ['head', 'Team Head only']]} />
        <Input label="Comp-off expires after (days)" name="co_expiry_days" type="number" min="1" max="365" value={rules.co_expiry_days || 60} />
        <p className="hint">Not limited by balance</p>
        {types.map(t => <label key={t.code} className="check-label"><input type="checkbox" name="ex" value={t.code} defaultChecked={(rules.balance_exempt || ['LOP', 'WH']).includes(t.code)} /> {t.code} · {t.name}</label>)}
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Save</button></div>
    </Form>
  ));
  return (
    <section className="panel mt">
      <div className="panel-heading"><div><h2>Leave types</h2><p>Only HR and Main Admins can change these.</p></div>
        <div className="heading-actions"><Btn action="rules" onClick={editRules}>Attendance rules</Btn><Btn action="add-type" cls="button primary" onClick={() => edit()}>+ Add leave type</Btn></div></div>
      <div className="table-wrap"><table>
        <thead><tr><th>Code</th><th>Name</th><th>Yearly quota</th><th>Carry forward</th><th>Rule</th><th>Status</th><th></th></tr></thead>
        <tbody>{types.map(t => <tr key={t.code}><td><span className="badge">{t.code}</span></td><td><strong>{t.name}</strong></td><td>{t.unlimited ? 'No limit' : t.yearly_quota}</td><td>{t.carry_forward ? 'Yes' : 'No'}</td><td>{!t.deduct ? 'Not deducted' : t.unlimited ? 'Allowed over balance' : 'Deducted on approval'}</td><td><Badge s={t.active ? 'active' : 'archived'} /></td><td><Btn action="edit-type" cls="text-button" onClick={() => edit(t)}>Edit</Btn></td></tr>)}</tbody>
      </table></div>
    </section>
  );
}

// ---- Payroll / Claims / Policies placeholder ------------------------------------------------

export function LaterPage() {
  const os = useOS();
  const name = { payroll: 'Payroll', claims: 'Claims', policies: 'Policies' }[os.page] || 'This module';
  return <>
    <Header kicker="PEOPLE & HR" heading={name} sub="This module arrives in a later phase." />
    <section className="panel"><Empty text={`${name} is coming later`} sub="It will use the attendance and leave already recorded here, including loss-of-pay days." /></section>
  </>;
}

// ---- My team (Team Head) --------------------------------------------------------------------

export function MyTeamPage() {
  const os = useOS(), S = os.S, today = os.today(), month = today.slice(0, 7);
  const [att] = useApi('hr/attendance/today');
  const members = S.team.filter(u => u.reports_to === S.user.id);
  const status = id => att?.team.find(r => r.employee_id === id);
  return <>
    <Header kicker="MY TEAM" heading={S.user.team ? S.user.team + ' team' : 'My team'} sub={<>{members.length} people report to you. <Scope text="Your direct reports" /></>}>
      {S.permissions.manage && <Btn action="new-task" cls="button primary" onClick={() => openNew(os, 'task')}>+ Assign task</Btn>}
    </Header>
    <div className="stats">
      <Stat label="Present today" value={`${(att?.team || []).filter(r => ['present', 'late'].includes(r.status)).length} / ${members.length}`} sub="Punched in" />
      <Stat label="Open tasks" value={os.records('task').filter(r => members.some(m => m.id === r.assigned_to) && !['approved', 'published', 'archived'].includes(r.status)).length} sub="Assigned to your team" />
      <Stat label="Overdue" value={os.records('task').filter(r => members.some(m => m.id === r.assigned_to) && r.due_date && r.due_date < today && !['approved', 'published', 'archived'].includes(r.status)).length} sub="Past due date" />
      <Stat label="Leave waiting" value={S.hr?.leave_waiting || 0} sub="For your decision" cls={S.hr?.leave_waiting ? 'warning' : ''} />
    </div>
    <section className="panel">
      {members.length ? <div className="table-wrap"><table>
        <thead><tr><th>Person</th><th>Today</th><th>Open tasks</th><th>Due this week</th><th>Delivered this month</th><th>Hours this month</th></tr></thead>
        <tbody>{members.map(u => {
          const open = os.records('task').filter(r => r.assigned_to === u.id && !['approved', 'published', 'archived'].includes(r.status));
          const week = new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10);
          const delivered = os.records('task').filter(r => r.assigned_to === u.id && r.status === 'published' && r.data.published_at?.startsWith(month)).length;
          const mins = S.time.filter(t => +t.user_id === u.id && t.work_date.startsWith(month)).reduce((n, t) => n + (+t.minutes), 0);
          const st = status(u.id);
          return <tr key={u.id}><td><Person name={u.name} sub={u.job_title} /></td><td>{st ? <StatusBadge s={st.status} /> : '—'}</td><td>{open.length}</td><td>{open.filter(r => r.due_date && r.due_date <= week).length}</td><td>{delivered}</td><td>{(mins / 60).toFixed(1)} h</td></tr>;
        })}</tbody>
      </table></div> : <Empty text="Nobody reports to you yet" sub="HR or a Main Admin sets reporting lines in People." />}
    </section>
    <section className="panel mt">
      <div className="panel-heading"><div><h2>Team deliverables</h2><p>Open work assigned to your team, by due date.</p></div></div>
      <div className="simple-list">{os.records('task').filter(r => members.some(m => m.id === r.assigned_to) && !['published', 'archived'].includes(r.status)).sort((a, b) => (a.due_date || '9').localeCompare(b.due_date || '9')).slice(0, 10).map(r => (
        <div key={r.id} onClick={() => openDetails(os, r)} style={{ cursor: 'pointer' }}><span><strong>{r.title}</strong><small>{taskCode(r)} · {os.clientName(r.client_id)} · {os.person(r.assigned_to)} · {os.date(r.due_date)}</small></span><Badge s={r.status} /></div>
      ))}</div>
    </section>
  </>;
}

// ---- Roles & permissions (Main Admin) -------------------------------------------------------

const MATRIX = [
  ['Dashboard', 'Full', 'HR view', 'Team view', 'Own'], ['My work / tasks', 'Full', '—', 'Full', 'Own'], ['Approvals', 'All modules', 'Leave', 'Team items', 'Assigned steps'],
  ['Clients', 'Full', '—', 'Full', 'Assigned'], ['Delivery', 'Full', '—', 'Full', 'Assigned'], ['Agreements, reports', 'Full', '—', 'Full', '—'],
  ['Client funds, billing', 'Full', '—', 'With Finance', '—'], ['People / Employees', 'Full', 'Full', 'Team, view', 'Own profile'],
  ['Attendance', 'Full', 'Full', 'Team', 'Own'], ['Leave', 'Full', 'Full, leave types', 'Team, approve', 'Own, apply'], ['Payroll (later)', 'Full', 'Full', '—', 'Own'],
  ['Time', 'Full', 'View', 'Full', 'Own'], ['Roles & permissions, Audit, Settings', 'Full', '—', '—', '—'],
];

export function RolesPage() {
  const os = useOS(), S = os.S;
  const [tab, setTab] = useState('users');
  const staff = S.team.filter(u => u.role !== 'client');
  const count = k => staff.filter(u => u.role === k).length;
  return <>
    <Header kicker="SYSTEM · ADMIN ONLY" heading="Roles & permissions" sub="Each person has one role. Their menu, dashboard, data and actions follow it. Finance is an add-on.">
      <Btn action="new-person" cls="button primary" onClick={() => openNew(os, 'person')}>+ Invite user</Btn>
    </Header>
    <div className="filters"><div className="segmented">{[['users', `Users & roles · ${staff.length}`], ['matrix', 'Permission matrix']].map(([v, l]) => <button key={v} className={tab === v ? 'selected' : ''} onClick={() => setTab(v)}>{l}</button>)}</div></div>
    {tab === 'users' ? <section className="panel"><div className="table-wrap"><table>
      <thead><tr><th>Person</th><th>Email</th><th>Role</th><th>Extra</th><th>Team</th><th>Reports to</th><th></th></tr></thead>
      <tbody>{staff.map(u => <tr key={u.id}><td><Person name={u.name} sub={u.job_title} /></td><td>{u.email}</td><td><span className={'badge ' + ({ admin: 'pending', hr: 'pending', head: 'in_progress' })[u.role]}>{ROLE_LABEL[u.role]}</span></td>
        <td>{u.owner ? 'Owner' : u.roles.includes('onespace_finance') && u.role !== 'admin' ? 'Finance' : '—'}</td><td>{u.team || '—'}</td><td>{u.reports_to ? os.person(u.reports_to) : '—'}</td>
        <td>{!u.owner && u.id !== S.user.id && <Btn action="edit-person" cls="text-button" onClick={() => os.openDialog('Edit access', () => <PersonEditor id={u.id} />)}>Edit</Btn>}</td></tr>)}</tbody>
    </table></div><p className="panel-note">Changing a role takes effect at the person's next page load and is written to the Audit trail.</p></section>
      : <section className="panel"><div className="table-wrap"><table>
        <thead><tr><th>Module</th><th>Main Admin · {count('admin')}</th><th>HR · {count('hr')}</th><th>Team Head · {count('head')}</th><th>Team Member · {count('member')}</th></tr></thead>
        <tbody>{MATRIX.map(([m, ...v]) => <tr key={m}><td><strong>{m}</strong></td>{v.map((x, i) => <td key={i}>{x === '—' ? <span className="muted">No access</span> : <span className={'badge ' + (x.startsWith('Full') || x === 'All modules' ? 'active' : x.startsWith('Own') || x === 'Assigned' ? 'pending' : 'in_progress')}>{x}</span>}</td>)}</tr>)}</tbody>
      </table></div><p className="panel-note">Roles are fixed in this version. Client portal access is unchanged.</p></section>}
  </>;
}

// Person editor with role, Finance add-on, team, reporting manager and job title.
export function PersonEditor({ id = 0 }) {
  const os = useOS(), S = os.S;
  const u = S.team.find(x => x.id === +id);
  const isAdmin = S.permissions.settings;
  const roles = Object.entries(roleNames).filter(([k]) => isAdmin || k !== 'onespace_admin');
  const current = u ? (u.roles.find(r => r !== 'onespace_finance' && roleNames[r]) || (u.roles.includes('onespace_finance') ? 'onespace_finance' : 'onespace_member')) : 'onespace_member';
  const people = S.team.filter(x => x.role !== 'client' && x.id !== +id);
  return (
    <Form onSubmit={async form => {
      const b = Object.fromEntries(new FormData(form));
      await api('team', { id: +id, name: b.name, email: b.email, role: b.role, client_id: +b.client_id || 0, capacity: +b.capacity, team: b.team, reports_to: +b.reports_to || 0, job_title: b.job_title, finance: !!b.finance, send_invite: !!b.send_invite });
      os.closeDialog(); await os.refresh(); os.toast('Saved.');
    }}>
      <div className="form-content">
        <div className="form-grid"><Input label="Full name" name="name" value={u?.name || ''} required /><Input label="Email" name="email" type="email" value={u?.email || ''} {...(u ? { readOnly: true } : { required: true })} /></div>
        <div className="form-grid"><Select label="Role" name="role" options={roles} value={current} /><Input label="Job title" name="job_title" value={u?.job_title || ''} /></div>
        <div className="form-grid"><Input label="Team" name="team" value={u?.team || ''} placeholder="Design, Content…" /><Select label="Reports to" name="reports_to" options={[[0, 'No manager (HR approves leave)'], ...people.map(p => [p.id, `${p.name} · ${ROLE_LABEL[p.role]}`])]} value={u?.reports_to || 0} /></div>
        <div className="form-grid"><Select label="Client (for portal role)" name="client_id" options={os.clientsOptions()} value={u?.client_id || ''} /><Input label="Daily capacity in hours" name="capacity" value={u?.capacity || 8} type="number" min="0.5" max="24" step="0.5" /></div>
        {isAdmin && <label className="check-label"><input type="checkbox" name="finance" defaultChecked={!!u?.roles.includes('onespace_finance') && current !== 'onespace_finance'} /> Also give Finance access (client funds and billing)</label>}
        {!u && <label className="check-label"><input type="checkbox" name="send_invite" /> Send a sign-in invitation email</label>}
        <p className="hint">Main Admin: everything. HR: employees, attendance and leave. Team Head: their team, delivery and approvals. Team Member: their own tasks, projects, attendance and leave. Clients see only shared records.</p>
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Save</button></div>
    </Form>
  );
}

// ---- Role dashboards ------------------------------------------------------------------------

function LeaveWaiting({ waiting, reload }) {
  const os = useOS();
  return (
    <section className="panel">
      <div className="panel-heading"><div><h2>Leave waiting for you</h2><p>Routed from Approvals</p></div><span className="count-circle">{waiting.length}</span></div>
      {waiting.length ? waiting.slice(0, 6).map(r => (
        <button className="review-item" key={r.id} onClick={() => openLeaveDecision(os, r, reload)}>
          <span className="review-icon">{initials(r.employee_name)}</span>
          <span><small>{r.code}</small><strong>{r.employee_name} · {r.type} · {range(r)}</strong><em>{r.days} day(s)</em></span><b>→</b>
        </button>
      )) : <Empty text="Nothing waiting" sub="Leave requests routed to you appear here." />}
    </section>
  );
}

function TeamToday({ att, title = 'Team today' }) {
  const rows = att?.team || [];
  return (
    <section className="panel">
      <div className="panel-heading"><div><h2>{title}</h2><p>{att ? `${att.counts.present} present · ${att.counts.on_leave} on leave · ${att.counts.not_in} not in` : ''}</p></div><a href="#attendance" className="text-link">Attendance ↗</a></div>
      {rows.length ? <div className="table-wrap"><table><thead><tr><th>Person</th><th>First in</th><th>Hours</th><th>Status</th></tr></thead>
        <tbody>{rows.slice(0, 8).map(r => <tr key={r.employee_id}><td><Person name={r.name} sub={r.team} /></td><td>{r.first_in_local || '—'}</td><td>{r.total_minutes ? hm(r.total_minutes) : '—'}</td><td><StatusBadge s={r.status} /></td></tr>)}</tbody></table></div>
        : <Empty text="No team members in view" sub="Reporting lines are set in People." />}
    </section>
  );
}

export function HRHome() {
  const os = useOS(), S = os.S;
  const [ov, reload] = useApi('hr/overview');
  const att = ov?.attendance;
  const staff = S.team.filter(u => u.role !== 'client');
  const noManager = staff.filter(u => !u.reports_to && !['admin'].includes(u.role));
  return <>
    <Header kicker="HR" heading="People operations." sub={`Attendance, leave and records for ${staff.length} people.`}>
      <Btn action="new-person" onClick={() => openNew(os, 'person')}>+ Add employee</Btn>
      <Btn action="apply-leave" cls="button primary" onClick={() => openApplyLeave(os, reload)}>Apply leave</Btn>
    </Header>
    <QuickActions />
    <div className="stats">
      <Stat label="Employees" value={staff.length} sub={`${new Set(staff.map(u => u.team).filter(Boolean)).size} teams`} />
      <Stat label="Present today" value={att?.counts.present ?? '—'} sub={`of ${staff.length}`} />
      <Stat label="On leave" value={att?.counts.on_leave ?? '—'} sub="Approved leave today" />
      <Stat label="Pending leave" value={ov?.pending_count ?? '—'} sub={`${ov?.waiting.length || 0} waiting for you`} cls={ov?.waiting.length ? 'warning' : ''} />
      <Stat label="Late in" value={att?.counts.late ?? '—'} sub={att ? `After ${att.rules.day_start}` : ''} />
    </div>
    <div className="dashboard-grid">
      <TeamToday att={att} title="Attendance today" />
      <div className="stack">
        <LeaveWaiting waiting={ov?.waiting || []} reload={reload} />
        <section className="panel"><div className="panel-heading"><div><h2>Employee records</h2><p>Needs attention</p></div><a href="#team" className="text-link">Employees ↗</a></div>
          <div className="simple-list">{noManager.length ? noManager.map(u => <div key={u.id}><span><strong>{u.name}</strong><small>No reporting manager set · leave goes to HR</small></span><Btn action="edit-person" cls="text-button" onClick={() => os.openDialog('Edit access', () => <PersonEditor id={u.id} />)}>Fix</Btn></div>) : <div><span><strong>All set</strong><small>Everyone has a reporting manager.</small></span></div>}</div></section>
      </div>
    </div>
    {att && <PunchCard me={att.me} onChange={reload} compact />}
  </>;
}

export function HeadHome() {
  const os = useOS(), S = os.S, today = os.today();
  const [ov, reload] = useApi('hr/overview');
  const members = S.team.filter(u => u.reports_to === S.user.id);
  const ids = [S.user.id, ...members.map(m => m.id)];
  const open = os.records('task').filter(r => ids.includes(r.assigned_to) && !['approved', 'published', 'archived'].includes(r.status));
  const unassigned = os.records('task').filter(r => !r.assigned_to && !['published', 'archived'].includes(r.status));
  const reviews = S.records.filter(r => r.data.approval?.status === 'pending' && r.data.approval.steps[r.data.approval.cursor]?.user_id === S.user.id);
  const projects = os.records('project').filter(p => p.status === 'active');
  return <>
    <Header kicker={'TEAM HEAD' + (S.user.team ? ' · ' + S.user.team.toUpperCase() : '')} heading="Your team, in focus." sub="Assign work, follow projects and clear the approvals waiting on you.">
      {S.permissions.manage && <Btn action="new-task" cls="button primary" onClick={() => openNew(os, 'task')}>+ Assign task</Btn>}
    </Header>
    <QuickActions />
    <div className="stats">
      <Stat label="Team present" value={`${(ov?.attendance.team || []).filter(r => ['present', 'late'].includes(r.status)).length} / ${members.length}`} sub={`${ov?.attendance.counts.on_leave || 0} on leave`} />
      <Stat label="Open tasks" value={open.length} sub="You and your team" />
      <Stat label="Overdue" value={open.filter(r => r.due_date && r.due_date < today).length} sub="Past due date" cls={open.some(r => r.due_date && r.due_date < today) ? 'warning' : ''} />
      <Stat label="Waiting for you" value={reviews.length + (ov?.waiting.length || 0)} sub={`${reviews.length} reviews · ${ov?.waiting.length || 0} leave`} />
    </div>
    <div className="dashboard-grid">
      <section className="panel">
        <div className="panel-heading"><div><h2>Team workload</h2><p>Open tasks per person</p></div><a href="#myteam" className="text-link">Team ↗</a></div>
        <div className="simple-list">{members.length ? members.map(u => { const n = open.filter(r => r.assigned_to === u.id).length; return <div key={u.id}><span><strong>{u.name}</strong><small>{n} open · {open.filter(r => r.assigned_to === u.id && r.due_date && r.due_date < today).length} overdue</small></span><div className="progress" style={{ width: 120 }}><i style={{ width: Math.min(100, n * 12) + '%' }}></i></div></div>; }) : <div><span><strong>No direct reports yet</strong><small>Reporting lines are set in People.</small></span></div>}</div>
      </section>
      <LeaveWaiting waiting={ov?.waiting || []} reload={reload} />
    </div>
    <div className="dashboard-grid">
      <section className="panel">
        <div className="panel-heading"><div><h2>Project progress</h2><p>Active engagements</p></div></div>
        <div className="simple-list">{projects.slice(0, 6).map(p => { const ts = os.records('task').filter(t => t.project_id === p.id && t.status !== 'archived'); const done = ts.filter(t => t.status === 'published').length; return <div key={p.id} onClick={() => openDetails(os, p)} style={{ cursor: 'pointer' }}><span><strong>{p.title}</strong><small>{os.clientName(p.client_id)} · {done} / {ts.length} delivered</small></span><div className="progress" style={{ width: 120 }}><i style={{ width: (ts.length ? done / ts.length * 100 : 0) + '%' }}></i></div></div>; })}</div>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>Needs an owner</h2><p>Unassigned deliverables</p></div></div>
        <div className="simple-list">{unassigned.length ? unassigned.slice(0, 6).map(r => <div key={r.id} onClick={() => openDetails(os, r)} style={{ cursor: 'pointer' }}><span><strong>{r.title}</strong><small>{os.clientName(r.client_id)} · {os.date(r.due_date)}</small></span><span className="text-link">Assign →</span></div>) : <div><span><strong>Everything has an owner</strong><small>Nice.</small></span></div>}</div>
      </section>
    </div>
    {ov && <PunchCard me={ov.attendance.me} onChange={reload} compact />}
  </>;
}

export function MemberHome() {
  const os = useOS(), S = os.S, today = os.today();
  const [ov, reload] = useApi('hr/overview');
  const mine = os.records('task').filter(r => r.assigned_to === S.user.id && !['approved', 'published', 'archived'].includes(r.status)).sort((a, b) => (a.due_date || '9').localeCompare(b.due_date || '9'));
  const weekMins = S.time.filter(t => +t.user_id === S.user.id && t.work_date >= new Date(Date.parse(today) - 6 * 864e5).toISOString().slice(0, 10)).reduce((n, t) => n + (+t.minutes), 0);
  const cl = ov?.balance.find(b => b.code === 'CL');
  const projects = os.records('project').filter(p => p.status === 'active' && (p.data.members || []).includes(S.user.id));
  return <>
    <Header kicker="TEAM MEMBER" heading={`Hello, ${S.user.name.split(' ')[0]}.`} sub="Your tasks, your projects and your day.">
      <Btn action="apply-leave" onClick={() => openApplyLeave(os, reload)}>Apply leave</Btn>
      <a className="button primary" href="#mywork">Open my work</a>
    </Header>
    <QuickActions />
    <div className="stats">
      <Stat label="My open tasks" value={mine.length} sub={`${mine.filter(r => r.due_date && r.due_date <= new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10)).length} due this week`} />
      <Stat label="Overdue" value={mine.filter(r => r.due_date && r.due_date < today).length} sub="Past due date" cls={mine.some(r => r.due_date && r.due_date < today) ? 'warning' : ''} />
      <Stat label="Hours, last 7 days" value={(weekMins / 60).toFixed(1) + ' h'} sub="From Time" />
      <Stat label="Leave balance" value={cl ? cl.balance : '—'} sub="Casual leave left" />
    </div>
    <div className="dashboard-grid">
      <section className="panel">
        <div className="panel-heading"><div><h2>My tasks</h2><p>Ordered by due date</p></div><a href="#mywork" className="text-link">My work ↗</a></div>
        <div className="simple-list">{mine.length ? mine.slice(0, 8).map(r => <div key={r.id} onClick={() => openDetails(os, r)} style={{ cursor: 'pointer' }}><span><strong>{r.title}</strong><small>{taskCode(r)} · {os.clientName(r.client_id)} · {os.date(r.due_date)}</small></span><Badge s={r.due_date && r.due_date < today ? 'changes_requested' : r.status} /></div>) : <div><span><strong>Your queue is clear</strong><small>New work appears here when it is assigned to you.</small></span></div>}</div>
      </section>
      <div className="stack">
        {ov && <PunchCard me={ov.attendance.me} onChange={reload} compact />}
        <section className="panel"><div className="panel-heading"><div><h2>My leave</h2><p>{ov?.balance && new Date().getFullYear()}</p></div><a href="#leave" className="text-link">Leave ↗</a></div>
          {ov && <BalanceTable balances={ov.balance.filter(b => !b.unlimited)} />}
          <div className="simple-list">{(ov?.my_requests || []).slice(0, 3).map(r => <div key={r.id}><span><strong>{r.code} · {r.type} · {range(r)}</strong><small>{r.status === 'pending' ? 'Waiting for ' + r.approver_name : 'Decided by ' + os.person(r.decided_by)}</small></span><LeaveBadge s={r.status} /></div>)}</div></section>
      </div>
    </div>
    {projects.length > 0 && <section className="panel"><div className="panel-heading"><div><h2>My projects</h2><p>Where your work fits</p></div></div>
      <div className="simple-list">{projects.map(p => { const ts = os.records('task').filter(t => t.project_id === p.id && t.status !== 'archived'); const done = ts.filter(t => t.status === 'published').length; return <div key={p.id}><span><strong>{p.title}</strong><small>{os.clientName(p.client_id)} · {done} / {ts.length} delivered</small></span><div className="progress" style={{ width: 120 }}><i style={{ width: (ts.length ? done / ts.length * 100 : 0) + '%' }}></i></div></div>; })}</div></section>}
  </>;
}

// Main Admin keeps the full agency overview and gets a people strip on top of it.
export function AdminPeopleStrip() {
  const os = useOS(), S = os.S;
  const [ov, reload] = useApi('hr/overview');
  if (!ov) return null;
  const c = ov.attendance.counts;
  const teams = {};
  S.team.filter(u => u.role !== 'client').forEach(u => { const t = u.team || 'No team'; teams[t] = teams[t] || []; teams[t].push(u.id); });
  return (<>
    <QuickActions />
    <div className="dashboard-grid">
      <section className="panel">
        <div className="panel-heading"><div><h2>People today</h2><p>{c.present} present · {c.on_leave} on leave · {c.late} late · {c.not_in} not in</p></div><a href="#attendance" className="text-link">Attendance ↗</a></div>
        <div className="simple-list">{Object.entries(teams).map(([t, ids]) => { const rows = [ov.attendance.me, ...ov.attendance.team].filter(r => ids.includes(r.employee_id)); return <div key={t}><span><strong>{t}</strong><small>{ids.length} people</small></span><span className="muted">{rows.filter(r => ['present', 'late'].includes(r.status)).length} present · {rows.filter(r => r.status === 'on_leave').length} on leave</span></div>; })}</div>
      </section>
      <div className="stack">
        <LeaveWaiting waiting={ov.waiting} reload={reload} />
        <PunchCard me={ov.attendance.me} onChange={reload} compact />
      </div>
    </div>
  </>);
}
