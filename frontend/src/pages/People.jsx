// People (team()) and Time (timePage()) pages.
import { initials, roleNames } from '../lib/format.js';
import { Btn, Empty, Header, Stat, useOS } from '../ui.jsx';
import { openNew, openSimpleForm } from '../actions.jsx';

export function Team() {
  const os = useOS(), S = os.S, month = os.today().slice(0, 7);
  const ts = S.team.filter(u => !u.roles.includes('onespace_client'));
  const clients = S.team.filter(u => u.roles.includes('onespace_client'));
  return <>
    <Header kicker="PEOPLE & HR" heading={S.permissions.hr && !S.permissions.settings ? "Employees" : "People"} sub="Roles, assignments and recorded effort. No activity surveillance.">
      {(S.permissions.team || S.permissions.hr) && <Btn action="new-person" cls="button primary" onClick={() => openNew(os, 'person')}>+ Add person</Btn>}
    </Header>
    <section className="panel"><div className="table-wrap"><table>
      <thead><tr><th>Person</th><th>Role</th><th>Team · reports to</th><th>Open tasks</th><th>Time this month</th><th>Delivered / on time</th><th>Daily capacity</th><th></th></tr></thead>
      <tbody>{ts.map(u => {
        const delivered = os.records('task').filter(r => r.assigned_to === u.id && r.status === 'published' && r.data.published_at?.startsWith(month));
        const onTime = delivered.filter(r => r.due_date && r.data.published_at <= r.due_date).length;
        const mins = S.time.filter(t => +t.user_id === u.id && t.work_date.startsWith(month)).reduce((n, t) => n + (+t.minutes), 0);
        const assigned = os.records('task').filter(r => r.assigned_to === u.id && !['approved', 'published', 'archived'].includes(r.status));
        return (
          <tr key={u.id}>
            <td><span className="person-chip"><span className="avatar">{initials(u.name)}</span><strong>{u.name}</strong></span></td>
            <td>{u.owner ? 'Main Admin (owner)' : roleNames[u.roles.find(r => r !== 'onespace_finance' && roleNames[r])] || roleNames.onespace_finance}{u.roles.includes('onespace_finance') && u.role !== 'admin' && !u.roles.every(r => r === 'onespace_finance') ? ' + Finance' : ''}</td><td>{u.team || '—'}<small>{u.reports_to ? 'Reports to ' + os.person(u.reports_to) : 'No manager'}</small></td>
            <td>{assigned.length}</td><td>{(mins / 60).toFixed(1)} h</td><td>{delivered.length} / {onTime}</td><td>{u.capacity} h</td>
            <td>{(S.permissions.team || S.permissions.hr) && !u.owner && u.id !== S.user.id && <Btn action="edit-person" cls="text-button" data-id={u.id} onClick={() => openSimpleForm(os, 'person', u.id)}>Edit</Btn>}</td>
          </tr>
        );
      })}</tbody>
    </table></div></section>
    <section className="panel mt">
      <div className="panel-heading"><div><h2>Client portal access</h2><p>Each portal account is linked to one client.</p></div></div>
      <div className="simple-list">{clients.length ? clients.map(u => (
        <div key={u.id}><span><strong>{u.name}</strong><small>{os.clientName(u.client_id)} · {u.verified ? 'Email verified' : 'Awaiting first OTP verification'}</small></span>
          {S.permissions.team && <Btn action="edit-person" data-id={u.id} onClick={() => openSimpleForm(os, 'person', u.id)}>Edit access</Btn>}</div>
      )) : <Empty text="No client accounts yet" sub="Add a person with the Client role and choose their client." />}</div>
    </section>
  </>;
}

export function TimePage() {
  const os = useOS(), S = os.S;
  const mins = S.time.reduce((n, t) => n + (+t.minutes), 0);
  const mineToday = S.time.filter(t => +t.user_id === S.user.id && t.work_date === os.today()).reduce((n, t) => n + (+t.minutes), 0);
  return <>
    <Header kicker="TIME, WITH CONTEXT" heading="Time" sub="Track effort against actual deliverables.">
      <Btn action="new-time" cls="button primary" onClick={() => openNew(os, 'time')}>+ Log time</Btn>
    </Header>
    <div className="stats three">
      <Stat label="Recorded effort" value={`${(mins / 60).toFixed(1)} h`} sub="All visible time entries" />
      <Stat label="My time today" value={`${(mineToday / 60).toFixed(1)} h`} sub="Logged by you" />
      <Stat label="Timer" value={S.timer ? 'Running' : 'Ready'} sub={S.timer ? os.record(S.timer.task_id)?.title || 'Task timer' : 'Start from any assigned deliverable'} />
    </div>
    <section className="panel">{S.time.length ? <div className="table-wrap"><table>
      <thead><tr><th>Work date</th><th>Deliverable</th><th>Person</th><th>Time</th><th>Note</th></tr></thead>
      <tbody>{S.time.map(t => (
        <tr key={t.id}><td>{os.date(t.work_date)}</td><td>{os.record(t.task_id)?.title || 'Unavailable task'}</td><td>{os.person(t.user_id)}</td><td>{Math.floor(t.minutes / 60)}:{String(t.minutes % 60).padStart(2, '0')}</td><td>{t.note}</td></tr>
      ))}</tbody>
    </table></div> : <Empty text="Time well understood" sub="Start a timer from a task or log time manually." />}</section>
  </>;
}
