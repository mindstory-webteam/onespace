// Audit trail with person and date filters (auditPage() in app.js).
import { useEffect } from 'react';
import { api } from '../lib/api.js';
import { Btn, Header, useOS } from '../ui.jsx';

export function AuditPage() {
  const os = useOS(), data = os.ui.auditData;
  const { auditNumber, auditActor, auditFrom, auditTo } = os.persist;
  useEffect(() => {
    if (data) return;
    let live = true;
    api(`audit?page=${auditNumber}&actor=${encodeURIComponent(auditActor)}&from=${encodeURIComponent(auditFrom)}&to=${encodeURIComponent(auditTo)}`)
      .then(d => { if (live) os.setUi({ auditData: d }); })
      .catch(e => os.toast(e.message, true));
    return () => { live = false; };
  }, [data, auditNumber, auditActor, auditFrom, auditTo]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <Header kicker="ACCOUNTABILITY" heading="Audit trail" sub="Loading recorded activity…" />;
  const set = patch => { os.setPersist({ auditNumber: 1, ...patch }); os.setUi({ auditData: null }); };
  return <>
    <Header kicker="WHO DID WHAT" heading="Audit trail" sub="Login, logout, changes and decisions. Date filters and timestamps use UTC." />
    <div className="filters">
      <label>Person<select id="audit-actor" value={auditActor} onChange={e => set({ auditActor: e.target.value })}>
        {[['', 'Everyone'], ...os.teamOptions().slice(1)].map(([v, l]) => <option key={v} value={String(v)}>{l}</option>)}
      </select></label>
      <label>From<input id="audit-from" type="date" value={auditFrom} onChange={e => set({ auditFrom: e.target.value })} /></label>
      <label>To<input id="audit-to" type="date" value={auditTo} onChange={e => set({ auditTo: e.target.value })} /></label>
    </div>
    <section className="panel">
      <div className="table-wrap"><table>
        <thead><tr><th>When (UTC)</th><th>Person</th><th>Action</th><th>Record / changes</th></tr></thead>
        <tbody>{data.rows.length ? data.rows.map(r => (
          <tr key={r.id}><td>{r.created_at}</td><td>{r.actor_name}</td><td>{r.action}</td>
            <td>{r.record_id ? '#' + r.record_id : ''}<details><summary>View details</summary><pre className="audit-json">{JSON.stringify(r.detail, null, 2)}</pre></details></td></tr>
        )) : <tr><td colSpan={4}>No activity matches these filters.</td></tr>}</tbody>
      </table></div>
      <div className="panel-heading"><span>Page {data.page} · {data.total} events</span>
        <div>
          {auditNumber > 1 && <Btn action="audit-prev" onClick={() => { os.setPersist({ auditNumber: auditNumber - 1 }); os.setUi({ auditData: null }); }}>Previous</Btn>}
          {auditNumber * 50 < data.total && <Btn action="audit-next" onClick={() => { os.setPersist({ auditNumber: auditNumber + 1 }); os.setUi({ auditData: null }); }}>Next</Btn>}
        </div>
      </div>
    </section>
  </>;
}
