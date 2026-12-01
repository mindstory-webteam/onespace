// Approvals queue (approvalsPage() in app.js).
import { title } from '../lib/format.js';
import { Empty, Header, Stat, useOS } from '../ui.jsx';
import { OpenRow } from './Common.jsx';

function ApprovalRows({ rows }) {
  const os = useOS();
  if (!rows.length) return <Empty text="Nothing waiting here" sub="Submitted items appear here for the named approvers." />;
  return (
    <div className="table-wrap"><table>
      <thead><tr><th>Item</th><th>Module</th><th>Waiting for</th><th>Step</th></tr></thead>
      <tbody>{rows.map(r => {
        const a = r.data.approval, s = a.steps[a.cursor];
        return <OpenRow r={r} key={r.id}><td><strong>{r.title}</strong><small>{os.clientName(r.client_id)}</small></td><td>{title(r.type)}</td><td>{s.name}<small>{s.label}</small></td><td>{a.cursor + 1} / {a.steps.length}</td></OpenRow>;
      })}</tbody>
    </table></div>
  );
}

export function ApprovalsPage() {
  const os = useOS(), S = os.S;
  const pending = S.records.filter(r => r.data.approval?.status === 'pending');
  const mine = pending.filter(r => r.data.approval.steps[r.data.approval.cursor]?.user_id === S.user.id);
  return <>
    <Header kicker="CLEAR OWNERSHIP" heading="Approvals" sub="Review the exact version submitted. Each step belongs to a named person." />
    <div className="stats three">
      <Stat label="Waiting for me" value={mine.length} sub="Your current approval steps" />
      <Stat label="In progress" value={pending.length} sub="Visible approval requests" />
      <Stat label="Ready to share / activate" value={S.records.filter(r => r.status === 'internal_approved').length} sub="Every internal step completed" />
    </div>
    <section className="panel"><div className="panel-heading"><h2>Your review queue</h2></div><ApprovalRows rows={mine} /></section>
    <section className="panel mt"><div className="panel-heading"><h2>All visible submissions</h2></div><ApprovalRows rows={pending} /></section>
  </>;
}
