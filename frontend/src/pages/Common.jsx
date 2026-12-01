// Shared page pieces: search/client filters and the deliverable table rows.
import { initials, labels, taskCode, title } from '../lib/format.js';
import { Badge, useOS } from '../ui.jsx';
import { openDetails } from '../actions.jsx';

export function useFiltered() {
  const os = useOS(), { query, clientFilter, statusFilter, channelFilter, workKindFilter, invoiceFilter } = os.ui;
  return rows => rows.filter(r => (!query || JSON.stringify([r.title, taskCode(r), os.clientName(r.client_id), r.data.channel]).toLowerCase().includes(query.toLowerCase()))
    && (!clientFilter || r.client_id === +clientFilter) && (!statusFilter || r.status === statusFilter) && (!channelFilter || r.data.channel === channelFilter)
    && (!workKindFilter || (r.data.work_kind || 'committed') === workKindFilter) && (!invoiceFilter || r.data.invoice_status === invoiceFilter));
}

export function Filters({ children }) {
  const os = useOS();
  return (
    <div className="filters">
      <div className="search-box"><span>⌕</span><input id="search" placeholder={`Search ${labels[os.page].toLowerCase()}…`} value={os.ui.query} aria-label="Search" onChange={e => os.setUi({ query: e.target.value })} /></div>
      <select id="client-filter" aria-label="Filter client" value={os.ui.clientFilter} onChange={e => os.setUi({ clientFilter: e.target.value })}>
        <option value="">All clients</option>
        {os.records('client').map(r => <option key={r.id} value={String(r.id)}>{r.title}</option>)}
      </select>
      {children}
    </div>
  );
}

// Clickable table row with keyboard support (tr[data-open] in the original).
export function OpenRow({ r, children }) {
  const os = useOS();
  return <tr data-open={r.id} tabIndex={0} onClick={() => openDetails(os, r)} onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) openDetails(os, r); }}>{children}</tr>;
}

export function TaskRows({ tasks }) {
  const os = useOS(), S = os.S, today = os.today();
  return <>{tasks.map(r => {
    const done = ['approved', 'published'].includes(r.status);
    return (
      <OpenRow r={r} key={r.id}>
        <td><div className="task-title"><span className={'task-check ' + (done ? 'done' : '')}>{done ? '✓' : ''}</span><div><strong>{r.title}</strong><small>{taskCode(r)} · {os.clientName(r.client_id)} · {title(r.data.work_kind || 'committed')}</small></div></div></td>
        <td><Badge s={r.status} /></td>
        {!S.user.client && <td><span className="person-chip"><span className="avatar small">{initials(os.person(r.assigned_to))}</span>{os.person(r.assigned_to).split(' ')[0]}</span></td>}
        <td className={r.due_date < today && !done ? 'late' : ''}>{os.date(r.due_date)}</td>
        <td className="arrow">↗</td>
      </OpenRow>
    );
  })}</>;
}
