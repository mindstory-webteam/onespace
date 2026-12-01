// Overview dashboard (home() in app.js).
import { api } from '../lib/api.js';
import { initials, taskCode } from '../lib/format.js';
import { Btn, Empty, Header, Stat, useOS } from '../ui.jsx';
import { openCreateMenu, openDetails, openNew } from '../actions.jsx';
import { TaskRows } from './Common.jsx';

export async function runRetainers(os) {
  try { const r = await api('retainers/run', {}); await os.refresh(); os.toast(`${r.created} deliverables created.`); }
  catch (e) { os.toast(e.message, true); }
}

export function Home() {
  const os = useOS(), S = os.S, today = os.today();
  const all = os.records('task').filter(r => r.status !== 'archived'), month = today.slice(0, 7);
  const tasks = all.filter(r => (r.data.service_month || r.due_date?.slice(0, 7)) === month);
  const open = all.filter(r => !['approved', 'published'].includes(r.status));
  const overdue = open.filter(r => r.due_date && r.due_date < today);
  const reviews = S.records.filter(r => r.status === 'sent' || r.data.approval?.status === 'pending' || r.status === 'internal_approved' || (r.type === 'task' && ['internal_review', 'client_review'].includes(r.status)));
  const due = [...open].sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999')).slice(0, 7);
  const active = os.records('project').filter(r => r.status === 'active');
  const done = tasks.filter(r => r.status === 'published');
  const extras = tasks.filter(r => r.data.work_kind === 'additional_billable' && r.data.invoice_status === 'to_invoice');
  const hours = S.time.filter(t => t.work_date.startsWith(month)).reduce((n, t) => n + (+t.minutes), 0) / 60;
  const periods = new Date(month + '-15T12:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const retainers = active.filter(p => p.data.kind === 'retainer');
  const client = S.user.client;
  return <>
    <Header kicker={client ? 'YOUR CLIENT PORTAL' : periods.toUpperCase()} heading={client ? 'Welcome to your portal.' : 'Your agency, in focus.'} sub={client ? 'Review your agreement, follow delivery and approve work.' : 'The work to move forward. The decisions to make today.'}>
      {S.permissions.manage && <Btn action="create-menu" cls="button primary" onClick={() => openCreateMenu(os)}>+ Create new</Btn>}
    </Header>
    <div className="dashboard-banner">
      <div><span className="green-dot"></span><strong>{client ? 'A clear view of your work' : overdue.length ? overdue.length + ' deliverables need attention' : 'Ready for a productive day'}</strong><span>{client ? 'Only the sections shared with you appear here.' : os.records('client').filter(r => r.status === 'active').length + ' active clients · ' + active.length + ' engagements'}</span></div>
      {S.permissions.manage && <Btn action="new-client" cls="text-button" onClick={() => openNew(os, 'client')}>Add client</Btn>}
    </div>
    <div className="stats">
      <Stat label="Due or overdue" value={open.filter(r => r.due_date && r.due_date <= today).length} sub={overdue.length + ' overdue'} cls={overdue.length ? 'warning' : ''} />
      <Stat label="Awaiting approval" value={reviews.length} sub={os.records('agreement').filter(r => r.status === 'sent').length + ' agreements to decide'} />
      <Stat label="Published this period" value={done.length + ' / ' + tasks.length} sub={'Deliverables scheduled for ' + periods} />
      <Stat label={client ? 'Reports available' : 'Time this period'} value={client ? os.records('report').filter(r => r.status === 'published').length : hours.toFixed(1) + ' h'} sub={client ? 'Shared by your account manager' : 'Recorded team effort'} />
    </div>
    <div className="dashboard-grid">
      <section className="panel">
        <div className="panel-heading"><div><h2>Next in delivery</h2><p>Open work, ordered by due date.</p></div>{os.allowed.includes('work') && <a href="#work" className="text-link">All delivery ↗</a>}</div>
        {due.length ? <div className="table-wrap"><table><thead><tr><th>Task / client</th><th>Stage</th>{!client && <th>Owner</th>}<th>Due</th><th></th></tr></thead><tbody><TaskRows tasks={due} /></tbody></table></div>
          : <Empty text="No open deliverables" sub={client ? 'Shared work will appear here.' : 'Add a client, agree the scope, then plan delivery.'}>{S.permissions.manage && <Btn action="new-task" onClick={() => openNew(os, 'task')}>Plan a deliverable</Btn>}</Empty>}
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>Decisions waiting</h2><p>Agreements and creative approvals.</p></div><span className="count-circle">{reviews.length}</span></div>
        {reviews.length ? reviews.slice(0, 5).map(r => (
          <button className="review-item" data-open={r.id} key={r.id} onClick={() => openDetails(os, r)}>
            <span className="review-icon">↗</span>
            <span><small>{os.clientName(r.client_id)}</small><strong>{r.title}</strong><em>{r.status === 'sent' ? 'Agreement acceptance' : r.status === 'client_review' ? 'Client approval' : r.status === 'internal_approved' ? 'Ready to share / activate' : 'Internal approval'}</em></span>
            <b>→</b>
          </button>
        )) : <Empty text="Nothing waiting" sub="Items needing a decision appear here." />}
      </section>
    </div>
    <div className="dashboard-grid">
      <section className="panel">
        <div className="panel-heading"><div><h2>Monthly commitments</h2><p>Planned scope versus published delivery · {periods}</p></div>{S.permissions.manage && <Btn action="run-retainers" onClick={() => runRetainers(os)}>Generate due work</Btn>}</div>
        {retainers.length ? <div className="commitment-list">{retainers.map(p => {
          const planned = (p.data.monthly_deliverables || []).reduce((n, i) => n + i.quantity, 0);
          const published = tasks.filter(t => t.project_id === p.id && (t.data.work_kind || 'committed') === 'committed' && t.status === 'published').length;
          return (
            <button className="commitment" data-open={p.id} key={p.id} onClick={() => openDetails(os, p)}>
              <span className="client-monogram">{initials(os.clientName(p.client_id))}</span>
              <span><strong>{os.clientName(p.client_id)}</strong><small>{p.title}</small></span>
              <span className="commitment-progress"><b>{planned ? published + ' / ' + planned : 'Set scope'}</b><span className="progress"><i style={{ width: (planned ? Math.min(100, published / planned * 100) : 0) + '%' }}></i></span></span>
            </button>
          );
        })}</div> : <Empty text="Commitments start with scope" sub="Add monthly quantities to an agreement or retainer." />}
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>{client ? 'Your next step' : 'Additional work'}</h2><p>{client ? 'Start with shared agreements.' : 'Work outside the agreed plan · this period'}</p></div></div>
        {client
          ? <div className="form-content"><p>Review your agreement before delivery begins. You can accept the current version or send feedback to your account manager.</p>{os.allowed.includes('agreements') && <a className="button" href="#agreements">View agreements ↗</a>}</div>
          : <>
            <div className="extra-summary">
              <div><span>Billable extras</span><strong>{tasks.filter(r => r.data.work_kind === 'additional_billable').length}</strong></div>
              <div><span>Complimentary</span><strong>{tasks.filter(r => r.data.work_kind === 'complimentary').length}</strong></div>
              {(S.permissions.manage || S.permissions.finance) && <><a className="text-link" href="#billing">Monthly client-wise billing ↗</a><div className="invoice-total"><span>Waiting to invoice · {extras.length} tasks</span><strong>{os.money(extras.reduce((n, t) => n + (t.data.amount_minor || 0), 0))}</strong></div></>}
            </div>
            <div className="simple-list">{extras.slice(0, 3).map(t => <div key={t.id}><button className="text-button" data-open={t.id} onClick={() => openDetails(os, t)}>{taskCode(t)} · {t.title}</button></div>)}</div>
          </>}
      </section>
    </div>
  </>;
}
