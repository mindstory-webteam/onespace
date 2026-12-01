// Delivery dialogs: plan editor, evidence, step actions, calendar, workflow templates, monthly slots.
import { useRef, useState } from 'react';
import { api, upload } from '../lib/api.js';
import { values } from '../lib/format.js';
import { Area, Btn, Form, FormError, Input, Select, useOS } from '../ui.jsx';
import { openDetails } from '../actions.jsx';
import { cfgOf, staffOf } from './Detail.jsx';

const afterSave = async (os, out, message) => {
  os.closeDialog();
  const data = await os.refresh();
  os.toast(message || (out?.created !== undefined ? out.created + ' unplanned slots prepared.' : 'Saved successfully.'));
  if (out?.type === 'task') openDetails(os, data.records.find(x => x.id === out.id) || out);
};

// ---- plan dates & people ------------------------------------------------------------------
const planValues = f => ({ ...values(f), version: +f.dataset.version, steps: Object.fromEntries([...f.querySelectorAll('[data-plan-step]')].map(el => [el.dataset.planStep, Object.fromEntries([...el.querySelectorAll('input,select')].map(x => [x.name, x.value]))])) });

export function openPlanEditor(os, r, saved = null) {
  const cfg = cfgOf(os.S), p = r.data.delivery || {};
  const t = cfg.templates.find(x => x.id === (saved?.template_id || p.template_id)) || cfg.templates.find(x => x.types.includes(r.data.deliverable)) || cfg.templates.find(x => x.id === 'simple') || cfg.templates[0];
  if (!t) { os.toast('Configure delivery workflows in Settings first.', true); return; }
  os.openDialog('Plan dates & people', () => <PlanEditor r={r} saved={saved} t={t} />, true);
}

function PlanEditor({ r, saved, t }) {
  const os = useOS(), S = os.S, cfg = cfgOf(S), p = r.data.delivery || {};
  const steps = p.released_at ? p.steps : t.steps;
  const [preview, setPreview] = useState(null);
  const draft = useRef(null);
  const staff = staffOf(S);
  async function confirm(e) {
    const el = e.currentTarget;
    el.disabled = true;
    try {
      if (!draft.current || !preview) throw Error('Preview this schedule first.');
      const result = await api('delivery/' + r.id + '/plan', { ...draft.current, confirm: true, preview_hash: preview.preview_hash });
      os.closeDialog();
      const data = await os.refresh();
      openDetails(os, data.records.find(x => x.id === result.id) || result);
      os.toast('Plan saved. Release it when ready.');
    } catch (err) { os.toast(err.message, true); el.disabled = false; }
  }
  return (
    <Form id="delivery-plan-form" data-id={r.id} data-version={r.version}
      onInput={() => setPreview(null)}
      onChange={e => { if (e.target.name === 'template_id') { const f = e.currentTarget; openPlanEditor(os, r, { ...planValues(f), steps: {} }); } }}
      onSubmit={async f => { draft.current = planValues(f); setPreview(await api('delivery/' + r.id + '/plan', draft.current)); }}>
      <div className="form-content">
        <p className="hint">Choose the final delivery date. Preview shows suggested working dates and conflicts. Review-step assignees coordinate follow-ups; actual approvers come from Approval flows and the client portal.</p>
        <Input label="Task / topic" name="title" value={saved?.title || r.title} required />
        <Area label="Brief for the team" name="brief" value={saved?.brief ?? r.data.description ?? ''} />
        <div className="form-grid">
          <Select label="Accountable owner" name="owner_id" options={staff} value={saved?.owner_id || r.assigned_to} required />
          <Input label="Publication / delivery date" name="target_date" value={saved?.target_date || p.target_date || r.due_date || ''} type="date" required />
          <Select label="Delivery workflow" name="template_id" options={cfg.templates.map(x => [x.id, x.title])} value={t.id} disabled={!!p.released_at} />
        </div>
        {p.released_at && <input type="hidden" name="template_id" defaultValue={t.id} />}
        <div className="plan-step-fields">{steps.map(s => {
          const old = saved?.steps?.[s.id] || p.steps?.find(x => x.id === s.id) || {};
          return (
            <fieldset data-plan-step={s.id} key={s.id}><legend>{s.label}</legend>
              <div className="form-grid">
                <Select label="Person" name="user_id" options={staff} value={old.user_id || 0} />
                <Input label="Working days" name="days" value={old.days || s.days} type="number" min="1" max="30" required />
              </div>
              <details><summary>Effort &amp; deadline override</summary><div className="form-grid">
                <Input label="Estimated minutes" name="estimate_minutes" value={old.estimate_minutes ?? 60} type="number" min="0" max="14400" />
                <Input label="Override deadline (optional)" name="due_date" value={saved ? old.due_date || '' : ''} type="date" />
              </div></details>
            </fieldset>
          );
        })}</div>
        <Area label="Reason for urgent plan / date changes" name="reason" value={saved?.reason || ''} />
        <div id="plan-preview">{preview && <>
          <h3>Review the suggested schedule</h3>
          <p>Delivery target: {os.date(preview.plan.target_date)}{preview.old_target ? ' · Previous target ' + os.date(preview.old_target) : ''}</p>
          <div className="table-wrap"><table><thead><tr><th>Step</th><th>Person</th><th>Start</th><th>Deadline</th></tr></thead>
            <tbody>{preview.plan.steps.map(s => <tr key={s.id}><td>{s.label}</td><td>{os.person(s.user_id)}</td><td>{os.date(s.start_date)}</td><td>{os.date(s.due_date)}</td></tr>)}</tbody></table></div>
          {preview.warnings.length
            ? <div className="info-note"><strong>Review before saving</strong><ul>{preview.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul><p>Add a reason above, then preview again.</p></div>
            : <p className="hint">No scheduling warnings found.</p>}
        </>}</div>
        <FormError />
      </div>
      <div className="form-footer">
        <button className="button" type="submit">Preview schedule</button>
        <Btn action="delivery-plan-confirm" cls="button primary" disabled={!preview} onClick={confirm}>Save reviewed plan</Btn>
      </div>
    </Form>
  );
}

// ---- completion & evidence ----------------------------------------------------------------
export function openEvidenceEditor(os, r) {
  os.openDialog('Complete delivery', () => <EvidenceEditor r={r} />, true);
}

function EvidenceEditor({ r }) {
  const os = useOS(), p = r.data.delivery || {}, ev = p.evidence || {};
  const [shot, setShot] = useState({ id: ev.screenshot || '', label: ev.screenshot ? 'Saved screenshot #' + ev.screenshot : '' });
  const busy = useRef(false);
  async function uploadShot(e) {
    if (busy.current) return;
    const el = e.currentTarget, f = el.closest('form'), file = f.querySelector('[name="screenshot_file"]').files[0];
    if (!file) { os.toast('Choose a screenshot first.', true); return; }
    busy.current = true; el.disabled = true;
    try {
      const fd = new FormData();
      fd.append('file', file);
      const out = await upload('delivery/' + r.id + '/evidence', fd);
      setShot({ id: out.id, label: 'Saved: ' + out.name });
    } catch (err) { os.toast(err.message, true); }
    finally { busy.current = false; el.disabled = false; }
  }
  return (
    <Form id="delivery-evidence-form" data-id={r.id} data-version={r.version} onSubmit={async f => {
      const b = values(f);
      const out = await api('delivery/' + r.id + '/action', { action: b.action, version: r.version, note: b.note || '', evidence: Object.fromEntries(Object.entries(b).filter(([k]) => k.startsWith('ev.')).map(([k, v]) => [k.slice(3), v])), report_shared: [...f.querySelectorAll('[name="share"]:checked')].map(x => x.value) });
      await afterSave(os, out);
    }}>
      <div className="form-content">
        <h3>{r.title}</h3>
        <p className="hint">Required evidence and report visibility are separate. Internal work notes stay private. Saving evidence does not complete the task.</p>
        {(p.evidence_rules || []).map(e => (
          <fieldset key={e.id}><legend>{e.label}{e.required ? ' · required to complete' : ''}</legend>
            {e.id === 'screenshot' ? <>
              <input type="hidden" name="ev.screenshot" value={shot.id} readOnly />
              <label>Screenshot (JPEG, PNG or WebP, maximum 5 MB)<input type="file" name="screenshot_file" accept="image/png,image/jpeg,image/webp" /></label>
              <Btn action="delivery-upload" data-id={r.id} onClick={uploadShot}>Upload screenshot</Btn>
              <span id="upload-result" className="hint">{shot.label}</span>
            </> : ['completion_note', 'activities'].includes(e.id)
              ? <Area label={e.label} name={'ev.' + e.id} value={ev[e.id] || ''} />
              : <Input label={e.label} name={'ev.' + e.id} value={ev[e.id] || ''} type={e.id === 'actual_date' ? 'date' : 'url'} />}
            {e.report
              ? <label className="check-label"><input type="checkbox" name="share" value={e.id} defaultChecked={(p.report_shared || []).includes(e.id)} /> Include this evidence in the client report</label>
              : <p className="hint">Internal only by workflow setting.</p>}
          </fieldset>
        ))}
        {os.S.permissions.manage ? <Area label="Evidence exception reason (only if required proof is missing)" name="note" /> : <p className="hint">Missing required evidence needs a manager’s recorded exception.</p>}
        <p className="hint">An evidence exception never bypasses required client approval.</p>
        <Select label="Action" name="action" options={[['evidence', 'Save evidence only'], ['complete', 'Complete delivery']]} />
        <FormError />
      </div>
      <div className="form-footer"><button type="submit" className="button primary">Save</button></div>
    </Form>
  );
}

// ---- step actions -------------------------------------------------------------------------
const STEP_TITLES = { start: 'Start my part', finish_step: 'Complete my part', return_step: 'Return for correction', block: 'Waiting for input', unblock: 'Resolve blocker', release: 'Release to team', time: 'Log my step time' };

export function openStepForm(os, r, a, step) {
  os.openDialog(STEP_TITLES[a], () => <StepForm r={r} a={a} step={step} />);
}

function StepForm({ r, a, step }) {
  const os = useOS();
  const required = ['finish_step', 'return_step', 'block', 'unblock'].includes(a);
  return (
    <Form id="delivery-action-form" data-id={r.id} data-version={r.version} data-delivery-action={a} data-step={step || ''} onSubmit={async f => {
      let path = 'delivery/' + r.id + '/action', b = { ...values(f), version: r.version, action: a, step_id: step };
      if (a === 'time') { path = 'time'; b.task_id = r.id; b.minutes = +b.minutes; }
      const out = await api(path, b);
      await afterSave(os, out);
    }}>
      <div className="form-content">
        <h3>{r.title}</h3>
        {a === 'time' && <><Input label="Work date" name="work_date" value={os.today()} type="date" required /><Input label="Minutes" name="minutes" value={30} type="number" min="1" max="1440" required /></>}
        {a === 'block' && <><Input label="Waiting on (person, client or department)" name="waiting_on" value="" required /><Input label="Follow-up date" name="follow_up" value={os.today()} type="date" required /></>}
        <Area label={a === 'finish_step' ? 'Handover note / output link' : a === 'return_step' ? 'Correction needed' : 'Note'} name="note" required={required} />
        {a === 'release' && <p className="hint">Ready production steps appear in each person’s My work. No email is sent.</p>}
        <FormError />
      </div>
      <div className="form-footer"><button type="submit" className="button primary">Confirm</button></div>
    </Form>
  );
}

// ---- working calendar ---------------------------------------------------------------------
let leaveKey = 0;

function LeaveRow({ l, onRemove }) {
  const os = useOS();
  return (
    <div className="leave-row form-grid">
      <Select label="Person" name="user_id" options={staffOf(os.S)} value={l.user_id || 0} />
      <Input label="From" name="from" value={l.from || ''} type="date" required />
      <Input label="To" name="to" value={l.to || ''} type="date" required />
      <Btn action="delivery-row-remove" cls="text-button" onClick={onRemove}>Remove</Btn>
    </div>
  );
}

export function openCalendarEditor(os) { os.openDialog('Working calendar', () => <CalendarEditor />, true); }

function CalendarEditor() {
  const os = useOS(), c = cfgOf(os.S);
  const [leave, setLeave] = useState(() => c.leave.map(l => ({ key: ++leaveKey, l })));
  return (
    <Form id="delivery-calendar-form" onSubmit={async f => {
      const b = { ...c, working_days: [...f.querySelectorAll('[name="day"]:checked')].map(x => +x.value), saturdays_off: [...f.querySelectorAll('[name="saturday"]:checked')].map(x => +x.value), holidays: values(f).holidays.split(/\s+/).filter(Boolean), leave: [...f.querySelectorAll('.leave-row')].map(row => Object.fromEntries([...row.querySelectorAll('input,select')].map(x => [x.name, x.name === 'user_id' ? +x.value : x.value]))) };
      const out = await api('delivery/config', b);
      await afterSave(os, out);
    }}>
      <div className="form-content">
        <p className="hint">Calendar changes flag existing plans for review. They never silently move a publication date.</p>
        <fieldset><legend>Working days</legend>{['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((l, i) => <label className="check-label" key={l}><input name="day" type="checkbox" value={i + 1} defaultChecked={c.working_days.includes(i + 1)} /> {l}</label>)}</fieldset>
        <fieldset><legend>Saturdays off each month</legend>{[1, 2, 3, 4, 5].map(i => <label className="check-label" key={i}><input name="saturday" type="checkbox" value={i} defaultChecked={c.saturdays_off.includes(i)} /> Saturday {i}</label>)}</fieldset>
        <Area label="Holiday dates (YYYY-MM-DD, one per line)" name="holidays" value={c.holidays.join('\n')} />
        <h3>Team leave / unavailability</h3>
        <div id="leave-rows">{leave.map(row => <LeaveRow key={row.key} l={row.l} onRemove={() => setLeave(rows => rows.filter(x => x.key !== row.key))} />)}</div>
        <Btn action="delivery-leave-add" onClick={() => setLeave(rows => [...rows, { key: ++leaveKey, l: {} }])}>+ Add leave</Btn>
        <FormError />
      </div>
      <div className="form-footer"><button className="button primary" type="submit">Save calendar</button></div>
    </Form>
  );
}

// ---- delivery workflow templates ----------------------------------------------------------
let stepKey = 0;
const EVIDENCE = ['published_url', 'output_url', 'screenshot', 'actual_date', 'completion_note', 'activities'];

function TemplateStep({ s, onRemove }) {
  return (
    <fieldset className="delivery-template-step" data-step-id={s.id}><legend>Step {s.id}</legend>
      <div className="form-grid">
        <Input label="Step name" name="label" value={s.label} required />
        <Input label="Department" name="department" value={s.department || ''} />
        <Select label="Step kind" name="kind" options={[['work', 'Production'], ['internal_review', 'Internal approval'], ['client_review', 'Client approval'], ['finish', 'Publish / deliver']]} value={s.kind} />
        <Input label="Working days" name="days" value={s.days} type="number" min="1" max="30" required />
      </div>
      <Input label="Depends on earlier step IDs (comma separated; blank = independent)" name="depends" value={(s.depends || []).join(', ')} />
      <Btn action="delivery-row-remove" cls="text-button" onClick={onRemove}>Remove step</Btn>
    </fieldset>
  );
}

export function openDeliveryTemplateEditor(os, t = null) { os.openDialog('Delivery workflow', () => <DeliveryTemplateEditor t={t} />, true); }

function DeliveryTemplateEditor({ t: given }) {
  const os = useOS(), c = cfgOf(os.S);
  const [t] = useState(() => given || { id: 'flow_' + Date.now(), title: '', types: [], client_approval: true, steps: [{ id: 'work', label: 'Complete work', kind: 'work', days: 1, depends: [] }, { id: 'review', label: 'Internal review', kind: 'internal_review', days: 1, depends: ['work'] }, { id: 'client', label: 'Client review', kind: 'client_review', days: 1, depends: ['review'] }, { id: 'finish', label: 'Publish / deliver', kind: 'finish', days: 1, depends: ['client'] }], evidence: [] });
  const [steps, setSteps] = useState(() => t.steps.map(s => ({ key: ++stepKey, s })));
  function addStep() {
    const row = { key: ++stepKey, s: { id: 'step_' + Date.now(), label: 'Production', kind: 'work', days: 1, depends: [] } };
    setSteps(rows => {
      const kinds = [...document.querySelectorAll('#delivery-template-steps [name="kind"]')].map(x => x.value);
      const at = kinds.indexOf('internal_review');
      if (at < 0) return [...rows, row];
      return [...rows.slice(0, at), row, ...rows.slice(at)];
    });
  }
  return (
    <Form id="delivery-template-form" data-template={t.id} onSubmit={async f => {
      const b = values(f);
      const tpl = { id: t.id, title: b.title, types: b.types.split('\n').map(x => x.trim()).filter(Boolean), client_approval: b.client_approval === 'true', steps: [...f.querySelectorAll('.delivery-template-step')].map(row => { const v = Object.fromEntries([...row.querySelectorAll('input,select')].map(x => [x.name, x.value])); return { ...v, id: row.dataset.stepId, days: +v.days, depends: v.depends.split(',').map(x => x.trim()).filter(Boolean) }; }), evidence: [...f.querySelectorAll('[data-evidence-rule]')].filter(row => row.querySelector('[name="enabled"]').checked).map(row => ({ id: row.dataset.evidenceRule, label: row.dataset.evidenceRule.replaceAll('_', ' '), required: row.querySelector('[name="required"]').checked, report: row.querySelector('[name="report"]').checked })) };
      const out = await api('delivery/config', { ...c, templates: [...c.templates.filter(x => x.id !== tpl.id), tpl] });
      await afterSave(os, out);
    }}>
      <div className="form-content">
        <Input label="Workflow name" name="title" value={t.title} required />
        <Area label="Deliverable types (one per line)" name="types" value={t.types.join('\n')} />
        <Select label="Client signoff" name="client_approval" options={[[true, 'Required before completion'], [false, 'Internal approval is sufficient']]} value={t.client_approval} />
        <p className="hint">Changes apply to future plans. Released work retains its original approval and evidence requirements.</p>
        <h3>Steps and typical working days</h3>
        <div id="delivery-template-steps">{steps.map(row => <TemplateStep key={row.key} s={row.s} onRemove={() => setSteps(rows => rows.filter(x => x.key !== row.key))} />)}</div>
        <Btn action="delivery-template-step" onClick={addStep}>+ Add production step</Btn>
        <h3>Completion evidence</h3>
        {EVIDENCE.map(k => {
          const e = t.evidence.find(x => x.id === k);
          return (
            <fieldset data-evidence-rule={k} key={k}><legend>{k.replaceAll('_', ' ')}</legend>
              <label className="check-label"><input name="enabled" type="checkbox" defaultChecked={!!e} /> Collect this field</label>
              <label className="check-label"><input name="required" type="checkbox" defaultChecked={!!e?.required} /> Required to complete</label>
              <label className="check-label"><input name="report" type="checkbox" defaultChecked={!!e?.report} /> Allow inclusion in client report</label>
            </fieldset>
          );
        })}
        <FormError />
      </div>
      <div className="form-footer"><button className="button primary" type="submit">Save workflow</button></div>
    </Form>
  );
}

// ---- monthly slots ------------------------------------------------------------------------
export function openGenerate(os) { os.openDialog('Prepare monthly work', () => <GenerateForm />); }

function GenerateForm() {
  const os = useOS();
  return (
    <Form id="delivery-generate-form" onSubmit={async f => {
      const out = await api('delivery/generate', values(f));
      await afterSave(os, out);
    }}>
      <div className="form-content">
        <Input label="Service month" name="month" value={os.persist.deliveryMonth || os.today().slice(0, 7)} type="month" required />
        <Select label="WPD / retainer" name="project_id" options={[[0, 'All active retainers'], ...os.records('project').filter(r => r.status === 'active' && r.data.kind === 'retainer').map(r => [r.id, os.clientName(r.client_id) + ' · ' + r.title])]} value={0} />
        <p className="hint">Creates unplanned commitment slots once. Existing tasks, carryovers and dates are preserved. Paused clients and unapproved plans are skipped.</p>
        <FormError />
      </div>
      <div className="form-footer"><button className="button primary" type="submit">Prepare slots</button></div>
    </Form>
  );
}
