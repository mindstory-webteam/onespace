// Delivery pages: My work, Monthly delivery, Needs attention, and the Settings section.
import { Badge, Btn, Empty, Header, Stat, useOS } from '../ui.jsx';
import { openDetails } from '../actions.jsx';
import { canPlan, cfgOf, completed, ready, risk } from './Detail.jsx';
import { openCalendarEditor, openDeliveryTemplateEditor, openGenerate, openPlanEditor, openStepForm } from './Dialogs.jsx';

export function DeliveryTable({ rows }) {
  const os = useOS(), S = os.S;
  if (!rows.length) return <Empty text="Nothing here" sub="Your work appears here when it is ready." />;
  return (
    <div className="table-wrap"><table>
      <thead><tr><th>Deliverable</th><th>Client</th><th>Progress</th><th>Target</th><th></th></tr></thead>
      <tbody>{rows.map(r => {
        const p = r.data.delivery, ss = p?.steps?.filter(s => s.kind === 'work') || [];
        return (
          <tr key={r.id} data-open={r.id} tabIndex={0} onClick={() => openDetails(os, r)} onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) openDetails(os, r); }}>
            <td><strong>{r.title}</strong><small>{r.task_code || 'OS-' + String(r.id).padStart(5, '0')} · {r.data.service_month || 'No service month'}</small></td>
            <td>{os.clientName(r.client_id)}</td>
            <td><Badge s={p?.state || r.status} /><small>{ss.length ? ss.filter(s => s.status === 'done').length + ' / ' + ss.length + ' production steps' : 'No step plan yet'}</small></td>
            <td>{os.date(r.due_date)}</td>
            <td>{S.permissions.manage && canPlan(r) ? <Btn action="delivery-plan" data-id={r.id} onClick={e => { e.stopPropagation(); openPlanEditor(os, r); }}>Plan</Btn> : '↗'}</td>
          </tr>
        );
      })}</tbody>
    </table></div>
  );
}

export function MyWork() {
  const os = useOS(), S = os.S, mine = [];
  for (const r of os.records('task').filter(r => !completed(r))) {
    const p = r.data.delivery;
    for (const s of p?.steps || []) if (+s.user_id === S.user.id && ready(s, p)) mine.push({ r, s });
  }
  const owned = os.records('task').filter(r => r.assigned_to === S.user.id && !completed(r));
  return <>
    <Header kicker="YOUR NEXT ACTION" heading="My work" sub="A clear brief, your part, and the next handover." />
    <div className="stats three">
      <Stat label="Ready for me" value={mine.length} sub="Steps released to you" />
      <Stat label="I coordinate" value={owned.length} sub="Deliverables you own" />
      <Stat label="Needs attention" value={owned.filter(r => risk(os, r).length).length} sub="Dates, blockers or pending review" />
    </div>
    <div className="work-card-grid">{mine.length ? mine.map(({ r, s }) => (
      <section className="panel work-focus" key={r.id + ':' + s.id}>
        <p className="eyebrow">{os.clientName(r.client_id)} · {r.task_code}</p>
        <h2>{s.label}</h2>
        <button className="text-button" data-open={r.id} onClick={() => openDetails(os, r)}>{r.title} ↗</button>
        <p className="prose">{r.data.description || 'Open the task for its brief.'}</p>
        <p className="hint">Due {os.date(s.due_date)} · {s.estimate_minutes || 0} estimated minutes</p>
        <div className="heading-actions">
          {s.status !== 'in_progress' && <Btn action="delivery-start" data-id={r.id} data-step={s.id} onClick={() => openStepForm(os, r, 'start', s.id)}>Start</Btn>}
          <Btn action="delivery-finish_step" cls="button primary" data-id={r.id} data-step={s.id} onClick={() => openStepForm(os, r, 'finish_step', s.id)}>Complete my part</Btn>
        </div>
      </section>
    )) : <Empty text="Your queue is clear" sub="Released steps appear automatically when prerequisites are done." />}</div>
    <section className="panel mt"><div className="panel-heading"><h2>Deliverables I coordinate</h2></div><DeliveryTable rows={owned} /></section>
  </>;
}

export function Monthly() {
  const os = useOS();
  const month = os.persist.deliveryMonth || os.today().slice(0, 7), client = os.persist.deliveryClient;
  const all = os.records('task').filter(r => r.status !== 'archived' && (!client || r.client_id === +client));
  const rows = all.filter(r => (r.data.service_month || r.due_date?.slice(0, 7)) === month);
  const carry = all.filter(r => (r.data.service_month || '') < month && r.data.service_month && !completed(r));
  return <>
    <Header kicker="CLIENT BY CLIENT" heading="Monthly delivery" sub="Committed work, extra requests and carryovers. One deliverable counts once.">
      <Btn action="delivery-generate" cls="button primary" onClick={() => openGenerate(os)}>Prepare monthly slots</Btn>
    </Header>
    <div className="filters">
      <label>Service month<input id="delivery-month" type="month" value={month} onChange={e => os.setPersist({ deliveryMonth: e.target.value })} /></label>
      <label>Client<select id="delivery-client" value={client} onChange={e => os.setPersist({ deliveryClient: e.target.value })}>
        {[['', 'All clients'], ...os.records('client').map(r => [r.id, r.title])].map(([v, l]) => <option key={v} value={String(v)}>{l}</option>)}
      </select></label>
    </div>
    <div className="stats four">
      <Stat label="Committed" value={rows.filter(r => (r.data.work_kind || 'committed') === 'committed').length} sub="Original service month" />
      <Stat label="Completed" value={rows.filter(r => r.status === 'published').length} sub="Of this month’s slots, at any date" />
      <Stat label="Extra work" value={rows.filter(r => r.data.work_kind && r.data.work_kind !== 'committed').length} sub="Billable or complimentary" />
      <Stat label="Carryover pending" value={carry.length} sub="Earlier commitments still open" />
    </div>
    <section className="panel"><div className="panel-heading"><h2>{month} · Work plan</h2><p>Plan and release tasks individually.</p></div><DeliveryTable rows={rows} /></section>
    {carry.length > 0 && <section className="panel mt"><div className="panel-heading"><h2>Earlier work still pending</h2><p>Original service month stays unchanged.</p></div><DeliveryTable rows={carry} /></section>}
  </>;
}

export function Attention() {
  const os = useOS();
  const rows = os.records('task').filter(r => risk(os, r).length);
  return <>
    <Header kicker="ONLY WHAT NEEDS ACTION" heading="Needs attention" sub="Resolve blockers, review leave conflicts and protect delivery dates." />
    <section className="panel"><div className="simple-list">{rows.length ? rows.map(r => (
      <div key={r.id}>
        <span><button className="text-button" data-open={r.id} onClick={() => openDetails(os, r)}><strong>{r.title}</strong></button><small>{os.clientName(r.client_id)} · {risk(os, r).join(' · ')}</small></span>
        {os.S.permissions.manage && <Btn action="delivery-plan" data-id={r.id} onClick={() => openPlanEditor(os, r)}>Review plan</Btn>}
      </div>
    )) : <Empty text="Nothing needs attention" sub="Dates and blockers will appear here when action is needed." />}</div></section>
  </>;
}

export function DeliverySettings() {
  const os = useOS();
  return (
    <section className="panel settings-intro">
      <div className="panel-heading">
        <div><h2>Delivery workflows &amp; calendar</h2><p>Set defaults once. Account managers adjust dates and people per task.</p></div>
        <Btn action="delivery-calendar" onClick={() => openCalendarEditor(os)}>Working days &amp; leave</Btn>
        <Btn action="delivery-template-new" onClick={() => openDeliveryTemplateEditor(os)}>+ Add workflow</Btn>
      </div>
      <div className="simple-list">{cfgOf(os.S).templates.map(t => (
        <div key={t.id}><span><strong>{t.title}</strong><small>{t.steps.length} steps · {t.client_approval ? 'Client signoff required' : 'Internal approval'} · {t.types.join(', ')}</small></span>
          <Btn action="delivery-template-edit" data-template={t.id} onClick={() => openDeliveryTemplateEditor(os, t)}>Edit</Btn></div>
      ))}</div>
    </section>
  );
}
