// Sheets for the quick actions: salary (HR), upload document, review document (HR), idea, poll (HR), holiday (HR).
import { useState } from 'react';
import { Platform, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useOS } from '../lib/os';
import { api, getServer, uploadForm } from '../lib/api';
import { openLink, pickImage } from '../lib/device';
import { closeSheet } from '../lib/nav';
import { Btn, Card, Hint, Small, T } from '../ui/kit';
import { Check, Field, FormError, Select, Sheet, Two, useSubmit } from '../ui/form';
import { Icon } from '../ui/Icon';
import { C } from '../ui/theme';

const done = async (os, msg) => { await os.refresh(); closeSheet(); os.toast(msg); };

export function SalaryForm({ r }) {
  const os = useOS();
  const s = r?.salary || {};
  const [f, setF] = useState({ basic: String(s.basic ?? ''), hra: String(s.hra ?? ''), special: String(s.special ?? ''), pf_percent: String(s.pf_percent ?? 12), professional_tax: String(s.professional_tax ?? 200), tds: String(s.tds ?? 0) });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const save = useSubmit(async () => {
    await api('hr/salary', { employee_id: r.employee_id, ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, +v || 0])) });
    await done(os, 'Salary saved. Generate drafts to update payslips.');
  });
  if (!r) return <Sheet title="Salary"><Small>Open this from Payroll.</Small></Sheet>;
  return (
    <Sheet title={'Salary · ' + r.name} footer={<><Btn label="Cancel" onPress={() => closeSheet()} /><Btn variant="primary" label="Save salary" busy={save.busy} style={{ flex: 1 }} onPress={save.run} /></>}>
      <Small>Monthly amounts in rupees. Loss-of-pay days come from approved LOP leave.</Small>
      <Two><Field label="Basic" type="number" value={f.basic} onChange={set('basic')} /><Field label="House rent allowance" type="number" value={f.hra} onChange={set('hra')} /></Two>
      <Two><Field label="Special allowance" type="number" value={f.special} onChange={set('special')} /><Field label="PF (% of basic)" type="number" value={f.pf_percent} onChange={set('pf_percent')} /></Two>
      <Two><Field label="Professional tax" type="number" value={f.professional_tax} onChange={set('professional_tax')} /><Field label="Income tax (TDS)" type="number" value={f.tds} onChange={set('tds')} /></Two>
      <FormError error={save.error} />
    </Sheet>
  );
}

export function UploadDocForm({ id, title: fixed }) {
  const os = useOS();
  const [title, setTitle] = useState(fixed || '');
  const [file, setFile] = useState(null);
  const choose = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], copyToCacheDirectory: true });
    if (!res.canceled) setFile(res.assets[0]);
  };
  const camera = async () => { const a = await pickImage(); if (a) setFile(a); };
  const save = useSubmit(async () => {
    if (!file) throw Error('Choose a file first.');
    await uploadForm('hr/documents/upload', id ? { id } : { title, category: 'personal' }, 'file', file);
    await done(os, 'Uploaded. HR will verify it.');
  });
  return (
    <Sheet title="Upload document" footer={<Btn variant="primary" full style={{ flex: 1 }} label="Upload" busy={save.busy} onPress={save.run} />}>
      {fixed ? <Small>Requested by HR: {fixed}</Small> : <Field label="Document name" required value={title} onChange={setTitle} placeholder="Aadhaar card, PAN card…" />}
      <View style={{ borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.activeLine, backgroundColor: C.peach, borderRadius: 16, padding: 20, alignItems: 'center', gap: 8 }}>
        <View style={{ width: 48, height: 48, borderRadius: 15, backgroundColor: C.paper, alignItems: 'center', justifyContent: 'center' }}><Icon name="upload" size={24} color={C.monoText} /></View>
        <T w={700}>{file ? file.name || file.fileName || 'Photo ready' : 'Take a photo or choose a file'}</T>
        <Small>PDF, JPG, PNG or WebP · up to 10 MB</Small>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>{Platform.OS !== 'web' && <Btn small label="Camera" onPress={camera} />}<Btn small label="Files" onPress={choose} /></View>
      </View>
      <Card style={{ padding: 12, flexDirection: 'row', gap: 10, alignItems: 'center' }}><Icon name="shield" size={18} color={C.calmText} /><Small style={{ flex: 1 }}>Only you and HR can see this file. HR verifies it.</Small></Card>
      <FormError error={save.error} />
    </Sheet>
  );
}

export function DocReviewForm({ doc }) {
  const os = useOS();
  const [note, setNote] = useState('');
  const act = action => async () => { await api(`hr/documents/${doc.id}/review`, { action, note }); await done(os, action === 'verify' ? 'Verified.' : 'Returned to ' + doc.employee_name + '.'); };
  const verify = useSubmit(act('verify'));
  const ret = useSubmit(act('return'));
  const open = async () => { await os.act(async () => { const d = await api(`hr/documents/${doc.id}/link`); await openLink(getServer() + d.url); }, null); };
  if (!doc) return <Sheet title="Document"><Small>Open this from Documents.</Small></Sheet>;
  return (
    <Sheet title={doc.title} footer={<><Btn label="Return" color={C.danger} busy={ret.busy} style={{ flex: 1 }} onPress={ret.run} /><Btn variant="primary" label="Mark verified" busy={verify.busy} style={{ flex: 1 }} onPress={verify.run} /></>}>
      <Small>{doc.employee_name} · uploaded {new Date(doc.updated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {doc.name}</Small>
      <Btn icon="doc" label="Open document" full onPress={open} />
      <Field label="Note (needed to return it)" multiline rows={3} value={note} onChange={setNote} />
      <FormError error={verify.error || ret.error} />
    </Sheet>
  );
}

export function IdeaForm() {
  const os = useOS();
  const [f, setF] = useState({ title: '', body: '', anonymous: false });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const save = useSubmit(async () => { await api('hr/ideas', f); await done(os, 'Idea posted.'); });
  return (
    <Sheet title="Share an idea" footer={<Btn variant="primary" full style={{ flex: 1 }} label="Post idea" busy={save.busy} onPress={save.run} />}>
      <Small>HR and the team will see it.</Small>
      <Field label="Title" required value={f.title} onChange={set('title')} />
      <Field label="Details" multiline rows={4} value={f.body} onChange={set('body')} />
      <Check label="Post anonymously" value={f.anonymous} onChange={set('anonymous')} />
      <FormError error={save.error} />
    </Sheet>
  );
}

export function PollForm() {
  const os = useOS();
  const [f, setF] = useState({ title: '', options: ['', '', ''], closes_on: '', anonymous: true });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const save = useSubmit(async () => { await api('hr/opinions', { kind: 'poll', ...f, options: f.options.filter(o => o.trim()) }); await done(os, 'Poll published.'); });
  return (
    <Sheet title="New poll" footer={<Btn variant="primary" full style={{ flex: 1 }} label="Publish poll" busy={save.busy} onPress={save.run} />}>
      <Small>Everyone gets it in Opinions. Surveys with several questions are created on the web dashboard.</Small>
      <Field label="Question" required value={f.title} onChange={set('title')} />
      {f.options.map((o, i) => <Field key={i} label={`Option ${i + 1}`} value={o} onChange={v => setF(p => ({ ...p, options: p.options.map((x, k) => (k === i ? v : x)) }))} />)}
      {f.options.length < 10 && <Btn small icon="plus" label="Add option" onPress={() => setF(p => ({ ...p, options: [...p.options, ''] }))} />}
      <Field label="Closes (YYYY-MM-DD, optional)" value={f.closes_on} onChange={set('closes_on')} placeholder="2026-12-08" />
      <Check label="Anonymous votes" value={f.anonymous} onChange={set('anonymous')} />
      <FormError error={save.error} />
    </Sheet>
  );
}

export function HolidayForm({ h }) {
  const os = useOS();
  const [f, setF] = useState({ name: h?.name || '', date: h?.date || '', kind: h?.kind || 'national' });
  const set = k => v => setF(p => ({ ...p, [k]: v }));
  const save = useSubmit(async () => { await api('hr/holidays', { ...f, id: h?.id || 0 }); await done(os, 'Holiday saved.'); });
  const del = useSubmit(async () => { await api('hr/holidays', { ...f, id: h.id, delete: true }); await done(os, 'Holiday deleted.'); });
  return (
    <Sheet title={h ? 'Edit holiday' : 'Add holiday'} footer={<>{h && <Btn label="Delete" color={C.danger} busy={del.busy} onPress={del.run} />}<Btn variant="primary" label="Save holiday" busy={save.busy} style={{ flex: 1 }} onPress={save.run} /></>}>
      <Field label="Name" required value={f.name} onChange={set('name')} />
      <Field label="Date (YYYY-MM-DD)" required value={f.date} onChange={set('date')} placeholder="2027-08-25" />
      <Select label="Type" value={f.kind} onChange={set('kind')} options={[['national', 'National'], ['company', 'Company'], ['optional', 'Optional']]} />
      <Hint>National and company holidays are days off for everyone. Optional: each person picks up to 2 a year.</Hint>
      <FormError error={save.error || del.error} />
    </Sheet>
  );
}
