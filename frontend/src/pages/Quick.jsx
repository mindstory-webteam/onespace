// Quick actions: Payslips (and HR Payroll), Documents, Opinions, Holidays, plus the quick-action tiles.
import { useState } from 'react';
import { api, upload } from '../lib/api.js';
import { Area, Btn, Empty, Form, FormError, Header, Input, Select, Stat, useOS } from '../ui.jsx';
import { useApi } from './HR.jsx';

const money = v => '₹' + Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const monthName = m => new Date(m + '-01T12:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const dayName = d => new Date(d + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const KIND = { national: ['in_progress', 'National'], company: ['active', 'Company'], optional: ['', 'Optional'] };
const DOC = { requested: ['pending', 'Requested'], uploaded: ['client_review', 'In review'], verified: ['active', 'Verified'], returned: ['declined', 'Returned'], issued: ['active', 'Issued'], published: ['in_progress', 'Company'] };

// Files and payslips open in a new tab through a short-lived signed link.
async function openSigned(path, key = 'url') {
  const w = window.open('', '_blank');
  try { const data = await api(path); w.location = data[key]; } catch (e) { w?.close(); throw e; }
}

// ---- quick action tiles (dashboards) --------------------------------------------------------

export function QuickActions() {
  const os = useOS(), q = os.S.hr?.quick || {};
  const items = [
    ['leave', '☘', 'Leave', os.S.hr?.leave_waiting], ['attendance', '◴', 'Attendance'], [os.S.permissions.hr ? 'payroll' : 'payslips', '₹', os.S.permissions.hr ? 'Payroll' : 'Payslip', q.payslip_new && !os.S.permissions.hr ? 'New' : 0],
    ['documents', '▤', 'Documents', q.documents], ['opinions', '◌', 'Opinions', q.opinions], ['holidays', '☼', 'Holidays'],
  ];
  return (
    <section className="quick-actions">
      <div className="panel-heading" style={{ padding: 0, marginBottom: 12 }}><div><h2>Quick actions</h2></div>
        {q.next_holiday && <a className="text-link" href="#holidays">Next holiday · {q.next_holiday.name} · {q.next_holiday.days_away === 0 ? 'today' : `in ${q.next_holiday.days_away} days`} ↗</a>}</div>
      <div className="quick-grid">{items.map(([page, icon, label, n]) => (
        <a key={page} href={'#' + page} className="quick-tile"><span className={'quick-icon q-' + page}>{icon}</span><strong>{label}</strong>{n ? <span className="quick-count">{n}</span> : null}</a>
      ))}</div>
    </section>
  );
}

// ---- Payslips (everyone) --------------------------------------------------------------------

export function PayslipsPage() {
  const os = useOS();
  const [d] = useApi('hr/payslips');
  const [sel, setSel] = useState(null);
  const slip = sel || d?.payslips[0];
  const print = async s => { try { await openSigned(`hr/payslips/${s.id}`, 'print_url'); } catch (e) { os.toast(e.message, true); } };
  return <>
    <Header kicker="YOU" heading="Payslips" sub="Your monthly payslips. Only you and HR can see them." />
    <div className="stats">
      <Stat label="Last net pay" value={d?.payslips[0] ? money(d.payslips[0].net) : '—'} sub={d?.payslips[0] ? monthName(d.payslips[0].month) : 'No payslips yet'} />
      <Stat label="Paid this year" value={d ? money(d.paid_this_year) : '—'} sub="Published payslips" />
      <Stat label="LOP days this year" value={d?.lop_this_year ?? '—'} sub="From approved leave" />
    </div>
    {d && !d.payslips.length ? <section className="panel"><Empty text="No payslips yet" sub="HR publishes payslips each month. They appear here." /></section> :
      <div className="dashboard-grid">
        <section className="panel"><div className="table-wrap"><table>
          <thead><tr><th>Month</th><th className="right">Gross</th><th className="right">Deductions</th><th className="right">LOP days</th><th className="right">Net pay</th><th></th></tr></thead>
          <tbody>{(d?.payslips || []).map(s => <tr key={s.id} data-open onClick={() => setSel(s)} className={slip?.id === s.id ? 'selected-row' : ''}>
            <td><strong>{monthName(s.month)}</strong></td><td className="right">{money(s.data.gross)}</td><td className="right">{money(s.data.total_deductions)}</td><td className="right">{s.data.lop_days}</td><td className="right"><strong>{money(s.net)}</strong></td>
            <td><Btn action="print" cls="text-button" onClick={e => { e.stopPropagation(); print(s); }}>PDF</Btn></td></tr>)}</tbody>
        </table></div></section>
        {slip && <PayslipCard s={slip} onPrint={() => print(slip)} />}
      </div>}
  </>;
}

function PayslipCard({ s, onPrint }) {
  const d = s.data;
  return (
    <section className="panel">
      <div className="panel-heading"><div><h2>{monthName(s.month)}</h2><p>{d.paid_days} paid of {d.working_days} working days · {d.lop_days} LOP</p></div><Btn action="print" cls="button primary" onClick={onPrint}>Print / save PDF</Btn></div>
      <div className="payslip-net"><small>Net pay</small><strong>{money(s.net)}</strong></div>
      <div className="table-wrap"><table><tbody>
        {d.earnings.map(([k, v]) => <tr key={k}><td>{k}</td><td className="right">{money(v)}</td></tr>)}
        <tr><td><strong>Gross earnings</strong></td><td className="right"><strong>{money(d.gross)}</strong></td></tr>
        {d.deductions.map(([k, v]) => <tr key={k}><td>{k}</td><td className="right">−{money(v)}</td></tr>)}
        <tr><td><strong>Total deductions</strong></td><td className="right"><strong>−{money(d.total_deductions)}</strong></td></tr>
      </tbody></table></div>
    </section>
  );
}

// ---- Payroll (HR) ---------------------------------------------------------------------------

export function PayrollPage() {
  const os = useOS();
  const [month, setMonth] = useState(os.today().slice(0, 7));
  const [d, reload] = useApi('hr/payroll?month=' + month);
  if (!os.S.permissions.hr) return <PayslipsPage />;
  const act = async (path, msg) => { try { await api(path, { month }); os.toast(msg); await reload(); } catch (e) { os.toast(e.message, true); } };
  const rows = d?.rows || [];
  const editSalary = r => os.openDialog('Salary · ' + r.name, () => (
    <Form onSubmit={async form => {
      const b = Object.fromEntries(new FormData(form));
      await api('hr/salary', { employee_id: r.employee_id, ...Object.fromEntries(Object.entries(b).map(([k, v]) => [k, +v || 0])) });
      os.closeDialog(); os.toast('Salary saved. Generate drafts to update payslips.'); await reload();
    }}>
      <div className="form-content">
        <p className="hint">Monthly amounts in rupees. Loss-of-pay days come from approved LOP leave.</p>
        <div className="form-grid"><Input label="Basic" name="basic" type="number" min="0" step="0.01" value={r.salary?.basic ?? ''} required /><Input label="House rent allowance" name="hra" type="number" min="0" step="0.01" value={r.salary?.hra ?? ''} /></div>
        <div className="form-grid"><Input label="Special allowance" name="special" type="number" min="0" step="0.01" value={r.salary?.special ?? ''} /><Input label="Provident fund (% of basic)" name="pf_percent" type="number" min="0" max="100" step="0.01" value={r.salary?.pf_percent ?? 12} /></div>
        <div className="form-grid"><Input label="Professional tax" name="professional_tax" type="number" min="0" step="0.01" value={r.salary?.professional_tax ?? 200} /><Input label="Income tax (TDS)" name="tds" type="number" min="0" step="0.01" value={r.salary?.tds ?? 0} /></div>
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Save salary</button></div>
    </Form>
  ));
  const label = { draft: ['pending', 'Draft'], published: ['active', 'Published'], not_generated: ['', 'Not generated'], no_salary: ['declined', 'Salary not set'] };
  return <>
    <Header kicker="PEOPLE & HR" heading="Payroll" sub="Monthly payslips from each person's salary and approved leave (LOP). Employees see a payslip only after you publish it.">
      <input className="date-input" type="month" value={month} onChange={e => setMonth(e.target.value)} aria-label="Month" />
      <Btn action="generate" onClick={() => act('hr/payroll/generate', 'Drafts updated.')}>Generate drafts</Btn>
      <Btn action="publish" cls="button primary" onClick={() => act('hr/payroll/publish', 'Payslips published.')}>Publish payslips</Btn>
    </Header>
    <div className="stats">
      <Stat label="Total net pay" value={d ? money(d.total_net) : '—'} sub={monthName(month)} />
      <Stat label="Ready" value={rows.filter(r => ['draft', 'published'].includes(r.status)).length} sub="Drafts and published" />
      <Stat label="Needs a look" value={rows.filter(r => r.status === 'no_salary').length} sub="Salary not set" cls={rows.some(r => r.status === 'no_salary') ? 'warning' : ''} />
      <Stat label="LOP days" value={rows.reduce((n, r) => n + (r.data?.lop_days || 0), 0)} sub="From approved leave" />
    </div>
    <section className="panel"><div className="table-wrap"><table>
      <thead><tr><th>Person</th><th className="right">Paid days</th><th className="right">LOP</th><th className="right">Gross</th><th className="right">Deductions</th><th className="right">Net pay</th><th>Status</th><th></th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.employee_id}><td><strong>{r.name}</strong><small>{r.team}</small></td>
        <td className="right">{r.data ? r.data.paid_days : '—'}</td><td className="right">{r.data ? r.data.lop_days : '—'}</td><td className="right">{r.data ? money(r.data.gross) : '—'}</td>
        <td className="right">{r.data ? money(r.data.total_deductions) : '—'}</td><td className="right"><strong>{r.data ? money(r.data.net) : '—'}</strong></td>
        <td><span className={'badge ' + label[r.status][0]}><i></i>{label[r.status][1]}</span></td>
        <td><Btn action="salary" cls="text-button" onClick={() => editSalary(r)}>{r.salary_set ? 'Edit salary' : 'Set salary'}</Btn></td></tr>)}</tbody>
    </table></div><p className="panel-note">Publishing locks those payslips and shows them to each person. Written to the Audit trail; amounts are not copied into it.</p></section>
  </>;
}

// ---- Documents ------------------------------------------------------------------------------

export function DocumentsPage() {
  const os = useOS(), S = os.S;
  const [tab, setTab] = useState('all');
  const [d, reload] = useApi('hr/documents');
  const docs = d?.documents || [];
  const shown = docs.filter(x => tab === 'all' || (tab === 'mine' ? x.employee_id === S.user.id : tab === 'company' ? x.category === 'company' : x.employee_id !== S.user.id && x.category !== 'company'));
  const view = async x => { try { await openSigned(`hr/documents/${x.id}/link`); } catch (e) { os.toast(e.message, true); } };
  const review = async (x, action, note) => { try { await api(`hr/documents/${x.id}/review`, { action, note }); os.toast('Saved.'); await reload(); await os.refresh(); } catch (e) { os.toast(e.message, true); } };
  const uploadDialog = (doc = null) => os.openDialog(doc ? 'Upload · ' + doc.title : 'Upload document', () => (
    <Form onSubmit={async form => {
      const fd = new FormData(form);
      if (doc) fd.set('id', doc.id);
      await upload('hr/documents/upload', fd);
      os.closeDialog(); os.toast('Uploaded.'); await reload(); await os.refresh();
    }}>
      <div className="form-content">
        {!doc && <Input label="Document name" name="title" required placeholder="Aadhaar card, PAN card…" />}
        {!doc && d?.can_manage && <div className="form-grid">
          <Select label="Type" name="category" options={[['personal', 'Personal document'], ['letter', 'Letter from HR'], ['company', 'Company document (everyone)']]} />
          <Select label="For" name="employee_id" options={[[0, 'Me / everyone'], ...S.team.filter(u => u.role !== 'client').map(u => [u.id, u.name])]} />
        </div>}
        {!doc && d?.can_manage && <label className="check-label"><input type="checkbox" name="ack_required" value="1" /> Ask everyone to acknowledge it (company documents)</label>}
        <label>File (PDF, JPG, PNG or WebP · up to 10 MB)<input type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp" required /></label>
        <p className="hint">Personal documents are visible only to you and HR. HR verifies them.</p>
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Upload</button></div>
    </Form>
  ));
  const requestDialog = () => os.openDialog('Request a document', () => (
    <Form onSubmit={async form => {
      const b = Object.fromEntries(new FormData(form));
      await api('hr/documents/request', { ...b, employee_id: +b.employee_id });
      os.closeDialog(); os.toast('Request sent.'); await reload();
    }}>
      <div className="form-content">
        <Select label="From" name="employee_id" options={S.team.filter(u => u.role !== 'client').map(u => [u.id, u.name])} />
        <div className="form-grid"><Input label="Document" name="title" required placeholder="PAN card" /><Input label="Due" name="due_date" type="date" /></div>
        <Area label="Note" name="note" />
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Send request</button></div>
    </Form>
  ));
  const returnDialog = x => os.openDialog('Return · ' + x.title, () => (
    <Form onSubmit={async form => { await review(x, 'return', new FormData(form).get('note')); os.closeDialog(); }}>
      <div className="form-content"><Area label="What should be fixed?" name="note" required /><FormError /></div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Return</button></div>
    </Form>
  ));
  const st = x => DOC[x.status] || ['', x.status];
  return <>
    <Header kicker={d?.can_manage ? 'PEOPLE & HR' : 'YOU'} heading="Documents" sub={d?.can_manage ? 'Everyone’s documents: verify uploads, request what you need, issue letters and publish policies.' : 'Your letters and ID proofs, and company policies.'}>
      {d?.can_manage && <Btn action="request-doc" onClick={requestDialog}>Request a document</Btn>}
      <Btn action="upload-doc" cls="button primary" onClick={() => uploadDialog()}>Upload document</Btn>
    </Header>
    {(d?.needs_action.length > 0 || d?.to_verify.length > 0) && <div className="dashboard-grid">
      {d.needs_action.length > 0 && <section className="panel"><div className="panel-heading"><div><h2>Needs your action</h2><p>{d.needs_action.length} item(s)</p></div></div>
        <div className="simple-list">{d.needs_action.map(x => <div key={x.id}><span><strong>{x.category === 'company' ? 'Read and acknowledge: ' + x.title : (x.status === 'returned' ? 'Upload again: ' : 'Upload: ') + x.title}</strong><small>{x.note || (x.due_date ? 'Due ' + dayName(x.due_date) : 'Requested by HR')}</small></span>
          {x.category === 'company' ? <span className="row-actions"><Btn action="view" cls="text-button" onClick={() => view(x)}>Open</Btn><Btn action="ack" cls="button primary" onClick={() => review(x, 'acknowledge')}>Acknowledge</Btn></span> : <Btn action="upload" cls="button primary" onClick={() => uploadDialog(x)}>Upload</Btn>}</div>)}</div></section>}
      {d.to_verify.length > 0 && <section className="panel"><div className="panel-heading"><div><h2>To verify</h2><p>Uploaded by employees</p></div></div>
        <div className="simple-list">{d.to_verify.map(x => <div key={x.id}><span><strong>{x.title}</strong><small>{x.employee_name} · {x.name}</small></span>
          <span className="row-actions"><Btn action="view" cls="text-button" onClick={() => view(x)}>Open</Btn><Btn action="return" onClick={() => returnDialog(x)}>Return</Btn><Btn action="verify" cls="button primary" onClick={() => review(x, 'verify')}>Verify</Btn></span></div>)}</div></section>}
    </div>}
    <div className="filters"><div className="segmented">{[['all', 'All'], ['mine', 'Mine'], ['company', 'Company'], ...(d?.can_manage ? [['others', 'Employees']] : [])].map(([v, l]) => <button key={v} className={tab === v ? 'selected' : ''} onClick={() => setTab(v)}>{l} · {docs.filter(x => v === 'all' || (v === 'mine' ? x.employee_id === S.user.id : v === 'company' ? x.category === 'company' : x.employee_id !== S.user.id && x.category !== 'company')).length}</button>)}</div></div>
    <section className="panel">{shown.length ? <div className="table-wrap"><table>
      <thead><tr><th>Document</th><th>For</th><th>Type</th><th>Updated</th><th>Status</th><th></th></tr></thead>
      <tbody>{shown.map(x => <tr key={x.id}><td><strong>{x.title}</strong><small>{x.name || 'No file yet'}{x.acks !== null && x.category === 'company' && x.ack_required ? ` · ${x.acks} acknowledged` : ''}</small></td><td>{x.employee_name}</td>
        <td>{{ personal: 'Personal', letter: 'Letter', company: 'Company' }[x.category]}</td><td>{new Date(x.updated_at).toLocaleDateString('en-IN')}</td>
        <td><span className={'badge ' + st(x)[0]}><i></i>{st(x)[1]}</span></td>
        <td className="row-actions">{x.has_file && <Btn action="view" cls="text-button" onClick={() => view(x)}>Open</Btn>}{d.can_manage && <Btn action="delete" cls="text-button" onClick={() => window.confirm('Delete this document?') && review(x, 'delete')}>Delete</Btn>}</td></tr>)}</tbody>
    </table></div> : <Empty text="No documents here" sub="Uploads and HR letters appear here." />}</section>
  </>;
}

// ---- Opinions -------------------------------------------------------------------------------

function PollCard({ p, onDone }) {
  const os = useOS();
  const [ans, setAns] = useState(p.my_answers || p.questions.map(q => (q.type === 'text' ? '' : null)));
  const [open, setOpen] = useState(p.kind === 'poll' || !p.my_answers);
  const send = async () => { try { await api(`hr/opinions/${p.id}/answer`, { answers: ans }); os.toast(p.kind === 'poll' ? 'Vote saved.' : 'Thank you. Answers saved.'); await onDone(); await os.refresh(); } catch (e) { os.toast(e.message, true); } };
  const close = async () => { try { await api(`hr/opinions/${p.id}/answer`, { close: true }); await onDone(); } catch (e) { os.toast(e.message, true); } };
  const set = (i, v) => setAns(a => a.map((x, k) => (k === i ? v : x)));
  return (
    <section className="panel">
      <div className="panel-heading"><div><span className={'badge ' + (p.kind === 'poll' ? 'in_progress' : 'pending')}><i></i>{p.kind === 'poll' ? 'Poll' : `Survey · ${p.questions.length} questions`}</span>
        <h2 style={{ marginTop: 8 }}>{p.title}</h2><p>{p.created_by} · {p.anonymous ? 'anonymous' : 'names visible to HR'} · {p.responses} of {p.eligible} answered{p.closes_on ? ` · ${p.closed ? 'closed' : 'closes ' + dayName(p.closes_on)}` : ''}</p></div>
        {os.S.permissions.hr && !p.closed && <Btn action="close-poll" cls="text-button" onClick={close}>Close</Btn>}</div>
      {p.description && <p className="prose" style={{ padding: '0 22px' }}>{p.description}</p>}
      {open ? <div style={{ padding: '0 22px 22px' }}>{p.questions.map((q, i) => (
        <div key={i} className="poll-q">{p.kind === 'survey' && <p><strong>{i + 1}. {q.text}</strong></p>}
          {q.type === 'choice' && q.options.map((o, k) => { const r = p.results?.[i]; const pct = r?.total ? Math.round(r.counts[k] / r.total * 100) : null; return (
            <button key={k} disabled={p.closed} className={'poll-option ' + (ans[i] === k ? 'on' : '')} onClick={() => set(i, k)}>
              {pct !== null && <i style={{ width: pct + '%' }}></i>}<span>{o}</span>{pct !== null && <b>{pct}%</b>}</button>); })}
          {q.type === 'scale' && <div className="scale">{[1, 2, 3, 4, 5].map(n => <button key={n} disabled={p.closed} className={ans[i] === n ? 'on' : ''} onClick={() => set(i, n)}>{n}</button>)}{p.results?.[i]?.average != null && <span className="muted">Average {p.results[i].average}</span>}</div>}
          {q.type === 'text' && <><textarea rows="3" disabled={p.closed} value={ans[i] || ''} onChange={e => set(i, e.target.value)} />{p.results?.[i]?.texts?.length > 0 && <ul className="muted">{p.results[i].texts.map((t, k) => <li key={k}>{t}</li>)}</ul>}</>}
        </div>))}
        {!p.closed && <Btn action="answer" cls="button primary" onClick={send}>{p.my_answers ? 'Update answer' : p.kind === 'poll' ? 'Vote' : 'Submit answers'}</Btn>}
        {p.my_answers && p.kind === 'poll' && !p.closed && <p className="hint">You voted. You can change your vote until it closes.</p>}
      </div> : <div style={{ padding: '0 22px 22px' }}><p className="hint">You answered this survey. Thank you.</p><Btn action="edit-answers" onClick={() => setOpen(true)}>Change my answers</Btn></div>}
    </section>
  );
}

export function OpinionsPage() {
  const os = useOS();
  const [tab, setTab] = useState('open');
  const [d, reload] = useApi('hr/opinions');
  const polls = (d?.polls || []).filter(p => (tab === 'open' ? !p.closed : p.closed));
  const idea = async b => { try { await api('hr/ideas', b); await reload(); } catch (e) { os.toast(e.message, true); } };
  const newIdea = () => os.openDialog('Share an idea', () => (
    <Form onSubmit={async form => { const b = Object.fromEntries(new FormData(form)); await api('hr/ideas', { ...b, anonymous: !!b.anonymous }); os.closeDialog(); os.toast('Idea posted.'); await reload(); }}>
      <div className="form-content"><Input label="Title" name="title" required /><Area label="Details" name="body" /><label className="check-label"><input type="checkbox" name="anonymous" /> Post anonymously</label><FormError /></div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Post idea</button></div>
    </Form>
  ));
  const newPoll = kind => os.openDialog(kind === 'poll' ? 'New poll' : 'New survey', () => <PollEditor kind={kind} onDone={reload} />);
  return <>
    <Header kicker="PEOPLE" heading="Opinions" sub="Polls, surveys and ideas from the team.">
      {d?.can_manage && <><Btn action="new-poll" onClick={() => newPoll('poll')}>+ Poll</Btn><Btn action="new-survey" onClick={() => newPoll('survey')}>+ Survey</Btn></>}
      <Btn action="new-idea" cls="button primary" onClick={newIdea}>Share an idea</Btn>
    </Header>
    <div className="filters"><div className="segmented">{[['open', 'Open'], ['closed', 'Closed']].map(([v, l]) => <button key={v} className={tab === v ? 'selected' : ''} onClick={() => setTab(v)}>{l} · {(d?.polls || []).filter(p => (v === 'open' ? !p.closed : p.closed)).length}</button>)}</div></div>
    <div className="dashboard-grid">
      <div className="stack">{polls.length ? polls.map(p => <PollCard key={p.id + ':' + p.responses} p={p} onDone={reload} />) : <section className="panel"><Empty text={`No ${tab} polls or surveys`} sub="HR posts them here." /></section>}</div>
      <section className="panel"><div className="panel-heading"><div><h2>Ideas from the team</h2><p>Upvote what you want to see</p></div></div>
        <div className="simple-list">{(d?.ideas || []).length ? d.ideas.map(i => <div key={i.id}><span><strong>{i.title}</strong><small>{i.author} · {i.votes} upvote(s){i.body ? ' · ' + i.body : ''}</small></span>
          <span className="row-actions">{d.can_manage ? <select aria-label="Status" value={i.status} onChange={e => idea({ id: i.id, status: e.target.value })}>{['new', 'review', 'planned', 'done', 'declined'].map(s => <option key={s} value={s}>{s === 'review' ? 'Under review' : s[0].toUpperCase() + s.slice(1)}</option>)}</select> : <span className="badge">{i.status === 'review' ? 'Under review' : i.status}</span>}
            <Btn action="vote" cls={'button' + (i.voted ? ' primary' : '')} onClick={() => idea({ id: i.id, vote: !i.voted })}>▲ {i.votes}</Btn></span></div>) : <div><span><strong>No ideas yet</strong><small>Be the first to share one.</small></span></div>}</div></section>
    </div>
  </>;
}

function PollEditor({ kind, onDone }) {
  const os = useOS();
  const [qs, setQs] = useState(kind === 'poll' ? [] : [{ type: 'choice', text: '', options: 'Yes\nNo' }]);
  return (
    <Form onSubmit={async form => {
      const b = Object.fromEntries(new FormData(form));
      await api('hr/opinions', { kind, title: b.title, description: b.description, closes_on: b.closes_on, anonymous: !!b.anonymous,
        options: (b.options || '').split('\n').map(s => s.trim()).filter(Boolean),
        questions: qs.map(q => ({ ...q, options: q.options.split('\n').map(s => s.trim()).filter(Boolean) })) });
      os.closeDialog(); os.toast('Published.'); await onDone(); await os.refresh();
    }}>
      <div className="form-content">
        <Input label={kind === 'poll' ? 'Question' : 'Title'} name="title" required />
        {kind === 'poll' ? <Area label="Options (one per line)" name="options" required /> : <>
          <Area label="Description" name="description" />
          {qs.map((q, i) => <div key={i} className="group-box">
            <div className="form-grid"><label>Question {i + 1}<input value={q.text} required onChange={e => setQs(x => x.map((y, k) => (k === i ? { ...y, text: e.target.value } : y)))} /></label>
              <label>Answer type<select value={q.type} onChange={e => setQs(x => x.map((y, k) => (k === i ? { ...y, type: e.target.value } : y)))}><option value="choice">Choice</option><option value="scale">1–5 scale</option><option value="text">Text</option></select></label></div>
            {q.type === 'choice' && <label>Options (one per line)<textarea rows="3" value={q.options} onChange={e => setQs(x => x.map((y, k) => (k === i ? { ...y, options: e.target.value } : y)))} /></label>}
          </div>)}
          <Btn action="add-q" cls="text-button" onClick={() => setQs(x => [...x, { type: 'scale', text: '', options: '' }])}>+ Add question</Btn>
        </>}
        <div className="form-grid"><Input label="Closes" name="closes_on" type="date" /><label className="check-label" style={{ alignSelf: 'end' }}><input type="checkbox" name="anonymous" defaultChecked /> Anonymous answers</label></div>
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Publish</button></div>
    </Form>
  );
}

// ---- Holidays -------------------------------------------------------------------------------

export function HolidaysPage() {
  const os = useOS();
  const [year, setYear] = useState(+os.today().slice(0, 4));
  const [d, reload] = useApi('hr/holidays?year=' + year);
  const pick = async (h, on) => { try { await api(`hr/holidays/${h.id}/pick`, { pick: on }); os.toast(on ? 'Optional holiday picked.' : 'Removed.'); await reload(); } catch (e) { os.toast(e.message, true); } };
  const edit = (h = null) => os.openDialog(h ? 'Edit holiday' : 'Add holiday', () => (
    <Form onSubmit={async form => {
      const b = Object.fromEntries(new FormData(form));
      await api('hr/holidays', { ...b, id: h?.id || 0, delete: form.dataset.del === '1' });
      os.closeDialog(); os.toast('Saved.'); await reload(); await os.refresh();
    }}>
      <div className="form-content">
        <Input label="Name" name="name" value={h?.name || ''} required />
        <div className="form-grid"><Input label="Date" name="date" type="date" value={h?.date || ''} required /><Select label="Type" name="kind" value={h?.kind || 'national'} options={[['national', 'National'], ['company', 'Company'], ['optional', 'Optional']]} /></div>
        <p className="hint">National and company holidays are days off for everyone. Optional holidays: each person picks up to {d?.optional_allowed || 2} a year.</p>
        <FormError />
      </div>
      <div className="form-footer">{h && <button className="button" onClick={e => { e.currentTarget.form.dataset.del = '1'; }}>Delete</button>}<Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Save</button></div>
    </Form>
  ));
  const n = d?.next;
  return <>
    <Header kicker="TIME OFF" heading="Holidays" sub={`Holidays are skipped when leave days are counted. Optional: pick ${d?.optional_allowed || 2} a year (${d?.optional_used || 0} picked).`}>
      <div className="segmented">{[year - 1, year, year + 1].map(y => <button key={y} className={y === year ? 'selected' : ''} onClick={() => setYear(y)}>{y}</button>)}</div>
      {d?.can_edit && <Btn action="add-holiday" cls="button primary" onClick={() => edit()}>+ Add holiday</Btn>}
    </Header>
    {n && <section className="holiday-next"><span className="holiday-date"><small>{new Date(n.date + 'T12:00:00').toLocaleDateString('en-IN', { month: 'short' }).toUpperCase()}</small><strong>{n.date.slice(8)}</strong></span>
      <span><small>Next holiday · {n.days_away === 0 ? 'today' : `in ${n.days_away} days`}</small><strong>{n.name}</strong><span>{new Date(n.date + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'long' })} · {KIND[n.kind][1].toLowerCase()} holiday</span></span></section>}
    <section className="panel">{d?.holidays.length ? <div className="table-wrap"><table>
      <thead><tr><th>Date</th><th>Holiday</th><th>Type</th><th></th></tr></thead>
      <tbody>{d.holidays.map(h => <tr key={h.id} className={h.past ? 'muted' : ''}><td>{dayName(h.date)}</td><td><strong>{h.name}</strong></td><td><span className={'badge ' + KIND[h.kind][0]}><i></i>{KIND[h.kind][1]}</span>{h.picked && <span className="badge active" style={{ marginLeft: 6 }}><i></i>Picked</span>}</td>
        <td className="row-actions">{h.kind === 'optional' && !h.past && <Btn action="pick" cls={'button' + (h.picked ? '' : ' primary')} onClick={() => pick(h, !h.picked)}>{h.picked ? 'Remove' : 'Pick this'}</Btn>}{d.can_edit && <Btn action="edit-holiday" cls="text-button" onClick={() => edit(h)}>Edit</Btn>}</td></tr>)}</tbody>
    </table></div> : <Empty text="No holidays yet" sub={d?.can_edit ? 'Add your office holidays.' : 'HR adds the holiday list here.'} />}</section>
  </>;
}
