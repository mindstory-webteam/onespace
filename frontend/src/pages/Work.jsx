// Delivery page with list and board views (work() in app.js).
import { statusMap, title } from '../lib/format.js';
import { Btn, Empty, Header, useOS } from '../ui.jsx';
import { openDetails, openNew } from '../actions.jsx';
import { Filters, TaskRows, useFiltered } from './Common.jsx';

const CHANNELS = ['Organic', 'Performance', 'Website', 'Video', 'Design', 'Operations'];

export function Work() {
  const os = useOS(), S = os.S, ui = os.ui, filtered = useFiltered();
  const ts = filtered(os.records('task'));
  return <>
    <Header kicker="PLAN. CREATE. REVIEW." heading="Delivery" sub={S.user.client ? 'See what is in progress and approve work ready for you.' : 'Organic deliverables, creative work and project tasks.'}>
      {S.permissions.manage && <Btn action="new-task" cls="button primary" onClick={() => openNew(os, 'task')}>+ Add deliverable</Btn>}
    </Header>
    <Filters>
      <select id="status-filter" aria-label="Filter stage" value={ui.statusFilter} onChange={e => os.setUi({ statusFilter: e.target.value })}>
        <option value="">Every stage</option>{statusMap.task.map(s => <option key={s} value={s}>{title(s)}</option>)}
      </select>
      <select id="channel-filter" aria-label="Filter channel" value={ui.channelFilter} onChange={e => os.setUi({ channelFilter: e.target.value })}>
        <option value="">Every channel</option>{CHANNELS.map(s => <option key={s} value={s}>{s}</option>)}
      </select>
      <select id="work-kind-filter" aria-label="Filter work category" value={ui.workKindFilter} onChange={e => os.setUi({ workKindFilter: e.target.value })}>
        <option value="">All work categories</option>{[['committed', 'Committed scope'], ['additional_billable', 'Additional billable'], ['complimentary', 'Complimentary']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {!S.user.client && (S.permissions.manage || S.permissions.finance) && <select id="invoice-filter" aria-label="Filter invoicing" value={ui.invoiceFilter} onChange={e => os.setUi({ invoiceFilter: e.target.value })}>
        <option value="">All invoice statuses</option>{['to_invoice', 'invoiced', 'not_required'].map(v => <option key={v} value={v}>{title(v)}</option>)}
      </select>}
      <div className="segmented">
        <Btn action="list" cls={os.view === 'list' ? 'selected' : ''} onClick={() => os.setView('list')}>List</Btn>
        <Btn action="board" cls={os.view === 'board' ? 'selected' : ''} onClick={() => os.setView('board')}>Board</Btn>
      </div>
    </Filters>
    {os.view === 'board'
      ? <div className="board">{statusMap.task.filter(x => x !== 'archived').map(s => (
        <section className="board-column" key={s}>
          <h3>{title(s)} <span>{ts.filter(r => r.status === s).length}</span></h3>
          {ts.filter(r => r.status === s).map(r => (
            <button className="board-card" data-open={r.id} key={r.id} onClick={() => openDetails(os, r)}><small>{os.clientName(r.client_id)}</small><strong>{r.title}</strong><span>{r.data.channel || 'Organic'} <em>{os.date(r.due_date)}</em></span></button>
          ))}
        </section>
      ))}</div>
      : <section className="panel">{ts.length
        ? <div className="table-wrap"><table><thead><tr><th>Deliverable</th><th>Stage</th>{!S.user.client && <th>Owner</th>}<th>Due</th><th></th></tr></thead><tbody><TaskRows tasks={ts} /></tbody></table></div>
        : <Empty text="No deliverables in this view" sub="Add work or adjust your filters." />}</section>}
  </>;
}
