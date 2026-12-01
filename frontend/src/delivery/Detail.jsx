// Delivery helpers, the "Team delivery plan" section of task details, and report evidence.
import { Badge, Btn, useOS } from '../ui.jsx';
import { openEvidenceEditor, openPlanEditor, openStepForm } from './Dialogs.jsx';

export const defaultCfg = { version: 1, templates: [], working_days: [1, 2, 3, 4, 5], saturdays_off: [], holidays: [], leave: [] };
export const cfgOf = S => S.delivery_config || defaultCfg;
export const staffOf = S => [[0, 'Choose person'], ...S.team.filter(u => !u.roles.includes('onespace_client')).map(u => [u.id, u.name])];
export const canPlan = r => !['published', 'archived', 'client_review', 'approved', 'internal_approved'].includes(r.status) && r.data.approval?.status !== 'pending';
export const completed = r => ['published', 'archived'].includes(r.status);
export const ready = (s, p) => s.kind === 'work' && s.status !== 'done' && (s.depends || []).every(id => p.steps.find(t => t.id === id)?.status === 'done') && !p.blocker && !!p.released_at;

export function risk(os, r) {
  if (completed(r)) return [];
  const p = r.data.delivery, notes = [], cfg = cfgOf(os.S), today = os.today();
  if (!p || p.state === 'unplanned') notes.push('Needs a monthly plan');
  if (p?.calendar_version && p.calendar_version !== cfg.version) notes.push('Calendar / workflow defaults changed; review this plan');
  if (p?.state === 'planned') notes.push('Plan is waiting for release');
  if (p?.blocker) notes.push(`Waiting on ${p.blocker.waiting_on} · follow up ${os.date(p.blocker.follow_up)}`);
  if (r.due_date && r.due_date < today) notes.push('Delivery target overdue');
  for (const s of p?.steps || []) {
    if (s.status === 'done') continue;
    if (s.due_date < today) notes.push(s.label + ' is overdue');
    if (cfg.leave.some(l => +l.user_id === +s.user_id && l.from <= s.due_date && l.to >= s.start_date)) notes.push(s.label + ' overlaps team leave');
  }
  if (r.status === 'client_review') notes.push('Waiting for explicit client approval');
  return [...new Set(notes)];
}

export function DeliveryDetail({ r }) {
  const os = useOS(), S = os.S;
  if (r.type !== 'task' || S.user.client) return null;
  const p = r.data.delivery;
  const plan = <Btn action="delivery-plan" data-id={r.id} onClick={() => openPlanEditor(os, r)}>Plan dates &amp; people</Btn>;
  if (!p) return <section className="delivery-detail"><h3>Team delivery plan</h3><p className="hint">This task uses the earlier workflow. Plan dates and people to enable step handovers and completion evidence.</p>{S.permissions.manage && plan}</section>;
  const step = (a, s) => openStepForm(os, r, a, s?.id);
  return (
    <section className="delivery-detail">
      <div className="panel-heading"><div><h3>Team delivery plan</h3><p>{p.state} · Target {os.date(p.target_date)} · Service month {r.data.service_month || '—'}</p></div>{S.permissions.manage && canPlan(r) && plan}</div>
      {p.blocker && <div className="info-note"><strong>Waiting on {p.blocker.waiting_on}</strong><p>{p.blocker.note} · Follow up {os.date(p.blocker.follow_up)}</p><Btn action="delivery-unblock" data-id={r.id} onClick={() => step('unblock')}>Resolve blocker</Btn></div>}
      <div className="delivery-steps">{(p.steps || []).map(s => (
        <div className="delivery-step" key={s.id}>
          <span className="step-number">{s.status === 'done' ? '✓' : '○'}</span>
          <div>
            <strong>{s.label}</strong>
            <small>{os.person(s.user_id)} · {os.date(s.start_date)} – {os.date(s.due_date)} · {s.days} working day{s.days > 1 ? 's' : ''}</small>
            {s.output && <p className="prose">{s.output}</p>}
            {s.history?.length > 0 && <details><summary>Handover history ({s.history.length})</summary>{s.history.map((h, i) => <p className="hint" key={i}>{os.person(h.user_id)} · {h.at} · {h.output || h.note || ''}</p>)}</details>}
          </div>
          <div className="step-actions">
            <Badge s={s.status} />
            {ready(s, p) && +s.user_id === S.user.id && !completed(r) && (s.status === 'in_progress'
              ? <Btn action="delivery-finish_step" data-id={r.id} data-step={s.id} onClick={() => step('finish_step', s)}>Complete my part</Btn>
              : <Btn action="delivery-start" data-id={r.id} data-step={s.id} onClick={() => step('start', s)}>Start</Btn>)}
            {s.kind === 'work' && +s.user_id === S.user.id && <Btn action="delivery-time" cls="text-button" data-id={r.id} data-step={s.id} onClick={() => step('time', s)}>Log time</Btn>}
            {s.kind === 'work' && s.status === 'done' && S.permissions.manage && !completed(r) && <Btn action="delivery-return_step" cls="text-button" data-id={r.id} data-step={s.id} onClick={() => step('return_step', s)}>Return for correction</Btn>}
          </div>
        </div>
      ))}</div>
      <div className="heading-actions mt">
        {S.permissions.manage && p.state === 'planned' && <Btn action="delivery-release" cls="button primary" data-id={r.id} onClick={() => step('release')}>Release to team</Btn>}
        {!completed(r) && <><Btn action="delivery-evidence" data-id={r.id} onClick={() => openEvidenceEditor(os, r)}>Completion &amp; evidence</Btn>{!p.blocker && <Btn action="delivery-block" data-id={r.id} onClick={() => step('block')}>Mark waiting</Btn>}</>}
      </div>
      {p.completed_at && <p className="hint">Completed {p.completed_at} · Evidence frozen with this task.</p>}
    </section>
  );
}

export const screenshotURL = id => '/api/delivery/files/' + encodeURIComponent(id);

export function ReportEvidence({ s }) {
  const os = useOS();
  if (!s?.deliverables) return null;
  return <>
    <h3>Delivery register</h3>
    <p className="hint">{s.committed || 0} committed · {s.additional || 0} additional · {s.carryover_pending || 0} earlier tasks pending. Completion and invoicing are separate.</p>
    <div className="report-evidence">{s.deliverables.map(r => (
      <section className="evidence-item" key={r.id}>
        <h4>{r.code} · {r.title}</h4>
        <p>{r.work_kind.replaceAll('_', ' ')} · Service {r.service_month} · {r.status}{r.carryover ? ' · Carryover' : ''}</p>
        <p className="hint">Target {os.date(r.target_date)} · Actual {os.date(r.actual_date)}</p>
        {Object.entries(r.evidence || {}).map(([k, v]) => k === 'screenshot'
          ? <a key={k} href={screenshotURL(v)} target="_blank" rel="noopener"><img className="evidence-screenshot" src={screenshotURL(v)} alt={'Posting evidence for ' + r.title} loading="lazy" /></a>
          : k.endsWith('_url') ? <p key={k}><a href={v} target="_blank" rel="noopener noreferrer">{k.replaceAll('_', ' ')} ↗</a></p>
            : <p className="prose" key={k}><strong>{k.replaceAll('_', ' ')}</strong><br />{v}</p>)}
      </section>
    ))}</div>
  </>;
}
