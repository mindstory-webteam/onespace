// Monthly client-wise billing (billingPage() in app.js) with CSV export.
import { useEffect } from 'react';
import { api } from '../lib/api.js';
import { downloadCsv, title } from '../lib/format.js';
import { Badge, Btn, Empty, Header, Stat, useOS } from '../ui.jsx';
import { openBillingEditor } from '../actions.jsx';

export function BillingPage() {
  const os = useOS(), data = os.ui.billingData;
  const month = os.persist.billingMonth || os.today().slice(0, 7), client = os.persist.billingClient;
  useEffect(() => {
    if (data) return;
    let live = true;
    api('billing?month=' + encodeURIComponent(month) + '&client_id=' + encodeURIComponent(client))
      .then(d => { if (live) os.setUi({ billingData: d }); })
      .catch(e => os.toast(e.message, true));
    return () => { live = false; };
  }, [data, month, client]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <Header kicker="FINANCE" heading="Monthly billing" sub="Loading the selected month…" />;
  const rows = data.rows, extras = rows.filter(r => r.work_kind === 'additional_billable');
  const total = status => extras.filter(r => r.invoice_status === status).reduce((n, r) => n + r.amount_minor, 0);
  const groups = Array.from(new Set(rows.map(r => r.client_id))).map(id => { const rr = rows.filter(r => r.client_id === id); return { id, name: rr[0].client_name, rows: rr }; });
  const exportCsv = () => downloadCsv('onespace-billing-' + month + '.csv', [['Month', 'Client', 'Task ID', 'Work', 'Category', 'Amount minor', 'Invoice status', 'Invoice reference'], ...rows.map(r => [r.service_month, r.client_name, r.task_code, r.title, r.work_kind, r.amount_minor, r.invoice_status, r.invoice_reference])]);
  return <>
    <Header kicker="CLIENT BY CLIENT" heading="Monthly billing" sub="Track additional work and invoice references. Tax invoices are issued in your accounting system.">
      <Btn action="billing-export" onClick={exportCsv}>Export CSV</Btn>
    </Header>
    <div className="filters">
      <label>Service month<input type="month" id="billing-month" value={month} onChange={e => { os.setPersist({ billingMonth: e.target.value }); os.setUi({ billingData: null }); }} /></label>
      <label>Client<select id="billing-client" value={client} onChange={e => { os.setPersist({ billingClient: e.target.value }); os.setUi({ billingData: null }); }}>
        {[['', 'All clients'], ...os.records('client').map(r => [r.id, r.title])].map(([v, l]) => <option key={v} value={String(v)}>{l}</option>)}
      </select></label>
    </div>
    <div className="stats three">
      <Stat label="To invoice" value={os.money(total('to_invoice'))} sub="Billable additional work" />
      <Stat label="Invoiced" value={os.money(total('invoiced'))} sub="With recorded invoice references" />
      <Stat label="Complimentary" value={rows.filter(r => r.work_kind === 'complimentary').length} sub="Extra tasks at no charge" />
    </div>
    {groups.length ? groups.map(g => (
      <section className="panel mt" key={g.id}>
        <div className="panel-heading"><div><h2>{g.name}</h2><p>{g.rows.filter(r => r.work_kind === 'committed').length} committed · {g.rows.filter(r => r.work_kind === 'complimentary').length} complimentary</p></div>
          <strong>{os.money(g.rows.filter(r => r.invoice_status === 'to_invoice').reduce((n, r) => n + r.amount_minor, 0))} to invoice</strong></div>
        <div className="table-wrap"><table>
          <thead><tr><th>Work</th><th>Category</th><th>Amount</th><th>Invoice</th><th></th></tr></thead>
          <tbody>{g.rows.filter(r => r.work_kind !== 'committed').length ? g.rows.filter(r => r.work_kind !== 'committed').map(r => (
            <tr key={r.id}>
              <td><strong>{r.title}</strong><small>{r.task_code} · {title(r.status)}</small></td>
              <td><Badge s={r.work_kind} /></td><td>{os.money(r.amount_minor)}</td>
              <td><Badge s={r.invoice_status} /><small>{r.invoice_reference}</small></td>
              <td>{r.work_kind === 'additional_billable' && <Btn action="billing-edit" data-id={r.id} onClick={() => openBillingEditor(os, r)}>Update</Btn>}</td>
            </tr>
          )) : <tr><td colSpan={5}>No additional work this month.</td></tr>}</tbody>
        </table></div>
      </section>
    )) : <Empty text="No work in this month" sub="Task service month determines where additional work appears." />}
  </>;
}
