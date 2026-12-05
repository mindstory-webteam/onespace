// Attendance requests (0.8) on the web: late in / early out, regularization, overtime, break permission,
// the month report, approvals, and shifts & limits for HR. The mobile app has the same features.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { Area, Btn, Empty, Form, FormError, Input, Select, useOS } from '../ui.jsx';
import { useApi } from './HR.jsx';

export const KIND = {
  late_early: 'Late in / early out', regularize: 'Regularization', overtime: 'Overtime', break: 'Break permission',
};
const RCLS = { pending: 'pending_approval', approved: 'approved', rejected: 'declined' };
const DCLS = { present: 'active', in: 'active', late: 'pending', short: 'pending', leave: 'in_progress', absent: 'declined', holiday: 'configured', weekoff: '', not_in: '', future: '' };
const DLABEL = { present: 'Present', in: 'In now', late: 'Late', short: 'Short', leave: 'On leave', absent: 'Absent', holiday: 'Holiday', weekoff: 'Week off', not_in: 'Not in yet', future: '—' };
const hh = m => `${Math.floor((m || 0) / 60)}h ${String((m || 0) % 60).padStart(2, '0')}m`;
const when = v => (v ? new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '');
const day = d => new Date(d + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const detailOf = r => (r.kind === 'late_early' ? [r.from_time && `in by ${r.from_time}`, r.to_time && `out at ${r.to_time}`].filter(Boolean).join(' · ')
  : r.kind === 'regularize' ? r.punches.map(p => `${p.type} ${p.time}`).join(' · ') : `${r.from_time}–${r.to_time} · ${hh(r.minutes)}`);

export function openAttRequest(os, kind = 'late_early', date = '', onDone) {
  os.openDialog('New attendance request', () => <AttRequestForm kind={kind} date={date || os.today()} onDone={onDone} />);
}

function AttRequestForm({ kind: k0, date, onDone }) {
  const os = useOS();
  const [kind, setKind] = useState(k0);
  const [sub, setSub] = useState('late');
  const [shiftTimes, setShiftTimes] = useState(false);
  const [pairs, setPairs] = useState(1);
  const [sum] = useApi('hr/attendance/summary');
  const sh = sum?.shift;
  return (
    <Form onSubmit={async form => {
      const v = Object.fromEntries(new FormData(form));
      const b = { kind, date: v.date, reason: v.reason };
      if (kind === 'late_early') Object.assign(b, { sub_type: sub, from_time: sub !== 'early' ? v.from_time : '', to_time: sub !== 'late' ? v.to_time : '' });
      if (kind === 'regularize') Object.assign(b, shiftTimes ? { as_per_shift: true } : { punches: Array.from({ length: pairs * 2 }, (_, i) => ({ type: i % 2 ? 'out' : 'in', time: v['p' + i] })) });
      if (kind === 'overtime' || kind === 'break') Object.assign(b, { from_time: v.from_time, to_time: v.to_time });
      const r = await api('hr/attendance/requests', b);
      os.closeDialog(); os.toast(`${r.code} sent to ${r.approver_name} for approval.`); await os.refresh(); await onDone?.();
    }}>
      <div className="form-content">
        <Select label="Request" name="kind" value={kind} onChange={e => setKind(e.target.value)} options={Object.entries(KIND)} />
        {sum && <p className="hint">Shift {sh.code} · {sh.start}–{sh.end}. {{
          late_early: `${Math.max(0, sum.limits.late_early - sum.used.late_early)} of ${sum.limits.late_early} left this month.`,
          regularize: `${Math.max(0, sum.limits.regularize - sum.used.regularize)} of ${sum.limits.regularize} left this month, for the last ${sum.limits.regularize_days} days.`,
          overtime: `From your shift end, at least ${sum.limits.ot_min_minutes} min, inside your punched time.`,
          break: `${hh(Math.max(0, sum.limits.break_minutes - sum.used.break_minutes))} left this month, inside your shift.`,
        }[kind]}</p>}
        <Input label="Date *" name="date" type="date" value={date} required />
        {kind === 'late_early' && <>
          <div className="field"><span>Type *</span><div className="row-gap">{[['late', 'Late in'], ['early', 'Early out'], ['both', 'Both']].map(([v, l]) => <label key={v} className="check-label"><input type="radio" name="sub" checked={sub === v} onChange={() => setSub(v)} /> {l}</label>)}</div></div>
          <div className="form-grid">
            {sub !== 'early' && <Input label="I will arrive by *" name="from_time" type="time" required />}
            {sub !== 'late' && <Input label="I will leave at *" name="to_time" type="time" required />}
          </div>
        </>}
        {kind === 'regularize' && <>
          <label className="check-label"><input type="checkbox" checked={shiftTimes} onChange={e => setShiftTimes(e.target.checked)} /> As per shift time{sh ? ` (${sh.start}–${sh.end})` : ''}</label>
          {!shiftTimes && <>{Array.from({ length: pairs }, (_, i) => <div key={i} className="form-grid"><Input label={`Log in ${pairs > 1 ? i + 1 : ''} *`} name={'p' + i * 2} type="time" required /><Input label={`Log out ${pairs > 1 ? i + 1 : ''} *`} name={'p' + (i * 2 + 1)} type="time" required /></div>)}
            <button type="button" className="text-button" onClick={() => setPairs(n => Math.min(6, n + 1))}>+ Add punch</button></>}
        </>}
        {(kind === 'overtime' || kind === 'break') && <div className="form-grid"><Input label="From *" name="from_time" type="time" required /><Input label="To *" name="to_time" type="time" required /></div>}
        <Area label={kind === 'break' ? 'Purpose *' : 'Reason *'} name="reason" required />
        <p className="hint">Goes to your Team Head, then HR. {kind === 'regularize' ? 'Approved punches replace that day; the original log stays in the Audit trail.' : ''}</p>
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Send request</button></div>
    </Form>
  );
}

function AttDecision({ r, onDone }) {
  const os = useOS();
  const [d] = useApi('hr/attendance/requests/' + r.id);
  const x = d || r;
  return (
    <Form onSubmit={async (form, e) => {
      const action = e.nativeEvent.submitter?.value || 'approve';
      if (action === 'delete' && !window.confirm(`Delete ${r.code}?`)) return;
      const out = await api(`hr/attendance/requests/${r.id}/decision`, { action, note: new FormData(form).get('note') || '' });
      os.closeDialog();
      os.toast(action === 'approve' ? (out.status === 'approved' ? 'Approved.' : `Approved. Sent to ${out.approver_name}.`) : action === 'reject' ? 'Rejected.' : 'Request deleted.');
      await os.refresh(); await onDone?.();
    }}>
      <div className="form-content">
        <div className="detail-grid">
          <div><small>Request</small><strong>{KIND[x.kind]}{x.kind === 'late_early' ? ` · ${{ late: 'late in', early: 'early out', both: 'both' }[x.sub_type]}` : ''}</strong></div>
          <div><small>Status</small><strong><span className={'badge ' + RCLS[x.status]}><i></i>{x.status}</span></strong></div>
          <div><small>Date</small><strong>{day(x.date)}</strong></div><div><small>Details</small><strong>{detailOf(x)}</strong></div>
          <div><small>Person</small><strong>{x.employee_name}</strong></div><div><small>Sent</small><strong>{when(x.created_at)}</strong></div>
        </div>
        <p className="prose mt">{x.reason}</p>
        {d?.timeline && <><h3 className="mt">Approval</h3><ol className="timeline">{d.timeline.map(a => (
          <li key={a.step} className={'tl-' + a.status}><strong>{a.name}</strong> <small>· {a.role}</small><br />
            <span>{{ approved: 'Approved · ' + when(a.decided_at), pending: 'Waiting for approval', rejected: 'Rejected · ' + when(a.decided_at), waiting: 'Next, after the step above', skipped: 'Not needed' }[a.status]}</span>
            {a.remark && <p className="hint">“{a.remark}”</p>}</li>))}</ol></>}
        {x.can_decide && <Area label="Remark (optional)" name="note" />}
        <FormError />
      </div>
      <div className="form-footer">
        <Btn action="close" onClick={os.closeDialog}>Close</Btn>
        {x.can_delete && <button className="button" name="action" value="delete">Delete request</button>}
        {x.can_decide && <><button className="button" name="action" value="reject">Reject</button><button className="button primary" name="action" value="approve">Approve</button></>}
      </div>
    </Form>
  );
}

export function AttRequestsPanel() {
  const os = useOS(), S = os.S;
  const approver = S.permissions.hr || S.user.role === 'head';
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('pending');
  const [scope, setScope] = useState('mine');
  const [mode, setMode] = useState('list');
  const [d, reload] = useApi(`hr/attendance/requests?scope=${scope}&kind=${kind}&status=${status}&per_page=50`);
  const [ap, reloadAp] = useApi('hr/attendance/approvals');
  const reloadAll = async () => { await reload(); await reloadAp(); };
  const open = r => os.openDialog(`${r.code} · ${r.employee_name}`, () => <AttDecision r={r} onDone={reloadAll} />);
  const rows = mode === 'approvals' ? (ap?.requests || []).filter(r => !kind || r.kind === kind) : d?.requests || [];
  return (
    <section className="panel mt">
      <div className="panel-heading"><div><h2>Attendance requests</h2><p>Late in / early out, regularization, overtime and break permission. Team Head approves first, then HR.</p></div>
        <div className="heading-actions">
          {(ap?.waiting || 0) > 0 && <button className={'button' + (mode === 'approvals' ? ' primary' : '')} onClick={() => setMode(mode === 'approvals' ? 'list' : 'approvals')}>Approval <span className="nav-count">{ap.waiting}</span></button>}
          <button className="button primary" onClick={() => openAttRequest(os, kind || 'late_early', '', reloadAll)}>+ New request</button>
        </div></div>
      <div className="filters" style={{ padding: '0 22px' }}>
        <div className="segmented">{[['', 'All'], ...Object.entries(KIND)].map(([v, l]) => <button key={v} className={kind === v ? 'selected' : ''} onClick={() => setKind(v)}>{l}</button>)}</div>
        {mode === 'list' && <div className="segmented">{['pending', 'approved', 'rejected'].map(s => <button key={s} className={status === s ? 'selected' : ''} onClick={() => setStatus(s)}>{s[0].toUpperCase() + s.slice(1)} · {d?.counts[s] || 0}</button>)}</div>}
        {mode === 'list' && approver && <div className="segmented">{[['mine', 'Mine'], ['team', S.permissions.hr ? 'Everyone' : 'My team']].map(([v, l]) => <button key={v} className={scope === v ? 'selected' : ''} onClick={() => setScope(v)}>{l}</button>)}</div>}
      </div>
      {rows.length ? <div className="table-wrap"><table>
        <thead><tr><th>Request</th><th>Person</th><th>Type</th><th>Date</th><th>Details</th><th>Reason</th><th>Waiting for</th><th>Status</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.id} data-open onClick={() => open(r)}>
          <td><strong>{r.code}</strong></td><td>{r.employee_name}</td><td>{KIND[r.kind]}</td><td>{day(r.date)}</td><td>{detailOf(r)}</td><td className="truncate">{r.reason}</td>
          <td>{r.status === 'pending' ? `${r.approver_name}${r.steps > 1 ? ` (${r.step_now}/${r.steps})` : ''}` : '—'}</td>
          <td><span className={'badge ' + RCLS[r.status]}><i></i>{r.status}</span>{r.can_decide && <small className="text-link"> Review →</small>}</td></tr>)}</tbody>
      </table></div> : <Empty text={mode === 'approvals' ? 'Nothing waiting for you' : `No ${status} requests`} sub="Requests appear here as soon as they are sent." />}
    </section>
  );
}

export function AttMonthPanel() {
  const os = useOS(), S = os.S;
  const [month, setMonth] = useState(os.today().slice(0, 7));
  const [emp, setEmp] = useState('');
  const [y, m] = month.split('-').map(Number);
  const last = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
  const [d] = useApi(`hr/attendance/report?from=${month}-01&to=${last}${emp ? '&employee_id=' + emp : ''}`);
  const people = S.team.filter(u => (S.hr?.scope_ids || []).includes(u.id));
  const t = d?.totals;
  return (
    <section className="panel mt">
      <div className="panel-heading"><div><h2>Monthly report{d?.name ? ' · ' + d.name : ''}</h2><p>{d ? `Shift ${d.shift.code} · ${d.shift.start}–${d.shift.end}` : ''}</p></div>
        <div className="heading-actions">
          {people.length > 1 && <select className="date-input" value={emp} onChange={e => setEmp(e.target.value)} aria-label="Person"><option value="">Me</option>{people.filter(u => u.id !== S.user.id).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select>}
          <input className="date-input" type="month" value={month} onChange={e => setMonth(e.target.value)} aria-label="Month" />
        </div></div>
      {t && <div className="stats" style={{ padding: '0 22px' }}>
        {[['Present', t.present], ['Late', t.late], ['Absent', t.absent], ['Worked', hh(t.worked_minutes)], ['Shortage', hh(t.short_minutes)], ['Overtime', hh(t.overtime_minutes)]].map(([l, v]) => <article key={l} className="stat"><span>{l}</span><strong>{v}</strong></article>)}
      </div>}
      {d && <div className="table-wrap"><table>
        <thead><tr><th>Day</th><th>Status</th><th>In</th><th>Out</th><th>Worked</th><th>Late</th><th>Short</th><th>OT</th><th></th></tr></thead>
        <tbody>{d.days.filter(x => x.status !== 'future').reverse().map(x => <tr key={x.date}>
          <td><strong>{day(x.date)}</strong></td><td><span className={'badge ' + DCLS[x.status]}><i></i>{DLABEL[x.status]}</span></td><td>{x.first_in || '—'}</td><td>{x.last_out || '—'}</td>
          <td>{x.worked_minutes ? hh(x.worked_minutes) : '—'}</td><td>{x.late_minutes ? hh(x.late_minutes) : '—'}</td><td>{x.short_minutes ? hh(x.short_minutes) : '—'}</td><td>{x.overtime_minutes ? hh(x.overtime_minutes) : '—'}</td>
          <td>{!emp && ['absent', 'short', 'late'].includes(x.status) && <button className="text-button" onClick={() => openAttRequest(os, 'regularize', x.date)}>Regularize</button>}</td></tr>)}</tbody>
      </table></div>}
    </section>
  );
}

export function AttRulesPanel() {
  const os = useOS();
  const [d, reload] = useApi('hr/shifts');
  if (!d?.can_edit) return null;
  const editShift = s => os.openDialog(s ? 'Edit shift' : 'Add shift', () => (
    <Form onSubmit={async form => { const v = Object.fromEntries(new FormData(form)); await api('hr/shifts', { id: s?.id || 0, ...v, active: v.active === 'on' }); os.closeDialog(); os.toast('Shift saved.'); await reload(); }}>
      <div className="form-content">
        <div className="form-grid"><Input label="Code *" name="code" value={s?.code || ''} required /><Input label="Name" name="name" value={s?.name || ''} /></div>
        <div className="form-grid"><Input label="Start *" name="start_time" type="time" value={s?.start_time || '09:30'} required /><Input label="End *" name="end_time" type="time" value={s?.end_time || '18:30'} required /></div>
        <label className="check-label"><input type="checkbox" name="active" defaultChecked={s ? !!s.active : true} /> Active</label>
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Save shift</button></div>
    </Form>
  ));
  const editLimits = () => os.openDialog('Attendance limits', () => (
    <Form onSubmit={async form => { const v = Object.fromEntries(new FormData(form)); await api('hr/attendance/rules', Object.fromEntries(Object.entries(v).map(([k, x]) => [k, +x]))); os.closeDialog(); os.toast('Limits saved.'); await reload(); }}>
      <div className="form-content">
        <div className="form-grid"><Input label="Late in / early out a month" name="late_early_limit" type="number" min="0" value={d.rules.late_early_limit} /><Input label="Regularizations a month" name="regularize_limit" type="number" min="0" value={d.rules.regularize_limit} /></div>
        <div className="form-grid"><Input label="Regularize up to (days back)" name="regularize_days" type="number" min="1" value={d.rules.regularize_days} /><Input label="Break permission a month (minutes)" name="break_limit_minutes" type="number" min="0" value={d.rules.break_limit_minutes} /></div>
        <div className="form-grid"><Input label="Overtime from (minutes after shift)" name="ot_min_minutes" type="number" min="0" value={d.rules.ot_min_minutes} /><Input label="Required work a day (minutes)" name="required_minutes" type="number" min="60" value={d.rules.required_minutes} /></div>
        <p className="hint">Late grace and working days are in Leave → Attendance rules.</p>
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Save limits</button></div>
    </Form>
  ));
  const assign = async (employee_id, shift_id) => { await os.act(() => api('hr/shifts/assign', { employee_id, shift_id: +shift_id }), 'Shift assigned.'); await reload(); };
  return (
    <section className="panel mt">
      <div className="panel-heading"><div><h2>Shifts & limits</h2><p>HR and Main Admin. People without a shift use the first active one.</p></div>
        <div className="heading-actions"><button className="button" onClick={editLimits}>Limits</button><button className="button primary" onClick={() => editShift(null)}>+ Add shift</button></div></div>
      <div className="dashboard-grid" style={{ padding: '0 22px 22px', marginBottom: 0 }}>
        <div className="table-wrap"><table><thead><tr><th>Shift</th><th>Time</th><th>Status</th></tr></thead>
          <tbody>{d.shifts.map(s => <tr key={s.id} data-open onClick={() => editShift(s)}><td><strong>{s.code}</strong> {s.name}</td><td>{s.start_time}–{s.end_time}</td><td>{s.active ? 'Active' : 'Off'}</td></tr>)}</tbody></table></div>
        <div className="table-wrap"><table><thead><tr><th>Person</th><th>Shift</th></tr></thead>
          <tbody>{d.people.map(p => <tr key={p.id}><td>{p.name}</td><td><select value={p.shift_id} onChange={e => assign(p.id, e.target.value)} aria-label={'Shift for ' + p.name}>{d.shifts.filter(s => s.active).map(s => <option key={s.id} value={s.id}>{s.code} · {s.start_time}–{s.end_time}</option>)}</select></td></tr>)}</tbody></table></div>
      </div>
      <p className="panel-note">Late in / early out: {d.rules.late_early_limit} a month · Regularize: {d.rules.regularize_limit} a month, last {d.rules.regularize_days} days · Break: {hh(d.rules.break_limit_minutes)} a month · Overtime from {d.rules.ot_min_minutes} min after shift.</p>
    </section>
  );
}
