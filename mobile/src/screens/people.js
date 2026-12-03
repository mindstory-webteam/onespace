// People, Time, My profile / Account and the Audit trail.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useOS } from '../lib/os';
import { api, upload } from '../lib/api';
import { openNew, openRecord, openSheet } from '../lib/nav';
import { pickImage } from '../lib/device';
import { roleNames, title } from '../lib/format';
import { Avatar, Bar, Btn, Card, Empty, Hint, IconBtn, Li, List, Loading, Page, Row, Section, Small, Stat, Stats, T, Top } from '../ui/kit';
import { Field, FormError, Select, useSubmit } from '../ui/form';
import { Disclosure, ProfileButton, ProfilePhoto } from '../ui/parts';
import { C } from '../ui/theme';

export function People() {
  const os = useOS();
  if (!os.S) return <Loading />;
  const S = os.S, month = os.today().slice(0, 7);
  const ts = S.team.filter(u => !u.roles.includes('onespace_client'));
  const clients = S.team.filter(u => u.roles.includes('onespace_client'));
  return (
    <Page onRefresh={os.refresh} header={<Bar title={S.permissions.hr ? 'Employees' : 'People'} right={(S.permissions.team || S.permissions.hr) && <IconBtn name="plus" label="Add person" onPress={() => openNew('person')} />} />}>
      <View style={{ paddingHorizontal: 20 }}><Small>Roles, assignments and recorded effort. No activity surveillance.</Small></View>
      <Section title="Team">
        <List items={ts} render={(u, first) => {
          const delivered = os.records('task').filter(r => r.assigned_to === u.id && r.status === 'published' && r.data.published_at?.startsWith(month));
          const onTime = delivered.filter(r => r.due_date && r.data.published_at <= r.due_date).length;
          const mins = S.time.filter(t => +t.user_id === u.id && t.work_date.startsWith(month)).reduce((n, t) => n + (+t.minutes), 0);
          const assigned = os.records('task').filter(r => r.assigned_to === u.id && !['approved', 'published', 'archived'].includes(r.status));
          return (
            <Li key={u.id} first={first} align="flex-start" onPress={(S.permissions.team || S.permissions.hr) && !u.owner && u.id !== S.user.id ? () => openSheet('person', { id: u.id }) : undefined}
              left={<Avatar name={u.name} size={36} />} main={u.name} sub={`${u.owner ? 'Main Admin' : roleNames[u.roles.find(r => r !== 'onespace_finance' && roleNames[r])] || roleNames.onespace_finance}${u.team ? ' · ' + u.team : ''}${u.reports_to ? ' · reports to ' + os.person(u.reports_to) : ''}`}>
              <Row style={{ marginTop: 8, flexWrap: 'wrap', columnGap: 14, rowGap: 4 }}>
                <Small><T w={600} size={12}>{assigned.length}</T> open tasks</Small>
                <Small><T w={600} size={12}>{(mins / 60).toFixed(1)} h</T> this month</Small>
                <Small><T w={600} size={12}>{delivered.length} / {onTime}</T> delivered / on time</Small>
                <Small><T w={600} size={12}>{u.capacity} h</T> daily</Small>
              </Row>
            </Li>
          );
        }} />
      </Section>
      <Section title="Client portal access">
        <Small style={{ marginTop: -6, marginBottom: 10 }}>Each portal account is linked to one client.</Small>
        <List items={clients} empty={<Empty text="No client accounts yet" sub="Add a person with the Client role and choose their client." />}
          render={(u, first) => <Li key={u.id} first={first} onPress={(S.permissions.team || S.permissions.hr) && !u.owner && u.id !== S.user.id ? () => openSheet('person', { id: u.id }) : undefined}
            left={<Avatar name={u.name} size={36} />} main={u.name} sub={`${os.clientName(u.client_id)} · ${u.verified ? 'Email verified' : 'Awaiting first OTP verification'}`} />} />
      </Section>
    </Page>
  );
}

export function Time() {
  const os = useOS();
  if (!os.S) return <Loading />;
  const S = os.S;
  const mins = S.time.reduce((n, t) => n + (+t.minutes), 0);
  const mineToday = S.time.filter(t => +t.user_id === S.user.id && t.work_date === os.today()).reduce((n, t) => n + (+t.minutes), 0);
  return (
    <Page onRefresh={os.refresh} header={<Bar title="Time" right={<IconBtn name="plus" label="Log time" onPress={() => openNew('time')} />} />}
      footer={<Btn variant="primary" label="+ Log time" style={{ flex: 1 }} onPress={() => openNew('time')} />}>
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}><Small>Track effort against actual deliverables.</Small></View>
      <Stats cols={3}>
        <Stat compact label="Recorded" value={`${(mins / 60).toFixed(1)} h`} />
        <Stat compact label="Mine today" value={`${(mineToday / 60).toFixed(1)} h`} />
        <Stat compact label="Timer" value={S.timer ? 'Running' : 'Ready'} warn={!!S.timer} />
      </Stats>
      {S.timer && (
        <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
          <Card style={{ padding: 14, gap: 10 }}>
            <Small>Timer running on</Small>
            <Pressable onPress={() => openRecord(S.timer.task_id)}><T w={600} color={C.activeText}>{os.record(S.timer.task_id)?.title || 'Task timer'} ↗</T></Pressable>
            <Row>
              <Btn variant="primary" label="Stop & save" style={{ flex: 1 }} onPress={() => os.act(() => api('timer', { action: 'stop' }), 'Time saved.')} />
              <Btn label="Discard" style={{ flex: 1 }} onPress={() => os.act(() => api('timer', { action: 'discard' }), 'Timer discarded.')} />
            </Row>
          </Card>
        </View>
      )}
      {!S.timer && <View style={{ paddingHorizontal: 20 }}><Hint>Start a timer from any assigned deliverable.</Hint></View>}
      <Section title="Time entries">
        <List items={S.time} empty={<Empty text="Time well understood" sub="Start a timer from a task or log time manually." />}
          render={(t, first) => (
            <Li key={t.id} first={first} chev={false} main={os.record(t.task_id)?.title || 'Unavailable task'} sub={`${os.date(t.work_date)} · ${os.person(t.user_id)}${t.note ? ' · ' + t.note : ''}`}
              right={<T w={600}>{Math.floor(t.minutes / 60)}:{String(t.minutes % 60).padStart(2, '0')}</T>} />
          )} />
      </Section>
    </Page>
  );
}

export function Profile({ tab }) {
  const os = useOS();
  const p = os.S?.profile || {};
  const [name, setName] = useState(p.name || os.S?.user.name || '');
  const [phone, setPhone] = useState(p.phone || '');
  const [job, setJob] = useState(p.job_title || '');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState('request');
  const save = useSubmit(async () => { const out = await api('profile', { name, phone, job_title: job }); await os.refresh(); os.toast(out.message || 'Saved successfully.'); });
  const photo = useSubmit(async () => {
    const asset = await pickImage();
    if (!asset) return;
    const out = await upload('profile/photo', 'photo', asset);
    await os.refresh();
    os.toast(out.message || 'Saved successfully.');
  });
  const mail = useSubmit(async () => {
    const out = await api('profile/email', { email, code, action: step });
    if (step === 'request') { setStep('verify'); os.toast(out.message); return; }
    setEmail(''); setCode(''); setStep('request');
    await os.refresh();
    os.toast(out.message || 'Saved successfully.');
  });
  if (!os.S) return <Loading />;
  const S = os.S;
  const header = tab ? <Top eyebrow="Your account" title="Account" right={<ProfileButton />} /> : <Bar title="My profile" />;
  return (
    <Page onRefresh={os.refresh} header={header}>
      <View style={{ paddingHorizontal: 20, paddingTop: 14 }}>
        <Card style={{ padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <ProfilePhoto size={56} />
          <View style={{ flex: 1 }}>
            <T w={600}>{S.user.name}</T>
            <Small>{p.email || ''}{S.user.client ? ' · ' + os.clientName(S.user.client_id) : ''}</Small>
          </View>
          <IconBtn name="camera" label="Change photo" onPress={photo.run} />
        </Card>
        {photo.busy && <Hint>Uploading photo…</Hint>}
        <FormError error={photo.error} />
        <Hint>JPEG, PNG or WebP. Maximum 2 MB. Photos are stored securely on the server.</Hint>
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 10, gap: 12 }}>
        <Field label="Display name" value={name} onChange={setName} required />
        <Field label="Phone" type="tel" value={phone} onChange={setPhone} />
        <Field label="Job title" value={job} onChange={setJob} />
        <Hint style={{ marginTop: 0 }}>Access role: {(p.roles || []).filter(r => r !== 'administrator').map(r => roleNames[r] || title(r)).join(', ')}. Access permissions are controlled by an administrator.</Hint>
        <FormError error={save.error} />
        <Btn variant="primary" label="Save profile" busy={save.busy} onPress={save.run} />
      </View>
      <Section title="Sign-in email">
        <Card style={{ padding: 14, gap: 2 }}>
          <T w={600}>{p.email}</T>
          <Small>Your current email stays active until you verify the new one.</Small>
        </Card>
        <View style={{ gap: 12, marginTop: 12 }}>
          <Field label="New email" type="email" value={email} onChange={setEmail} editable={step === 'request'} />
          {step === 'verify' && <Field label="Verification code" type="int" value={code} onChange={t => setCode(t.replace(/\D/g, '').slice(0, 6))} maxLength={6} placeholder="000000" />}
          <FormError error={mail.error} />
          <Row>
            <Btn label={step === 'request' ? 'Send verification code' : 'Verify and update email'} variant={step === 'verify' ? 'primary' : 'default'} busy={mail.busy} style={{ flex: 1 }} onPress={mail.run} />
            {step === 'verify' && <Btn variant="text" label="Start over" onPress={() => { setStep('request'); setCode(''); }} />}
          </Row>
        </View>
      </Section>
      <View style={{ paddingHorizontal: 20, paddingTop: 22 }}>
        <Btn icon="logout" label="Log out of Onespace" color={C.late} onPress={os.logout} />
        <Small style={{ textAlign: 'center', marginTop: 14 }}>onespace · By Mindstory · v{S.version}</Small>
      </View>
    </Page>
  );
}

export function Audit() {
  const os = useOS();
  const [page, setPage] = useState(1);
  const [actor, setActor] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState(null);
  const valid = d => !d || /^\d{4}-\d{2}-\d{2}$/.test(d);
  const fetchPage = useCallback(() => api(`audit?page=${page}&actor=${encodeURIComponent(actor)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`), [page, actor, from, to]);
  const ok = valid(from) && valid(to);
  const load = async () => { if (!ok) return; try { setData(await fetchPage()); } catch (e) { os.toast(e.message, true); } };
  useEffect(() => {
    if (!ok) return undefined;
    let live = true;
    fetchPage().then(d => { if (live) setData(d); }).catch(e => os.toast(e.message, true));
    return () => { live = false; };
  }, [fetchPage, ok]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!os.S) return <Loading />;
  const set = fn => v => { setPage(1); fn(v); };
  return (
    <Page onRefresh={load} header={<Bar title="Audit trail" />}>
      <View style={{ paddingHorizontal: 20 }}><Small>Login, logout, changes and decisions. Date filters and timestamps use UTC.</Small></View>
      <View style={{ paddingHorizontal: 20, paddingTop: 12, gap: 10 }}>
        <Select label="Person" value={actor} onChange={set(setActor)} options={[['', 'Everyone'], ...os.teamOptions().slice(1)]} />
        <Row gap={10}>
          <View style={{ flex: 1 }}><Field label="From" type="date" value={from} onChange={set(setFrom)} /></View>
          <View style={{ flex: 1 }}><Field label="To" type="date" value={to} onChange={set(setTo)} /></View>
        </Row>
      </View>
      <Section title={data ? `Page ${data.page} · ${data.total} events` : 'Loading recorded activity…'}>
        {data && <List items={data.rows} empty={<Empty text="No activity matches these filters." />}
          render={(r, first) => (
            <Li key={r.id} first={first} chev={false} main={r.action} sub={`${r.created_at} · ${r.actor_name}${r.record_id ? ' · #' + r.record_id : ''}`}>
              <Disclosure label="View details"><Card style={{ padding: 10, backgroundColor: '#f7f8fa' }}><T size={11} lh={16} selectable style={{ fontFamily: undefined }}>{JSON.stringify(r.detail, null, 2)}</T></Card></Disclosure>
            </Li>
          )} />}
        {data && (
          <Row style={{ marginTop: 12, justifyContent: 'space-between' }}>
            <Btn label="Previous" disabled={page <= 1} onPress={() => setPage(p => p - 1)} />
            <Btn label="Next" disabled={page * 50 >= data.total} onPress={() => setPage(p => p + 1)} />
          </Row>
        )}
      </Section>
    </Page>
  );
}

