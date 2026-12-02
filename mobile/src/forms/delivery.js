// Delivery sheets: plan dates & people, completion evidence, step actions, delivery
// workflow templates and monthly slot generation.
import { useState } from 'react';
import { Image, View } from 'react-native';
import { useOS } from '../lib/os';
import { api, upload } from '../lib/api';
import { closeSheet } from '../lib/nav';
import { pickImage } from '../lib/device';
import { title } from '../lib/format';
import { EVIDENCE_KINDS, cfgOf, staffOf } from '../lib/logic';
import { Btn, Card, H2, Hint, IconBtn, Li, Row, Small, T } from '../ui/kit';
import { Check, Field, FormError, Group, Select, Sheet, Two, useSubmit } from '../ui/form';
import { Disclosure } from '../ui/parts';
import { C } from '../ui/theme';

const done = async (os, out, message) => {
  await os.refresh();
  os.toast(message || (out?.created !== undefined ? out.created + ' unplanned slots prepared.' : 'Saved successfully.'));
  closeSheet();
};

function pickTemplate(cfg, r, id) {
  const p = r.data.delivery || {};
  return cfg.templates.find(x => x.id === (id || p.template_id)) || cfg.templates.find(x => x.types.includes(r.data.deliverable)) || cfg.templates.find(x => x.id === 'simple') || cfg.templates[0];
}

export function PlanForm({ id }) {
  const os = useOS(), S = os.S, cfg = cfgOf(S);
  const r = os.record(id);
  const p = r?.data.delivery || {};
  const [tid, setTid] = useState(() => (r ? pickTemplate(cfg, r)?.id : ''));
  const t = r && pickTemplate(cfg, r, tid);
  const stepsFor = tpl => Object.fromEntries((p.released_at ? p.steps : tpl?.steps || []).map(s => {
    const old = p.steps?.find(x => x.id === s.id) || {};
    return [s.id, { user_id: old.user_id || 0, days: String(old.days || s.days), estimate_minutes: String(old.estimate_minutes ?? 60), due_date: '' }];
  }));
  const [f, setF] = useState(() => ({ title: r?.title || '', brief: r?.data.description ?? '', owner_id: r?.assigned_to || 0, target_date: p.target_date || r?.due_date || '', reason: '' }));
  const [steps, setSteps] = useState(() => stepsFor(t));
  const [preview, setPreview] = useState(null);
  const [draft, setDraft] = useState(null);
  const touch = () => setPreview(null);
  const set = k => v => { touch(); setF(x => ({ ...x, [k]: v })); };
  const setStep = (sid, k) => v => { touch(); setSteps(x => ({ ...x, [sid]: { ...x[sid], [k]: v } })); };
  const previewRun = useSubmit(async () => {
    const body = { ...f, template_id: t.id, version: r.version, steps };
    setDraft(body);
    setPreview(await api('delivery/' + r.id + '/plan', body));
  });
  const confirmRun = useSubmit(async () => {
    if (!draft || !preview) throw Error('Preview this schedule first.');
    await api('delivery/' + r.id + '/plan', { ...draft, confirm: true, preview_hash: preview.preview_hash });
    await os.refresh();
    os.toast('Plan saved. Release it when ready.');
    closeSheet();
  });
  if (!r) return <Sheet title="Plan dates & people"><Small>This deliverable is no longer available.</Small></Sheet>;
  if (!t) return <Sheet title="Plan dates & people"><Small>Configure delivery workflows in Settings first.</Small></Sheet>;
  const staff = staffOf(S);
  const list = p.released_at ? p.steps : t.steps;
  return (
    <Sheet title="Plan dates & people" footer={<>
      <Btn label="Preview" busy={previewRun.busy} onPress={previewRun.run} />
      <Btn variant="primary" label="Save reviewed plan" disabled={!preview} busy={confirmRun.busy} style={{ flex: 1 }} onPress={confirmRun.run} />
    </>}>
      <Hint style={{ marginTop: 0 }}>Choose the final delivery date. Preview shows suggested working dates and conflicts. Review-step assignees coordinate follow-ups; actual approvers come from Approval flows and the client portal.</Hint>
      <Field label="Task / topic" required value={f.title} onChange={set('title')} />
      <Field label="Brief for the team" multiline value={f.brief} onChange={set('brief')} />
      <Two>
        <Select label="Accountable owner" required value={f.owner_id} onChange={set('owner_id')} options={staff} />
        <Field label="Delivery date" type="date" required value={f.target_date} onChange={set('target_date')} />
      </Two>
      <Select label="Delivery workflow" disabled={!!p.released_at} value={t.id} onChange={v => { touch(); setTid(v); setSteps(stepsFor(pickTemplate(cfg, r, v))); }} options={cfg.templates.map(x => [x.id, x.title])} />
      {list.map(s => {
        const v = steps[s.id] || {};
        return (
          <Group key={s.id} title={s.label}>
            <Two>
              <Select label="Person" value={v.user_id} onChange={setStep(s.id, 'user_id')} options={staff} />
              <Field label="Working days" type="int" required value={v.days} onChange={setStep(s.id, 'days')} />
            </Two>
            <Disclosure label="Effort & deadline override">
              <View style={{ gap: 12 }}>
                <Field label="Estimated minutes" type="int" value={v.estimate_minutes} onChange={setStep(s.id, 'estimate_minutes')} />
                <Field label="Override deadline (optional)" type="date" value={v.due_date} onChange={setStep(s.id, 'due_date')} />
              </View>
            </Disclosure>
          </Group>
        );
      })}
      <Field label="Reason for urgent plan / date changes" multiline rows={3} value={f.reason} onChange={set('reason')} />
      {preview && (
        <View style={{ gap: 10 }}>
          <H2>Review the suggested schedule</H2>
          <Small>Delivery target: {os.date(preview.plan.target_date)}{preview.old_target ? ' · Previous target ' + os.date(preview.old_target) : ''}</Small>
          <Card>{preview.plan.steps.map((s, i) => <Li key={s.id} first={i === 0} chev={false} main={s.label} sub={`${os.person(s.user_id)} · ${os.date(s.start_date)} → ${os.date(s.due_date)}`} />)}</Card>
          {preview.warnings.length
            ? <Card highlight style={{ padding: 14, gap: 4 }}><T w={600}>Review before saving</T>{preview.warnings.map((w, i) => <T key={i} size={13} color={C.highlightText}>• {w}</T>)}<Small style={{ marginTop: 4 }}>Add a reason above, then preview again.</Small></Card>
            : <Hint>No scheduling warnings found.</Hint>}
        </View>
      )}
      <FormError error={previewRun.error || confirmRun.error} />
    </Sheet>
  );
}

export function EvidenceForm({ id }) {
  const os = useOS();
  const r = os.record(id);
  const p = r?.data.delivery || {}, ev = p.evidence || {};
  const [vals, setVals] = useState(() => Object.fromEntries((p.evidence_rules || []).map(e => [e.id, ev[e.id] || ''])));
  const [share, setShare] = useState(() => p.report_shared || []);
  const [shot, setShot] = useState(() => ({ label: ev.screenshot ? 'Saved screenshot #' + ev.screenshot : '', uri: '' }));
  const [note, setNote] = useState('');
  const [action, setAction] = useState('evidence');
  const shotRun = useSubmit(async () => {
    const asset = await pickImage();
    if (!asset) return;
    const out = await upload('delivery/' + r.id + '/evidence', 'file', asset);
    setVals(v => ({ ...v, screenshot: String(out.id) }));
    setShot({ label: 'Saved: ' + out.name, uri: asset.uri });
  });
  const save = useSubmit(async () => {
    const out = await api('delivery/' + r.id + '/action', { action, version: r.version, note, evidence: vals, report_shared: share });
    await done(os, out);
  });
  if (!r) return <Sheet title="Complete delivery"><Small>This deliverable is no longer available.</Small></Sheet>;
  return (
    <Sheet title="Complete delivery" footer={<Btn variant="primary" label={action === 'complete' ? 'Complete delivery' : 'Save evidence'} busy={save.busy} style={{ flex: 1 }} onPress={save.run} />}>
      <H2>{r.title}</H2>
      <Hint style={{ marginTop: 0 }}>Required evidence and report visibility are separate. Internal work notes stay private. Saving evidence does not complete the task.</Hint>
      {(p.evidence_rules || []).map(e => (
        <Group key={e.id} title={title(e.label) + (e.required ? ' · required to complete' : '')}>
          {e.id === 'screenshot' ? (
            <View style={{ gap: 10 }}>
              {!!shot.uri && <Image source={{ uri: shot.uri }} style={{ width: '100%', height: 180, borderRadius: 10, backgroundColor: '#f7f8fa' }} resizeMode="contain" accessibilityLabel="Selected screenshot" />}
              <Btn icon="camera" label={vals.screenshot ? 'Replace screenshot' : 'Add screenshot'} busy={shotRun.busy} onPress={shotRun.run} />
              <Small>JPEG, PNG or WebP, maximum 5 MB. {shot.label}</Small>
              <FormError error={shotRun.error} />
            </View>
          ) : ['completion_note', 'activities'].includes(e.id)
            ? <Field label={title(e.label)} multiline value={vals[e.id]} onChange={v => setVals(x => ({ ...x, [e.id]: v }))} />
            : <Field label={title(e.label)} type={e.id === 'actual_date' ? 'date' : 'url'} value={vals[e.id]} onChange={v => setVals(x => ({ ...x, [e.id]: v }))} />}
          {e.report
            ? <Check label="Include this evidence in the client report" value={share.includes(e.id)} onChange={on => setShare(s => (on ? [...s, e.id] : s.filter(x => x !== e.id)))} />
            : <Small>Internal only by workflow setting.</Small>}
        </Group>
      ))}
      {os.S.permissions.manage
        ? <Field label="Evidence exception reason (only if required proof is missing)" multiline rows={3} value={note} onChange={setNote} />
        : <Hint>Missing required evidence needs a manager’s recorded exception.</Hint>}
      <Hint>An evidence exception never bypasses required client approval.</Hint>
      <Select label="Action" value={action} onChange={setAction} options={[['evidence', 'Save evidence only'], ['complete', 'Complete delivery']]} />
      <FormError error={save.error} />
    </Sheet>
  );
}

const STEP_TITLES = { start: 'Start my part', finish_step: 'Complete my part', return_step: 'Return for correction', block: 'Waiting for input', unblock: 'Resolve blocker', release: 'Release to team', time: 'Log my step time' };

export function StepForm({ id, a, step }) {
  const os = useOS();
  const r = os.record(id);
  const required = ['finish_step', 'return_step', 'block', 'unblock'].includes(a);
  const [f, setF] = useState({ note: '', work_date: os.today(), minutes: '30', waiting_on: '', follow_up: os.today() });
  const set = k => v => setF(x => ({ ...x, [k]: v }));
  const save = useSubmit(async () => {
    if (required && !f.note.trim()) throw Error('Add a note first.');
    let path = 'delivery/' + r.id + '/action', body = { version: r.version, action: a, step_id: step || undefined, note: f.note };
    if (a === 'block') Object.assign(body, { waiting_on: f.waiting_on, follow_up: f.follow_up });
    if (a === 'time') { path = 'time'; body = { ...body, task_id: r.id, work_date: f.work_date, minutes: +f.minutes }; }
    const out = await api(path, body);
    await done(os, out);
  });
  if (!r) return <Sheet title={STEP_TITLES[a]}><Small>This deliverable is no longer available.</Small></Sheet>;
  const s = r.data.delivery?.steps?.find(x => x.id === step);
  return (
    <Sheet title={STEP_TITLES[a] || 'Update'} footer={<Btn variant="primary" label="Confirm" busy={save.busy} style={{ flex: 1 }} onPress={save.run} />}>
      <Card style={{ padding: 14 }}>
        <T w={600}>{r.title}</T>
        {s && <Small>{s.label} · {os.person(s.user_id)} · due {os.date(s.due_date)}</Small>}
      </Card>
      {a === 'time' && <Two><Field label="Work date" type="date" required value={f.work_date} onChange={set('work_date')} /><Field label="Minutes" type="int" required value={f.minutes} onChange={set('minutes')} /></Two>}
      {a === 'block' && <>
        <Field label="Waiting on (person, client or department)" required value={f.waiting_on} onChange={set('waiting_on')} />
        <Field label="Follow-up date" type="date" required value={f.follow_up} onChange={set('follow_up')} />
      </>}
      <Field label={a === 'finish_step' ? 'Handover note / output link' : a === 'return_step' ? 'Correction needed' : 'Note'} required={required} multiline rows={4} value={f.note} onChange={set('note')} />
      {a === 'release' && <Hint>Ready production steps appear in each person’s My work. No email is sent.</Hint>}
      <FormError error={save.error} />
    </Sheet>
  );
}

let stepKey = 0;
const KINDS = [['work', 'Production'], ['internal_review', 'Internal approval'], ['client_review', 'Client approval'], ['finish', 'Publish / deliver']];

export function DeliveryTemplateForm({ tid }) {
  const os = useOS(), c = cfgOf(os.S);
  const [t] = useState(() => c.templates.find(x => x.id === tid) || { id: 'flow_' + Date.now(), title: '', types: [], client_approval: true, steps: [{ id: 'work', label: 'Complete work', kind: 'work', days: 1, depends: [] }, { id: 'review', label: 'Internal review', kind: 'internal_review', days: 1, depends: ['work'] }, { id: 'client', label: 'Client review', kind: 'client_review', days: 1, depends: ['review'] }, { id: 'finish', label: 'Publish / deliver', kind: 'finish', days: 1, depends: ['client'] }], evidence: [] });
  const [f, setF] = useState({ title: t.title, types: t.types.join('\n'), client_approval: t.client_approval });
  const [steps, setSteps] = useState(() => t.steps.map(s => ({ key: ++stepKey, ...s, days: String(s.days), depends: (s.depends || []).join(', '), department: s.department || '' })));
  const [rules, setRules] = useState(() => Object.fromEntries(EVIDENCE_KINDS.map(k => { const e = t.evidence.find(x => x.id === k); return [k, { enabled: !!e, required: !!e?.required, report: !!e?.report }]; })));
  const set = k => v => setF(x => ({ ...x, [k]: v }));
  const upStep = (key, k) => v => setSteps(rows => rows.map(x => x.key === key ? { ...x, [k]: v } : x));
  const addStep = () => setSteps(rows => {
    const row = { key: ++stepKey, id: 'step_' + Date.now(), label: 'Production', kind: 'work', days: '1', depends: '', department: '' };
    const at = rows.findIndex(x => x.kind === 'internal_review');
    return at < 0 ? [...rows, row] : [...rows.slice(0, at), row, ...rows.slice(at)];
  });
  const save = useSubmit(async () => {
    const tpl = {
      id: t.id, title: f.title, types: f.types.split('\n').map(x => x.trim()).filter(Boolean), client_approval: !!f.client_approval,
      steps: steps.map(({ key, ...s }) => ({ ...s, days: +s.days, depends: s.depends.split(',').map(x => x.trim()).filter(Boolean) })),
      evidence: EVIDENCE_KINDS.filter(k => rules[k].enabled).map(k => ({ id: k, label: k.replaceAll('_', ' '), required: rules[k].required, report: rules[k].report })),
    };
    const out = await api('delivery/config', { ...c, templates: [...c.templates.filter(x => x.id !== tpl.id), tpl] });
    await done(os, out);
  });
  return (
    <Sheet title="Delivery workflow" footer={<Btn variant="primary" label="Save workflow" busy={save.busy} style={{ flex: 1 }} onPress={save.run} />}>
      <Field label="Workflow name" required value={f.title} onChange={set('title')} />
      <Field label="Deliverable types (one per line)" multiline rows={3} value={f.types} onChange={set('types')} />
      <Select label="Client signoff" value={f.client_approval} onChange={set('client_approval')} options={[[true, 'Required before completion'], [false, 'Internal approval is sufficient']]} />
      <Hint>Changes apply to future plans. Released work retains its original approval and evidence requirements.</Hint>
      <H2 size={15}>Steps and typical working days</H2>
      {steps.map(s => (
        <Group key={s.key} title={`Step ${s.id}`}>
          <Field label="Step name" required value={s.label} onChange={upStep(s.key, 'label')} />
          <Two>
            <Field label="Department" value={s.department} onChange={upStep(s.key, 'department')} />
            <Field label="Working days" type="int" required value={s.days} onChange={upStep(s.key, 'days')} />
          </Two>
          <Select label="Step kind" value={s.kind} onChange={upStep(s.key, 'kind')} options={KINDS} />
          <Field label="Depends on earlier step IDs (comma separated; blank = independent)" value={s.depends} onChange={upStep(s.key, 'depends')} />
          <Row style={{ justifyContent: 'flex-end' }}><IconBtn name="x" label="Remove step" plain onPress={() => setSteps(rows => rows.filter(x => x.key !== s.key))} /></Row>
        </Group>
      ))}
      <Btn label="+ Add production step" onPress={addStep} />
      <H2 size={15}>Completion evidence</H2>
      {EVIDENCE_KINDS.map(k => (
        <Group key={k} title={title(k.replaceAll('_', ' '))}>
          <Check label="Collect this field" value={rules[k].enabled} onChange={v => setRules(x => ({ ...x, [k]: { ...x[k], enabled: v } }))} />
          <Check label="Required to complete" value={rules[k].required} onChange={v => setRules(x => ({ ...x, [k]: { ...x[k], required: v } }))} />
          <Check label="Allow inclusion in client report" value={rules[k].report} onChange={v => setRules(x => ({ ...x, [k]: { ...x[k], report: v } }))} />
        </Group>
      ))}
      <FormError error={save.error} />
    </Sheet>
  );
}

export function GenerateForm({ month }) {
  const os = useOS();
  const [f, setF] = useState({ month: month || os.today().slice(0, 7), project_id: 0 });
  const save = useSubmit(async () => { const out = await api('delivery/generate', f); await done(os, out); });
  return (
    <Sheet title="Prepare monthly work" footer={<Btn variant="primary" label="Prepare slots" busy={save.busy} style={{ flex: 1 }} onPress={save.run} />}>
      <Field label="Service month" type="month" required value={f.month} onChange={v => setF(x => ({ ...x, month: v }))} />
      <Select label="WPD / retainer" value={f.project_id} onChange={v => setF(x => ({ ...x, project_id: v }))} options={[[0, 'All active retainers'], ...os.records('project').filter(r => r.status === 'active' && r.data.kind === 'retainer').map(r => [r.id, os.clientName(r.client_id) + ' · ' + r.title])]} />
      <Hint>Creates unplanned commitment slots once. Existing tasks, carryovers and dates are preserved. Paused clients and unapproved plans are skipped.</Hint>
      <FormError error={save.error} />
    </Sheet>
  );
}
