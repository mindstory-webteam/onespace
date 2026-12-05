// Smaller sheets: create menu, funds entry, log time, person, reversal, workflow decisions,
// agreement templates, billing tracking and the unsaved agreement preview.
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useOS } from '../lib/os';
import { api } from '../lib/api';
import { closeSheet, go, openNew } from '../lib/nav';
import { ROLE_LABEL, roleNames, title } from '../lib/format';
import { TEMPLATE_VARS } from '../lib/logic';
import { Btn, Card, DetailGrid, Eyebrow, H1, H2, Hint, Prose, Small, T } from '../ui/kit';
import { Check, Field, FormError, Select, Sheet, Two, useSubmit } from '../ui/form';
import { ApprovalHistory } from '../ui/parts';
import { C } from '../ui/theme';

const finish = async (os, message = 'Saved successfully.', openId) => {
  await os.refresh();
  os.toast(message);
  closeSheet(openId);
};

export function CreateMenu() {
  const items = [['client', 'Client', 'A relationship with a clear home'], ['project', 'Project or retainer', 'Scope and recurring work'], ['task', 'Deliverable', 'A brief, an owner, a due date'], ['campaign', 'Campaign', 'Track your paid media work'], ['agreement', 'Agreement', 'Set expectations together'], ['report', 'Report', 'Share the results']];
  return (
    <Sheet title="Create something new">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {items.map(([t, l, s]) => (
          <Pressable key={t} accessibilityRole="button" onPress={() => { router.back(); setTimeout(() => openNew(t), 50); }}
            style={({ pressed }) => [{ width: '48%', flexGrow: 1, minHeight: 92, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: '#f7f8fa', gap: 6 }, pressed && { backgroundColor: C.active }]}>
            <T w={600} color={C.activeText}>{l} ↗</T>
            <Small>{s}</Small>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

export function LedgerForm({ clientId }) {
  const os = useOS();
  const [f, setF] = useState({ client_id: clientId || '', kind: 'deposit', amount: '', entry_date: os.today(), external_id: '', campaign_id: 0, note: '' });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const save = useSubmit(async () => {
    const { amount, ...rest } = f;
    await api('ledger', { ...rest, amount_minor: Math.round(Number(amount) * 100), currency: os.currency() });
    await finish(os);
  });
  return (
    <Sheet title="Record funds entry" footer={<><Btn label="Cancel" onPress={() => closeSheet()} /><Btn variant="primary" label="Save" busy={save.busy} style={{ flex: 1 }} onPress={save.run} /></>}>
      <Select label="Client" required value={f.client_id} onChange={set('client_id')} options={os.clientsOptions()} />
      <Two>
        <Select label="Entry type" value={f.kind} onChange={set('kind')} options={['deposit', 'spend', 'tax', 'refund']} />
        <Field label={`Amount (${os.currency()})`} type="number" required value={f.amount} onChange={set('amount')} placeholder="0.00" />
        <Field label="Entry date" type="date" required value={f.entry_date} onChange={set('entry_date')} />
        <Field label="Unique reference" required maxLength={150} value={f.external_id} onChange={set('external_id')} />
      </Two>
      <Select label="Campaign (optional)" value={f.campaign_id} onChange={set('campaign_id')} options={[[0, 'None'], ...os.records('campaign').map(c => [c.id, os.clientName(c.client_id) + ' · ' + c.title])]} />
      <Field label="Note visible to client" multiline rows={3} value={f.note} onChange={set('note')} />
      <Hint>Deposits increase the balance. Spend, tax and refunds reduce it. Reusing a reference for the same client is blocked.</Hint>
      <FormError error={save.error} />
    </Sheet>
  );
}

export function TimeForm({ taskId }) {
  const os = useOS();
  const [f, setF] = useState({ task_id: taskId || '', work_date: os.today(), minutes: '60', note: '' });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const save = useSubmit(async () => {
    if (!f.task_id) throw Error('Choose a deliverable.');
    await api('time', { ...f, minutes: +f.minutes });
    await finish(os);
  });
  return (
    <Sheet title="Log time" footer={<><Btn label="Cancel" onPress={() => closeSheet()} /><Btn variant="primary" label="Save" busy={save.busy} style={{ flex: 1 }} onPress={save.run} /></>}>
      <Select label="Deliverable" required value={f.task_id} onChange={set('task_id')} options={os.records('task').map(r => [r.id, os.clientName(r.client_id) + ' · ' + r.title])} />
      <Two>
        <Field label="Work date" type="date" required value={f.work_date} onChange={set('work_date')} />
        <Field label="Minutes" type="int" required value={f.minutes} onChange={set('minutes')} />
      </Two>
      <Field label="Work note" multiline rows={3} value={f.note} onChange={set('note')} />
      <FormError error={save.error} />
    </Sheet>
  );
}

export function PersonForm({ id }) {
  const os = useOS(), S = os.S;
  const u = id ? S.team.find(x => x.id === +id) : null;
  const isAdmin = S.permissions.settings;
  const base = u ? (u.roles.find(r => r !== 'onespace_finance' && roleNames[r]) || (u.roles.includes('onespace_finance') ? 'onespace_finance' : 'onespace_member')) : 'onespace_member';
  const [f, setF] = useState({ name: u?.name || '', email: u?.email || '', role: base, client_id: u?.client_id || '', capacity: String(u?.capacity || 8),
    team: u?.team || '', reports_to: u?.reports_to || 0, job_title: u?.job_title || '', finance: !!u?.roles.includes('onespace_finance') && base !== 'onespace_finance', send_invite: false });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const save = useSubmit(async () => {
    await api('team', { ...f, id: +id || 0, reports_to: +f.reports_to || 0, client_id: +f.client_id || 0 });
    await finish(os);
  });
  const roles = Object.entries(roleNames).filter(([k]) => isAdmin || k !== 'onespace_admin');
  const people = S.team.filter(x => x.role !== 'client' && x.id !== +id).map(x => [x.id, `${x.name} · ${ROLE_LABEL[x.role] || ''}`]);
  return (
    <Sheet title={u ? u.name : 'Add person'} footer={<><Btn label="Cancel" onPress={() => closeSheet()} /><Btn variant="primary" label="Save" busy={save.busy} style={{ flex: 1 }} onPress={save.run} /></>}>
      <Field label="Full name" required value={f.name} onChange={set('name')} />
      <Field label="Email" type="email" required={!u} editable={!u} value={f.email} onChange={set('email')} />
      <Select label="Role" value={f.role} onChange={set('role')} options={roles} />
      {f.role === 'onespace_client' ? <Select label="Client (for portal role)" value={f.client_id} onChange={set('client_id')} options={os.clientsOptions()} /> : <>
        <Two><Field label="Team" value={f.team} onChange={set('team')} placeholder="Design, Content…" /><Field label="Job title" value={f.job_title} onChange={set('job_title')} /></Two>
        <Select label="Reports to" value={f.reports_to} onChange={set('reports_to')} options={[[0, 'No manager (HR approves leave)'], ...people]} />
        {isAdmin && f.role !== 'onespace_admin' && f.role !== 'onespace_finance' && <Check label="Also give Finance access (client funds and billing)" value={f.finance} onChange={set('finance')} />}
      </>}
      <Field label="Daily capacity in hours" type="number" value={f.capacity} onChange={set('capacity')} />
      {!u && <Check label="Send a sign-in invitation email (optional)" value={f.send_invite} onChange={set('send_invite')} />}
      <Hint>Main Admin: everything. HR: employees, attendance and leave. Team Head: their team, delivery and approvals. Team Member: their own tasks, attendance and leave. Clients see only shared records.</Hint>
      <FormError error={save.error} />
    </Sheet>
  );
}

// Apply leave: type, dates, reason. The server counts working days and checks balance and overlaps.
export function LeaveForm() {
  const os = useOS(), S = os.S;
  const [bal, setBal] = useState(null);
  const [f, setF] = useState({ type: 'CL', from: os.today(), to: os.today(), reason: '' });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  useEffect(() => { api('hr/leave/balance').then(setBal).catch(() => setBal({ balances: [] })); }, []);
  const boss = S.team.find(u => u.id === S.user.reports_to);
  const save = useSubmit(async () => {
    const r = await api('hr/leave/apply', f);
    await os.refresh(); closeSheet(); os.toast(`${r.code} sent to ${r.approver_name} for approval.`);
  });
  const b = bal?.balances.find(x => x.code === f.type);
  return (
    <Sheet title="Apply leave" footer={<><Btn label="Cancel" onPress={() => closeSheet()} /><Btn variant="primary" label="Send for approval" busy={save.busy} style={{ flex: 1 }} onPress={save.run} /></>}>
      <Small>Goes to {boss ? boss.name + ', your reporting manager' : 'HR (no reporting manager is set)'}.</Small>
      <Select label="Leave type" value={f.type} onChange={set('type')} options={(bal?.balances || []).map(x => [x.code, `${x.code} · ${x.name}${x.unlimited ? ' · no limit' : ` · ${x.balance - x.pending} left`}`])} />
      <Two><Field label="From" type="date" value={f.from} onChange={set('from')} /><Field label="To" type="date" value={f.to} onChange={set('to')} /></Two>
      {b && !b.unlimited && <Card style={{ padding: 12 }}><Small>{b.code} available now: <T w={700} size={13}>{b.balance - b.pending} day(s)</T>. Approval deducts the working days in these dates.</Small></Card>}
      <Field label="Reason" multiline rows={3} value={f.reason} onChange={set('reason')} />
      <Hint>Leave over your balance (except LOP) or overlapping another request is refused.</Hint>
      <FormError error={save.error} />
    </Sheet>
  );
}

// One leave request: approve / reject (approver, HR) or cancel (the person who asked).
export function LeaveReview({ r }) {
  const os = useOS();
  const [note, setNote] = useState('');
  const decide = async action => {
    const out = await api(`hr/leave/requests/${r.id}/decision`, { action, note });
    await os.refresh(); closeSheet(); os.toast(action === 'approve' ? (out.status === 'approved' ? 'Approved. Balance updated.' : `Approved. Sent to ${out.approver_name}.`) : action === 'reject' ? 'Rejected.' : 'Request withdrawn.');
  };
  const approve = useSubmit(() => decide('approve'));
  const reject = useSubmit(() => decide('reject'));
  const cancel = useSubmit(() => decide('cancel'));
  const err = approve.error || reject.error || cancel.error;
  if (!r) return <Sheet title="Leave"><Small>This request is no longer open. Pull to refresh.</Small></Sheet>;
  return (
    <Sheet title={r.code} footer={r.can_decide ? <><Btn label="Reject" color={C.danger} busy={reject.busy} onPress={reject.run} style={{ flex: 1 }} /><Btn variant="primary" label="Approve" busy={approve.busy} style={{ flex: 1 }} onPress={approve.run} /></>
      : r.mine && r.status === 'pending' ? <Btn label="Cancel request" busy={cancel.busy} full onPress={cancel.run} /> : null}>
      <T w={700} size={22} ls={-0.6}>{r.type} · {r.days} day(s)</T>
      <Small>{r.employee_name} · {r.status === 'pending' ? 'waiting for ' + r.approver_name : r.status}</Small>
      <DetailGrid pairs={[['From', r.from_date], ['To', r.to_date], ['Approver', r.approver_name], ['Status', r.status]]} />
      {!!r.reason && <Card style={{ padding: 14 }}><Small>Reason</Small><T>{r.reason}</T></Card>}
      {!!r.note && <Card style={{ padding: 14 }}><Small>Decision note</Small><T>{r.note}</T></Card>}
      {r.can_decide && <Field label="Remark (optional)" multiline rows={3} value={note} onChange={setNote} />}
      <Btn variant="text" label="Open full details and approval timeline" onPress={() => { closeSheet(); setTimeout(() => go('/leave-detail?id=' + r.id), 50); }} />
      <Hint>Team Head approves first, then HR. The last approval deducts the balance. Every action is written to the Audit trail.</Hint>
      <FormError error={err} />
    </Sheet>
  );
}

export function ReverseForm({ id }) {
  const os = useOS();
  const [note, setNote] = useState('');
  const entry = os.S.ledger.find(l => +l.id === +id);
  const save = useSubmit(async () => { await api(`ledger/${id}/reverse`, { note }); await finish(os); });
  return (
    <Sheet title="Reverse entry" footer={<><Btn label="Cancel" onPress={() => closeSheet()} /><Btn variant="primary" label="Save" busy={save.busy} style={{ flex: 1 }} onPress={save.run} /></>}>
      {entry && <Card style={{ padding: 14 }}><T w={600}>{entry.note || title(entry.kind)}</T><Small>{os.date(entry.entry_date)} · {os.clientName(entry.client_id)} · {os.money(entry.amount_minor)}</Small></Card>}
      <Field label="Reason for correction" required multiline rows={4} value={note} onChange={setNote} />
      <Hint>A matching opposite entry will be added. This does not delete the original.</Hint>
      <FormError error={save.error} />
    </Sheet>
  );
}

export function WorkflowForm({ id, kind }) {
  const os = useOS();
  const r = os.record(id);
  const [note, setNote] = useState('');
  const required = ['changes', 'withdraw', 'reopen'].includes(kind);
  const save = useSubmit(async () => {
    if (required && !note.trim()) throw Error('Add a reason first.');
    const result = await api('workflow/' + r.id, { note, version: r.version, action: kind });
    await finish(os, result.message || 'Saved successfully.', result.id && +result.id !== +r.id ? result.id : 0);
  });
  if (!r) return <Sheet title="Not available"><Small>This record is no longer available.</Small></Sheet>;
  return (
    <Sheet title={title(kind.replaceAll('-', ' '))} footer={<Btn variant="primary" label={'Confirm ' + title(kind).toLowerCase()} busy={save.busy} style={{ flex: 1 }} onPress={save.run} />}>
      <H2>{r.title}</H2>
      <ApprovalHistory r={r} />
      <Field label={required ? 'Reason (required)' : 'Note (optional)'} required={required} multiline rows={4} value={note} onChange={setNote} />
      {kind === 'share' && <Hint>This makes the approved version available in the client portal. It does not send an email.</Hint>}
      {kind === 'submit' && <Hint>The configured approval order is copied to this submission. Content stays locked while review is pending.</Hint>}
      <FormError error={save.error} />
    </Sheet>
  );
}

export function TemplateForm({ tid }) {
  const os = useOS();
  const t = (os.S.templates || []).find(x => x.id === tid) || {};
  const [f, setF] = useState({ title: t.title || '', active: t.active ?? true, body: t.body || '' });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const save = useSubmit(async () => { await api('templates', { ...f, id: t.id || '', version: t.version || 0 }); await finish(os); });
  return (
    <Sheet title={t.id ? 'Edit agreement template' : 'New agreement template'} footer={<Btn variant="primary" label="Save template version" busy={save.busy} style={{ flex: 1 }} onPress={save.run} />}>
      <Field label="Template name / agreement type" required value={f.title} onChange={set('title')} />
      <Select label="Availability" value={f.active} onChange={set('active')} options={[[true, 'Active'], [false, 'Inactive']]} />
      <Field label="Reusable wording" required multiline rows={14} value={f.body} onChange={set('body')} />
      <Hint>Supported variables: {TEMPLATE_VARS.map(v => '{{' + v + '}}').join(', ')}. Starter templates need your business wording and review before use.</Hint>
      <FormError error={save.error} />
    </Sheet>
  );
}

export function BillingForm({ stashKey }) {
  const os = useOS();
  const r = os.unstash(stashKey);
  const [f, setF] = useState({ invoice_status: r?.invoice_status || 'to_invoice', invoice_reference: r?.invoice_reference || '', billing_note: r?.billing_note || '' });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const save = useSubmit(async () => { await api('billing/' + r.id, { ...f, version: r.version }); await finish(os); });
  if (!r) return <Sheet title="Update invoice tracking"><Small>Open this from Monthly billing.</Small></Sheet>;
  return (
    <Sheet title="Update invoice tracking" footer={<Btn variant="primary" label="Save billing status" busy={save.busy} style={{ flex: 1 }} onPress={save.run} />}>
      <Card style={{ padding: 14 }}><T w={600}>{r.task_code} · {r.title}</T><T w={600} size={20} style={{ marginTop: 4 }}>{os.money(r.amount_minor)}</T></Card>
      <Select label="Invoice status" value={f.invoice_status} onChange={set('invoice_status')} options={['to_invoice', 'invoiced']} />
      <Field label="Invoice reference" value={f.invoice_reference} onChange={set('invoice_reference')} />
      <Field label="Billing note" multiline rows={3} value={f.billing_note} onChange={set('billing_note')} />
      <FormError error={save.error} />
    </Sheet>
  );
}

export function AgreementPreview({ stashKey }) {
  const os = useOS();
  const data = os.unstash(stashKey) || {};
  const body = data.body || 'Generate or enter your agreement terms first.';
  return (
    <Sheet title="Agreement preview · not saved" footer={<Btn label="Back to draft" style={{ flex: 1 }} onPress={() => closeSheet()} />}>
      <Card style={{ padding: 18, gap: 8, backgroundColor: '#ffffff' }}>
        <Eyebrow>{os.S.settings.agency} / Agreement draft</Eyebrow>
        <H1 size={22}>{data.title || 'Untitled agreement'}</H1>
        <Small>{data.party}</Small>
        {String(body).includes('{{') && <Card highlight style={{ padding: 12 }}><T size={13} color={C.highlightText}>Some template variables are still unfilled. Complete these before submission.</T></Card>}
        <Prose>{body}</Prose>
      </Card>
    </Sheet>
  );
}
