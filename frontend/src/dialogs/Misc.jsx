// Smaller dialogs: simpleForm, create menu, workflow, approval flows, agreement templates, billing.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { roleNames, title, values } from '../lib/format.js';
import { Area, Btn, Form, FormError, Input, Select, useOS } from '../ui.jsx';
import { openDetails, openNew } from '../actions.jsx';
import { WorkflowHistory } from './Details.jsx';

const done = async (os, message = 'Saved successfully.') => {
  os.closeDialog();
  os.setUi({ billingData: null, auditData: null });
  await os.refresh();
  os.toast(message);
};

export function SimpleForm({ kind, id = 0 }) {
  const os = useOS(), S = os.S;
  const u = kind === 'person' ? S.team.find(x => x.id === +id) : null;
  return (
    <Form id="simple-form" data-kind={kind} data-id={id} onSubmit={async form => {
      let path, body = values(form);
      if (kind === 'ledger') { path = 'ledger'; body.amount_minor = Math.round(Number(body.amount) * 100); body.currency = os.currency(); delete body.amount; }
      if (kind === 'time') path = 'time';
      if (kind === 'person') { path = 'team'; body.id = +id; body.send_invite = !!body.send_invite; }
      if (kind === 'reverse') path = `ledger/${id}/reverse`;
      await api(path, body);
      await done(os);
    }}>
      <div className="form-content">
        {kind === 'ledger' && <>
          <Select label="Client" name="client_id" options={os.clientsOptions()} value={os.ui.clientFilter} required />
          <div className="form-grid">
            <Select label="Entry type" name="kind" options={['deposit', 'spend', 'tax', 'refund']} />
            <Input label={`Amount (${os.currency()})`} name="amount" value={0} type="number" min="0.01" step="0.01" required />
            <Input label="Entry date" name="entry_date" value={os.today()} type="date" required />
            <Input label="Unique reference" name="external_id" value="" required maxLength={150} />
          </div>
          <Select label="Campaign (optional)" name="campaign_id" options={[[0, 'None'], ...os.records('campaign').map(c => [c.id, os.clientName(c.client_id) + ' · ' + c.title])]} value={0} />
          <Area label="Note visible to client" name="note" />
          <p className="hint">Deposits increase the balance. Spend, tax and refunds reduce it. Reusing a reference for the same client is blocked.</p>
        </>}
        {kind === 'time' && <>
          <Select label="Deliverable" name="task_id" options={os.records('task').map(r => [r.id, os.clientName(r.client_id) + ' · ' + r.title])} value="" required />
          <div className="form-grid">
            <Input label="Work date" name="work_date" value={os.today()} type="date" required />
            <Input label="Minutes" name="minutes" value={60} type="number" min="1" max="1440" required />
          </div>
          <Area label="Work note" name="note" />
        </>}
        {kind === 'person' && <>
          <Input label="Full name" name="name" value={u?.name || ''} required />
          <Input label="Email" name="email" value={u?.email || ''} type="email" {...(u ? { readOnly: true } : { required: true })} />
          <Select label="Role" name="role" options={Object.entries(roleNames)} value={u?.roles.find(r => roleNames[r]) || 'onespace_member'} />
          <Select label="Client (for portal role)" name="client_id" options={os.clientsOptions()} value={u?.client_id || ''} />
          <Input label="Daily capacity in hours" name="capacity" value={u?.capacity || 8} type="number" min="0.5" max="24" step="0.5" />
          <label className="check-label"><input type="checkbox" name="send_invite" /> Send a sign-in invitation email (optional)</label>
          <p className="hint">Registered users can sign in at the site home page with email OTP. Client access must also be active in their client profile. A project manager can manage agency delivery. Finance can manage funds. Team members see assigned work. Clients see only shared records belonging to their client.</p>
        </>}
        {kind === 'reverse' && <>
          <Area label="Reason for correction" name="note" required />
          <p className="hint">A matching opposite entry will be added. This does not delete the original.</p>
        </>}
        <FormError />
      </div>
      <div className="form-footer"><Btn action="close" onClick={os.closeDialog}>Cancel</Btn><button className="button primary">Save</button></div>
    </Form>
  );
}

export function CreateMenu() {
  const os = useOS();
  return (
    <div className="create-grid">
      {[['client', 'Client', 'A relationship with a clear home'], ['project', 'Project or retainer', 'Scope and recurring work'], ['task', 'Deliverable', 'A brief, an owner, a due date'], ['campaign', 'Campaign', 'Track your paid media work'], ['agreement', 'Agreement', 'Set expectations together'], ['report', 'Report', 'Share the results']].map(([t, l, s]) => (
        <Btn key={t} action={'new-' + t} cls="create-tile" onClick={() => openNew(os, t)}><strong>{l} ↗</strong><small>{s}</small></Btn>
      ))}
    </div>
  );
}

export function WorkflowForm({ kind, r }) {
  const os = useOS();
  const required = ['changes', 'withdraw', 'reopen'].includes(kind);
  return (
    <Form id="workflow-form" data-id={r.id} data-version={r.version} data-workflow-action={kind} onSubmit={async form => {
      const result = await api('workflow/' + r.id, { ...values(form), version: r.version, action: kind });
      os.closeDialog();
      os.setUi({ billingData: null, auditData: null });
      const data = await os.refresh();
      os.toast(result.message || 'Saved successfully.');
      if (result.id) openDetails(os, data.records.find(x => x.id === result.id) || result);
    }}>
      <div className="form-content">
        <h3>{r.title}</h3>
        <WorkflowHistory r={r} />
        <Area label={required ? 'Reason (required)' : 'Note (optional)'} name="note" required={required} />
        <p className="hint">{kind === 'share' ? 'This makes the approved version available in the client portal. It does not send an email.' : kind === 'submit' ? 'The configured approval order is copied to this submission. Content stays locked while review is pending.' : ''}</p>
        <FormError />
      </div>
      <div className="form-footer"><button type="submit" className="button primary">Confirm {title(kind).toLowerCase()}</button></div>
    </Form>
  );
}

let flowKey = 0;
const MODULES = { agreement: 'Agreements', project: 'Committed scope', task: 'Delivery review', report: 'Reports' };

function FlowStep({ s, onUp, onRemove }) {
  const os = useOS();
  return (
    <div className="flow-step">
      <Input label="Step name" name="step_label" value={s.label || 'Review'} required />
      <Select label="Approver" name="step_user" options={[[0, 'Choose a person'], ...os.teamOptions().slice(1)]} value={s.user_id || 0} required />
      <Btn action="flow-up" cls="icon-button" aria-label="Move step up" onClick={onUp}>↑</Btn>
      <Btn action="flow-remove" cls="icon-button" aria-label="Remove step" onClick={onRemove}>×</Btn>
    </div>
  );
}

export function FlowsEditor() {
  const os = useOS(), S = os.S;
  const [routes, setRoutes] = useState(() => Object.fromEntries(Object.keys(MODULES).map(k => [k, (S.approval_flows?.modules[k] || []).map(s => ({ key: ++flowKey, s }))])));
  const update = (k, fn) => setRoutes(r => ({ ...r, [k]: fn(r[k]) }));
  return (
    <Form id="flows-form" onSubmit={async form => {
      const body = { version: S.approval_flows?.version || 1, modules: Object.fromEntries([...form.querySelectorAll('[data-flow]')].map(f => [f.dataset.flow, [...f.querySelectorAll('.flow-step')].map(row => ({ label: row.querySelector('[name="step_label"]').value, user_id: +row.querySelector('[name="step_user"]').value }))])) };
      await api('approval-flows', body);
      await done(os);
    }}>
      <div className="form-content">
        <p className="hint">All steps are required in order. Choose actual people, even if their role changes. If a submitter is explicitly named, they may approve that step; choose another person for independent review.</p>
        {Object.entries(MODULES).map(([k, l]) => (
          <fieldset data-flow={k} key={k}><legend>{l}</legend>
            <div className="flow-steps">{routes[k].map((row, i) => (
              <FlowStep key={row.key} s={row.s}
                onUp={() => update(k, rows => { if (!i) return rows; const n = [...rows]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })}
                onRemove={() => update(k, rows => rows.filter(x => x.key !== row.key))} />
            ))}</div>
            <Btn action="flow-add" onClick={() => update(k, rows => [...rows, { key: ++flowKey, s: {} }])}>+ Add step</Btn>
          </fieldset>
        ))}
        <FormError />
      </div>
      <div className="form-footer"><button className="button primary" type="submit">Save approval flows</button></div>
    </Form>
  );
}

export function TemplateEditor({ t = {} }) {
  const os = useOS();
  return (
    <Form id="template-form" data-id={t.id || ''} data-version={t.version || 0} onSubmit={async form => {
      const body = values(form);
      await api('templates', { ...body, id: t.id || '', version: t.version || 0, active: body.active === 'true' });
      await done(os);
    }}>
      <div className="form-content">
        <Input label="Template name / agreement type" name="title" value={t.title || ''} required />
        <Select label="Availability" name="active" options={[[true, 'Active'], [false, 'Inactive']]} value={t.active ?? true} />
        <Area label="Reusable wording" name="body" value={t.body || ''} required style={{ minHeight: 320 }} />
        <p className="hint">Supported variables: {['agency_name', 'party_name', 'party_address', 'party_email', 'start_date', 'end_date', 'service_scope', 'deliverables', 'fee', 'payment_terms'].map(v => '{{' + v + '}}').join(', ')}. Starter templates need your business wording and review before use.</p>
        <FormError />
      </div>
      <div className="form-footer"><button type="submit" className="button primary">Save template version</button></div>
    </Form>
  );
}

export function BillingEditor({ r }) {
  const os = useOS();
  return (
    <Form id="billing-form" data-id={r.id} data-version={r.version} onSubmit={async form => {
      await api('billing/' + r.id, { ...values(form), version: r.version });
      await done(os);
    }}>
      <div className="form-content">
        <h3>{r.task_code} · {r.title}</h3>
        <p>{os.money(r.amount_minor)}</p>
        <Select label="Invoice status" name="invoice_status" options={['to_invoice', 'invoiced']} value={r.invoice_status} />
        <Input label="Invoice reference" name="invoice_reference" value={r.invoice_reference} />
        <Area label="Billing note" name="billing_note" value={r.billing_note} />
        <FormError />
      </div>
      <div className="form-footer"><button type="submit" className="button primary">Save billing status</button></div>
    </Form>
  );
}
