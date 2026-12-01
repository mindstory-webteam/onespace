// Performance (campaigns), Agreements and Reports pages.
import { Badge, Btn, Empty, Header, Stat, useOS } from '../ui.jsx';
import { openDetails, openNew } from '../actions.jsx';
import { Filters, OpenRow, useFiltered } from './Common.jsx';

export function Campaigns() {
  const os = useOS(), S = os.S, filtered = useFiltered();
  const cs = filtered(os.records('campaign'));
  const spend = cs.reduce((n, r) => n + (r.data.spend_minor || 0), 0), leads = cs.reduce((n, r) => n + (r.data.leads || 0), 0);
  return <>
    <Header kicker="PAID MEDIA" heading="Performance" sub="Campaigns, measurement periods and results in one view.">
      {S.permissions.manage && <Btn action="new-campaign" cls="button primary" onClick={() => openNew(os, 'campaign')}>+ Add campaign</Btn>}
    </Header>
    <div className="stats three">
      <Stat label="Recorded spend" value={os.money(spend)} sub="Across displayed measurement periods" />
      <Stat label="Recorded leads" value={leads} sub="Campaign totals entered or imported" />
      <Stat label="Cost per lead" value={leads ? os.money(spend / leads) : '—'} sub="Recorded spend ÷ recorded leads" />
    </div>
    <Filters />
    <section className="panel">
      <div className="info-note">Metrics are entered manually or through the API. Connecting a webhook does not automatically sync an ad account.</div>
      {cs.length ? <div className="table-wrap"><table>
        <thead><tr><th>Campaign</th><th>Platform</th><th>Stage</th><th>Budget</th><th>Spend</th><th>Leads</th><th>Period</th></tr></thead>
        <tbody>{cs.map(r => (
          <OpenRow r={r} key={r.id}><td><strong>{r.title}</strong><small>{os.clientName(r.client_id)}</small></td><td>{r.data.platform || 'Meta'}</td><td><Badge s={r.status} /></td><td>{os.money(r.data.budget_minor)}</td><td>{os.money(r.data.spend_minor)}</td><td>{r.data.leads || 0}</td><td>{os.date(r.data.period_start)} – {os.date(r.data.period_end)}</td></OpenRow>
        ))}</tbody>
      </table></div> : <Empty text="Make performance visible" sub="Add a campaign and its reporting period." />}
    </section>
  </>;
}

export function Agreements() {
  const os = useOS(), filtered = useFiltered();
  const rs = filtered(os.records('agreement'));
  return <>
    <Header kicker="CLEAR SCOPE, SHARED EXPECTATIONS" heading="Agreements" sub="Draft → internal approval → client review → acceptance. Every revision stays traceable.">
      {!os.S.user.client && <Btn action="new-agreement" cls="button primary" onClick={() => openNew(os, 'agreement')}>+ Draft agreement</Btn>}
    </Header>
    <Filters />
    <section className="panel">{rs.length ? <div className="table-wrap"><table>
      <thead><tr><th>Agreement</th><th>Client</th><th>Revision</th><th>Status</th><th>Fee</th></tr></thead>
      <tbody>{rs.map(r => (
        <OpenRow r={r} key={r.id}><td><strong>{r.title}</strong></td><td>{os.clientName(r.client_id)}</td><td>{r.data.revision || 1}</td><td><Badge s={r.status} /></td><td>{os.money(r.data.fee_minor)}</td></OpenRow>
      ))}</tbody>
    </table></div> : <Empty text="Start with a clear agreement" sub="Create a draft and send it to the client portal." />}</section>
  </>;
}

export function Reports() {
  const os = useOS(), filtered = useFiltered();
  const rs = filtered(os.records('report'));
  return <>
    <Header kicker="MAKE PROGRESS VISIBLE" heading="Reports" sub="Monthly and project reports, with a frozen snapshot when published.">
      {!os.S.user.client && <Btn action="new-report" cls="button primary" onClick={() => openNew(os, 'report')}>+ Create report</Btn>}
    </Header>
    <Filters />
    <div className="report-grid">{rs.length ? rs.map(r => (
      <button className="report-card" data-open={r.id} key={r.id} onClick={() => openDetails(os, r)}>
        <div className="report-art"><span>onespace.</span><div>{os.clientName(r.client_id)}<strong>{r.title}</strong></div><small>{os.date(r.data.period_start)} — {os.date(r.data.period_end)}</small></div>
        <div className="report-card-foot"><strong>{r.data.kind === 'project' ? 'Project report' : 'Monthly report'}</strong><Badge s={r.status} /></div>
      </button>
    )) : <Empty text="Give progress a clear story" sub="Publish delivery outcomes, recorded metrics and next steps." />}</div>
  </>;
}
