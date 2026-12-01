// Client funds ledger (funds() in app.js) with CSV export.
import { downloadCsv } from '../lib/format.js';
import { Badge, Btn, Empty, Header, Stat, useOS } from '../ui.jsx';
import { openNew, openSimpleForm } from '../actions.jsx';
import { Filters } from './Common.jsx';

export function Funds() {
  const os = useOS(), S = os.S, clientFilter = os.ui.clientFilter;
  const rows = S.ledger.filter(r => !clientFilter || +r.client_id === +clientFilter);
  const balance = rows.reduce((n, r) => n + (+r.amount_minor), 0);
  const deposits = rows.filter(r => r.kind === 'deposit').reduce((n, r) => n + (+r.amount_minor), 0);
  const spent = rows.filter(r => ['spend', 'tax'].includes(r.kind)).reduce((n, r) => n - (+r.amount_minor), 0);
  const exportCsv = () => downloadCsv('onespace-client-funds.csv', [['Date', 'Client', 'Type', 'Amount minor', 'Currency', 'Note'], ...rows.map(r => [r.entry_date, os.clientName(r.client_id), r.kind, r.amount_minor, r.currency, r.note])]);
  return <>
    <Header kicker="CLIENT MONEY, ACCOUNTED FOR" heading="Client funds" sub="Advertising deposits, spend, tax and refunds. Separate from agency fees.">
      {S.permissions.finance && <Btn action="new-ledger" cls="button primary" onClick={() => openNew(os, 'ledger')}>+ Record entry</Btn>}
    </Header>
    <div className="stats three">
      <Stat label="Available balance" value={os.money(balance)} sub="Includes corrections and refunds" cls={balance < 0 ? 'warning' : ''} />
      <Stat label="Deposits received" value={os.money(deposits)} sub="Original deposit entries" />
      <Stat label="Spend & tax recorded" value={os.money(spent)} sub="Original entries before reversals" />
    </div>
    <Filters />
    <section className="panel">
      <div className="panel-heading"><div><h2>Funds ledger</h2><p>Corrections create a reversal. Original entries stay visible.</p></div><Btn action="export-ledger" onClick={exportCsv}>Export CSV</Btn></div>
      {rows.length ? <div className="table-wrap"><table>
        <thead><tr><th>Date</th><th>Client</th><th>Entry</th><th>Reference / note</th><th className="right">Amount</th><th></th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.id}>
            <td>{os.date(r.entry_date)}</td><td>{os.clientName(r.client_id)}</td><td><Badge s={r.kind} /></td>
            <td>{r.note}<small>{r.external_id || ''}</small></td>
            <td className={'right ' + (+r.amount_minor > 0 ? 'positive' : '')}>{os.money(r.amount_minor)}</td>
            <td>{S.permissions.finance && r.kind !== 'reversal' && !S.ledger.some(l => +l.reversal_of === +r.id) && <Btn action="reverse" cls="text-button" data-id={r.id} onClick={() => openSimpleForm(os, 'reverse', r.id)}>Reverse</Btn>}</td>
          </tr>
        ))}</tbody>
      </table></div> : <Empty text="A clean ledger" sub="Record client deposits before recording ad spend." />}
    </section>
  </>;
}
