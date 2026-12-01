// Clients page and the engagements table (clients(), projectTable() in app.js).
import { initials } from '../lib/format.js';
import { Badge, Btn, Empty, Header, useOS } from '../ui.jsx';
import { openDetails, openNew } from '../actions.jsx';
import { OpenRow } from './Common.jsx';

export function ProjectTable({ ps }) {
  const os = useOS();
  if (!ps.length) return <Empty text="No engagements yet" sub="Add a project or retainer for a client." />;
  return (
    <div className="table-wrap"><table>
      <thead><tr><th>Engagement</th><th>Client</th><th>Type</th><th>Status</th><th>Fee</th></tr></thead>
      <tbody>{ps.map(p => (
        <OpenRow r={p} key={p.id}><td><strong>{p.title}</strong></td><td>{os.clientName(p.client_id)}</td><td><Badge s={p.data.kind || 'project'} /></td><td><Badge s={p.status} /></td><td>{os.money(p.data.fee_minor)}</td></OpenRow>
      ))}</tbody>
    </table></div>
  );
}

export function Clients() {
  const os = useOS(), S = os.S, query = os.ui.query;
  const list = os.records('client').filter(r => !query || r.title.toLowerCase().includes(query.toLowerCase()));
  return <>
    <Header kicker="RELATIONSHIPS" heading="Clients" sub="Every relationship, with the whole picture.">
      {(S.permissions.manage || S.permissions.finance) && <Btn action="new-client" cls="button primary" onClick={() => openNew(os, 'client')}>+ Add client</Btn>}
    </Header>
    <div className="filters">
      <div className="search-box"><span>⌕</span><input id="search" placeholder="Find a client…" value={query} aria-label="Search clients" onChange={e => os.setUi({ query: e.target.value })} /></div>
      <span className="muted">{list.length} clients</span>
    </div>
    <div className="client-grid">{list.length ? list.map(r => {
      const ps = os.records('project').filter(p => p.client_id === r.id && p.status === 'active');
      const ts = os.records('task').filter(t => t.client_id === r.id && !['published', 'archived'].includes(t.status));
      return (
        <button className="client-card" data-open={r.id} key={r.id} onClick={() => openDetails(os, r)}>
          <div className="card-top"><span className="client-monogram large">{initials(r.title)}</span><Badge s={r.status} /></div>
          <h2>{r.title}</h2>
          <p>{r.data.company || r.data.contact || 'Client profile'}</p>
          <div className="client-card-bottom"><span><b>{ps.length}</b> active engagements</span><span><b>{ts.length}</b> open deliverables</span><span>↗</span></div>
        </button>
      );
    }) : <Empty text="Your clients belong here" sub="Add your first client to get started." />}</div>
    <section className="panel mt">
      <div className="panel-heading"><div><h2>Work plans · projects &amp; retainers</h2><p>WPD: approved scope, fees and monthly commitments.</p></div>{S.permissions.manage && <Btn action="new-project" onClick={() => openNew(os, 'project')}>+ Add engagement</Btn>}</div>
      <ProjectTable ps={os.records('project')} />
    </section>
  </>;
}
