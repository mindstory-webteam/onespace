// Record detail dialog (details() in app.js).
import { api } from '../lib/api.js';
import { taskCode, title, values } from '../lib/format.js';
import { Area, Badge, Btn, Form, FormError, Input, Select, Stat, useOS } from '../ui.jsx';
import { openDetails, openEdit, openWorkflow } from '../actions.jsx';
import { ProjectTable } from '../pages/Clients.jsx';
import { DeliveryDetail, ReportEvidence } from '../delivery/Detail.jsx';

export function ScopeSummary({ lines = [] }) {
  return <>{(lines || []).map((i, n) => <div className="scope-summary" key={i.id || n}><strong>{i.quantity} × {i.title}</strong><p className="prose">{i.components || ''}</p></div>)}</>;
}

export function ReportContent({ r }) {
  const os = useOS();
  const d = r.data, s = d.snapshot, p = s?.performance || {};
  return (
    <div className="report-document">
      <p className="eyebrow">{os.S.settings.agency} / {os.clientName(r.client_id)}</p>
      <h2>{r.title}</h2>
      <p>{os.date(d.period_start)} — {os.date(d.period_end)}</p>
      {s ? <>
        <div className="stats three">
          <Stat label="Delivered" value={`${s.delivered} / ${s.planned}`} sub="Published / planned deliverables" />
          <Stat label="Recorded spend" value={os.money(p.spend_minor)} sub="Included campaign periods" />
          <Stat label="Leads" value={p.leads || 0} sub="Recorded campaign results" />
        </div>
        <div className="detail-grid">
          <div><small>Approved, awaiting publication</small><strong>{s.approved}</strong></div>
          <div><small>Recorded effort</small><strong>{(s.minutes / 60).toFixed(1)} hours</strong></div>
          <div><small>Conversions</small><strong>{p.conversions || 0}</strong></div>
          <div><small>Recorded revenue</small><strong>{os.money(p.revenue_minor)}</strong></div>
        </div>
      </> : <div className="info-note">Draft: preview current evidence before submitting. The snapshot freezes at submission for approval.</div>}
      <ReportEvidence s={s} />
      <h3>Results &amp; context</h3><p className="prose">{d.summary || 'No commentary added.'}</p>
      <h3>Next steps</h3><p className="prose">{d.next_steps || 'No next steps added.'}</p>
      {s && <p className="hint">{s.measurement_note} Snapshot: {s.generated_at}</p>}
    </div>
  );
}

export function WorkflowHistory({ r }) {
  const os = useOS();
  if (os.S.user.client) return null;
  const a = r.data.approval;
  if (!a) return ['agreement', 'project', 'task', 'report'].includes(r.type) ? <p className="hint">Internal approval has not been submitted for this version.</p> : null;
  return (
    <section className="approval-history">
      <h3>Approval route <Badge s={a.status} /></h3>
      <p className="hint">Submitted by {os.person(a.submitted_by)} · {a.submitted_at} · Route v{a.flow_version}</p>
      {a.steps.map((s, i) => (
        <div className="approval-step" key={i}>
          <span className="step-number">{i + 1}</span>
          <div><strong>{s.label}</strong><small>{s.name}{s.user_id === a.submitted_by ? ' · also the submitter' : ''}</small>{s.note && <p className="prose">{s.note}</p>}</div>
          <Badge s={s.decision} />
          {a.status === 'pending' && i === a.cursor && <small>Current step</small>}
        </div>
      ))}
      {a.note && <p>{a.note}</p>}
    </section>
  );
}

function canEdit(S, r) {
  return !S.user.client && (S.permissions.manage || (S.permissions.finance && ['agreement', 'report'].includes(r.type)) || (r.type === 'task' && r.assigned_to === S.user.id));
}

function WorkflowButtons({ r }) {
  const os = useOS(), S = os.S;
  if (S.user.client || !['agreement', 'project', 'task', 'report'].includes(r.type)) return null;
  const a = r.data.approval, allowed = canEdit(S, r), dl = r.data.delivery;
  const go = kind => openWorkflow(os, kind, r);
  const out = [];
  if (allowed && !(r.type === 'task' && dl && (!dl.released_at || dl.steps.some(s => s.kind === 'work' && s.status !== 'done') || dl.blocker)) && (!a || a.status !== 'pending') && (['draft', 'changes_requested'].includes(r.status) || (r.type === 'project' && r.status === 'paused') || (r.type === 'task' && ['in_progress', 'internal_review'].includes(r.status))) && !(r.type === 'agreement' && r.data.document_hash))
    out.push(<Btn key="submit" action="workflow-submit" cls="button primary" onClick={() => go('submit')}>Submit for approval</Btn>);
  if (a?.status === 'pending') {
    if (a.steps[a.cursor]?.user_id === S.user.id) out.push(
      <Btn key="approve" action="workflow-approve" cls="button primary" onClick={() => go('approve')}>Approve step</Btn>,
      <Btn key="changes" action="workflow-changes" onClick={() => go('changes')}>Request changes</Btn>);
    if (S.permissions.manage || a.submitted_by === S.user.id) out.push(<Btn key="withdraw" action="workflow-withdraw" cls="text-button" onClick={() => go('withdraw')}>Withdraw</Btn>);
  }
  if (allowed && r.status === 'internal_approved') {
    const kind = ({ project: 'activate', report: 'publish' })[r.type] || 'share';
    out.push(<Btn key="share" action={'workflow-' + kind} cls="button primary" onClick={() => go(kind)}>{({ agreement: 'Share in client portal', project: 'Activate engagement', task: 'Share for client review', report: 'Publish report' })[r.type]}</Btn>,
      <Btn key="reopen" action="workflow-reopen" cls="text-button" onClick={() => go('reopen')}>Reopen for changes</Btn>);
  }
  return <>{out}</>;
}

function DecisionForm({ r }) {
  const os = useOS();
  return (
    <Form id="decision-form" data-id={r.id} data-version={r.version} className="approval-form" onSubmit={async form => {
      await api(`records/${r.id}/decision`, { ...values(form), version: r.version });
      os.closeDialog(); await os.refresh(); os.toast('Saved successfully.');
    }}>
      <h3>Your decision</h3>
      <Input label="Your full name" name="name" value={os.S.user.name} required />
      <Area label="Feedback (required for changes)" name="feedback" />
      <Select label="Decision" name="decision" options={[['approve', r.type === 'agreement' ? 'Accept agreement' : 'Approve work'], ['changes', 'Request changes']]} />
      <label className="check-label"><input type="checkbox" required /> I have reviewed this version and confirm my decision.</label>
      <FormError />
      <button className="button primary">Submit decision</button>
    </Form>
  );
}

export function Details({ id, fallback }) {
  const os = useOS(), S = os.S;
  const r = os.record(id) || fallback;
  const d = r.data;
  const open = rec => openDetails(os, rec);
  let body = null;
  if (r.type === 'client') body = <>
    <div className="detail-grid"><div><small>Contact</small><strong>{d.contact || '—'}</strong></div><div><small>Email</small><strong>{d.email || '—'}</strong></div></div>
    <h3>Projects &amp; retainers</h3><ProjectTable ps={os.records('project').filter(p => p.client_id === r.id)} />
    <h3>Open deliverables</h3>
    <div className="simple-list">{(() => {
      const open_ = os.records('task').filter(t => t.client_id === r.id && !['published', 'archived'].includes(t.status));
      return open_.length ? open_.map(t => <div key={t.id}><button className="text-button" data-open={t.id} onClick={() => open(t)}>{t.title}</button><Badge s={t.status} /></div>) : <p>No open deliverables.</p>;
    })()}</div>
  </>;
  if (r.type === 'project') body = <>
    <div className="detail-grid"><div><small>Type</small><strong>{title(d.kind)}</strong></div><div><small>Agency fee</small><strong>{os.money(d.fee_minor)}</strong></div><div><small>Start</small><strong>{os.date(d.start_date)}</strong></div><div><small>End</small><strong>{os.date(d.end_date)}</strong></div></div>
    <h3>Scope</h3><p className="prose">{d.scope || 'No scope added.'}</p>
    {d.kind === 'retainer' && <><h3>WPD · monthly commitments</h3><ScopeSummary lines={d.monthly_deliverables} /></>}
  </>;
  if (r.type === 'task') body = <>
    <p className="task-code">{taskCode(r)}</p>
    <div className="billing-strip"><Badge s={d.work_kind || 'committed'} />{!S.user.client && (S.permissions.manage || S.permissions.finance) && <><strong>{os.money(d.amount_minor)}</strong><Badge s={d.invoice_status || 'not_required'} /><span>{d.invoice_reference || ''}</span></>}</div>
    <div className="detail-grid"><div><small>Work stream</small><strong>{d.channel || 'Organic'}</strong></div><div><small>Due</small><strong>{os.date(r.due_date)}</strong></div>{!S.user.client && <><div><small>Owner</small><strong>{os.person(r.assigned_to)}</strong></div><div><small>Estimate</small><strong>{d.estimate_minutes || 0} minutes</strong></div></>}</div>
    <h3>Brief</h3><p className="prose">{d.description || 'No brief added.'}</p>
    {d.asset_url ? <a href={d.asset_url} target="_blank" rel="noopener noreferrer" className="button">Open work for review ↗</a> : <p className="hint">No review asset linked yet.</p>}
    {d.feedback && <><h3>Client feedback</h3><p className="prose">{d.feedback}</p></>}
    {d.decision_name && <p className="hint">Decision by {d.decision_name} · {d.decided_at}</p>}
  </>;
  if (r.type === 'campaign') body = (
    <div className="detail-grid">{['platform', 'objective', 'period_start', 'period_end', 'leads', 'conversions', 'impressions', 'clicks'].map(k => <div key={k}><small>{title(k)}</small><strong>{d[k] ?? '—'}</strong></div>)}
      <div><small>Spend</small><strong>{os.money(d.spend_minor)}</strong></div><div><small>Revenue</small><strong>{os.money(d.revenue_minor)}</strong></div></div>
  );
  if (r.type === 'agreement') body = <>
    <div className="detail-grid"><div><small>Agreement revision</small><strong>{d.revision || 1}</strong>{d.previous_revision_id && <small>Previous version: #{d.previous_revision_id}</small>}</div><div><small>Fee</small><strong>{os.money(d.fee_minor)}</strong></div></div>
    <h3>Scope</h3><p className="prose">{d.scope}</p><ScopeSummary lines={d.monthly_deliverables} />
    <h3>Terms</h3><p className="prose">{d.body}</p>
    {d.decision_name && <div className="info-note">{title(r.status)} by {d.decision_name} · {d.decided_at}<p>{d.feedback || ''}</p></div>}
    {d.document_hash && <p className="hash">Document SHA-256: {d.document_hash}</p>}
  </>;
  if (r.type === 'report') body = <ReportContent r={r} />;
  if (r.type === 'automation') body = <>
    <p>When <strong>{d.trigger}</strong> for {d.filter_type}{d.filter_status ? ' in ' + d.filter_status : ''}:</p>
    <ol>{(d.actions || []).map((a, i) => <li key={i}>{title(a.type)} {a.to || a.title || a.status || ''}</li>)}</ol>
  </>;
  const editable = !S.user.client && (S.permissions.manage || S.permissions.finance || S.permissions.settings || (r.type === 'task' && r.assigned_to === S.user.id));
  const locked = (['agreement', 'report'].includes(r.type) && !['draft', 'changes_requested'].includes(r.status)) || (r.type === 'agreement' && !!d.document_hash) || d.approval?.status === 'pending' || r.status === 'internal_approved';
  async function timer(action) {
    try { await api('timer', action === 'start' ? { action, task_id: r.id } : { action }); await os.refresh(); os.toast(action === 'start' ? 'Timer started.' : 'Time saved.'); }
    catch (e) { os.toast(e.message, true); }
  }
  return <>
    <div className="form-content printable">
      <div className="detail-top"><Badge s={r.status} /><span className="muted">{r.type !== 'client' ? os.clientName(r.client_id) : ''}</span><span className="muted">Record v{r.version}</span></div>
      {body}
      <DeliveryDetail r={r} />
      <WorkflowHistory r={r} />
      {S.user.client && ((r.type === 'task' && r.status === 'client_review') || (r.type === 'agreement' && r.status === 'sent')) && <DecisionForm r={r} />}
    </div>
    <div className="form-footer">
      <WorkflowButtons r={r} />
      {editable && !locked && <Btn action="edit-record" cls="button primary" data-id={r.id} onClick={() => openEdit(os, r.type, os.record(r.id) || r)}>Edit details</Btn>}
      {editable && locked && ['agreement', 'report'].includes(r.type) && r.status !== 'pending_approval' && <Btn action="workflow-revise" data-id={r.id} onClick={() => openWorkflow(os, 'revise', r)}>Create revision</Btn>}
      {r.type === 'task' && !S.user.client && (S.timer ? <Btn action="stop-timer" onClick={() => timer('stop')}>Stop timer</Btn> : <Btn action="start-timer" data-id={r.id} onClick={() => timer('start')}>Start timer</Btn>)}
      {['report', 'agreement'].includes(r.type) && <Btn action="print" onClick={() => window.print()}>Print / save PDF</Btn>}
      <Btn action="close" onClick={os.closeDialog}>Close</Btn>
    </div>
  </>;
}
