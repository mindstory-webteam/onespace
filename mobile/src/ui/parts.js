// Composite pieces shared by several screens.
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useOS } from '../lib/os';
import { api } from '../lib/api';
import { openRecord, openSheet } from '../lib/nav';
import { openLink } from '../lib/device';
import { initials, taskCode, title } from '../lib/format';
import { canPlan, completed, ready } from '../lib/logic';
import { AuthImage } from './AuthImage';
import { Icon } from './Icon';
import { C } from './theme';
import { Avatar, Badge, Btn, Card, Dot, H2, Hint, Li, Prose, Row, Small, Stat, Stats, T, st } from './kit';

export function ProfileButton() {
  const { S } = useOS();
  const photo = S?.profile?.photo;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="My profile" onPress={() => router.push(S?.user.client ? '/portal/account' : '/profile')}>
      {photo ? <AuthImage path={photo} alt={S.user.name} style={{ width: 44, height: 44, borderRadius: 22 }} /> : <Avatar name={S?.user.name} size={44} dark />}
    </Pressable>
  );
}

export function ProfilePhoto({ size = 60 }) {
  const { S } = useOS();
  return S.profile?.photo
    ? <AuthImage path={S.profile.photo} alt={S.user.name} style={{ width: size, height: size, borderRadius: size / 2 }} />
    : <Avatar name={S.user.name} size={size} dark />;
}

function elapsed(startedAt) {
  const secs = Math.max(0, Math.floor(Date.now() / 1000) - (+startedAt || 0));
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// "Timer running · <task> · 00:42 · Stop" (top-bar timer in the web app). `inline` draws it
// as a row inside a card (Home); otherwise it is a green pill with page padding.
export function TimerPill({ inline }) {
  const os = useOS(), timer = os.S?.timer;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!timer) return undefined;
    const t = setInterval(() => tick(n => n + 1), 30000);
    return () => clearInterval(t);
  }, [timer]);
  if (!timer) return null;
  const stop = () => os.act(() => api('timer', { action: 'stop' }), 'Time saved.');
  const discard = () => os.act(() => api('timer', { action: 'discard' }), 'Timer discarded.');
  const row = (
    <View style={[st.row, inline ? { borderTopWidth: 1, borderTopColor: C.lineSoft, paddingLeft: 16, paddingRight: 8, minHeight: 50, gap: 8 } : { backgroundColor: C.calmBg, borderRadius: 14, paddingLeft: 14, paddingRight: 6, minHeight: 48, gap: 8 }]}>
      <Dot />
      <Pressable style={{ flex: 1 }} onPress={() => openRecord(timer.task_id)} accessibilityRole="link">
        <T w={600} size={13} color={C.calmText} numberOfLines={1}>Timer running · {os.record(timer.task_id)?.title || 'Task timer'}</T>
      </Pressable>
      <T w={700} size={13} color={C.calmText}>{elapsed(timer.started_at)}</T>
      <Pressable onPress={stop} accessibilityRole="button" accessibilityLabel="Stop timer and save time" style={{ backgroundColor: C.calmText, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 }}>
        <T w={700} size={12} color="#fff" lh={15}>Stop</T>
      </Pressable>
      <Pressable onPress={discard} accessibilityRole="button" accessibilityLabel="Discard timer" hitSlop={6} style={{ paddingHorizontal: 6, paddingVertical: 10 }}>
        <Icon name="x" size={16} color={C.calmText} />
      </Pressable>
    </View>
  );
  return inline ? row : <View style={{ paddingHorizontal: 20, paddingTop: 14 }}>{row}</View>;
}

// Task row used in Home, Delivery and client lists (TaskRows in the web app).
export function TaskRow({ r, first }) {
  const os = useOS(), today = os.today(), client = os.S.user.client;
  const done = ['approved', 'published'].includes(r.status);
  const late = r.due_date && r.due_date < today && !done;
  return (
    <Li first={first} onPress={() => openRecord(r)} chev={false} align="flex-start"
      left={<View style={{ width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: done ? C.calmLine : C.input, backgroundColor: done ? C.calmBg : C.paper, alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>{done && <Icon name="check" size={13} color={C.calmText} width={2.4} />}</View>}
      main={r.title} sub={`${taskCode(r)} · ${os.clientName(r.client_id)} · ${title(r.data.work_kind || 'committed')}`}>
      <Row style={{ marginTop: 6 }}>
        <Badge s={r.status} />
        <T size={12} color={late ? C.late : C.muted}>{os.date(r.due_date)}</T>
        {!client && <View style={{ marginLeft: 'auto' }}><Avatar name={os.person(r.assigned_to)} size={22} /></View>}
      </Row>
    </Li>
  );
}

// Deliverable row with production progress (DeliveryTable in the web app).
export function DeliveryRow({ r, first }) {
  const os = useOS(), p = r.data.delivery, ss = p?.steps?.filter(s => s.kind === 'work') || [];
  const plan = os.S.permissions.manage && canPlan(r);
  return (
    <Li first={first} onPress={() => openRecord(r)} chev={!plan}
      main={r.title}
      sub={`${taskCode(r)} · ${os.clientName(r.client_id)} · ${ss.length ? ss.filter(s => s.status === 'done').length + ' / ' + ss.length + ' production steps' : 'No step plan yet'}`}
      right={<View style={{ alignItems: 'flex-end', gap: 6 }}><Badge s={p?.state || r.status} />{plan ? <Btn small label="Plan" onPress={() => openSheet('plan', { id: r.id })} /> : <Small>{os.date(r.due_date)}</Small>}</View>} />
  );
}

export function ScopeSummary({ lines }) {
  return <>{(lines || []).map((i, n) => (
    <View key={i.id || n} style={{ paddingTop: 8 }}>
      <T w={600}>{i.quantity} × {i.title}</T>
      {!!i.components && <Prose>{i.components}</Prose>}
    </View>
  ))}</>;
}

// Approval route with each named step (WorkflowHistory in the web app).
export function ApprovalHistory({ r, card = true }) {
  const os = useOS();
  if (os.S.user.client) return null;
  const a = r.data.approval;
  if (!a) return ['agreement', 'project', 'task', 'report'].includes(r.type)
    ? <Card style={{ padding: 14 }}><Small>Internal approval has not been submitted for this version.</Small></Card> : null;
  const body = (
    <>
      <View style={{ padding: 14, paddingBottom: 6 }}>
        <Row><H2 size={15}>Route</H2><Badge s={a.status} /></Row>
        <Hint>Submitted by {os.person(a.submitted_by)} · {a.submitted_at} · Route v{a.flow_version}</Hint>
      </View>
      {a.steps.map((s, i) => (
        <Li key={i} align="flex-start" chev={false}
          left={<View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.peach, alignItems: 'center', justifyContent: 'center' }}><T w={700} size={12} color={C.activeText}>{i + 1}</T></View>}
          main={s.label} sub={s.name + (s.user_id === a.submitted_by ? ' · also the submitter' : '') + (a.status === 'pending' && i === a.cursor ? ' · Current step' : '')}
          right={<Badge s={s.decision} />}>
          {!!s.note && <Prose style={{ marginTop: 4 }}>{s.note}</Prose>}
        </Li>
      ))}
      {!!a.note && <View style={{ padding: 14 }}><Prose>{a.note}</Prose></View>}
    </>
  );
  return card ? <Card>{body}</Card> : body;
}

const screenshotPath = id => '/api/delivery/files/' + encodeURIComponent(id);

export function ReportEvidence({ s }) {
  const os = useOS();
  if (!s?.deliverables) return null;
  return (
    <View style={{ gap: 10 }}>
      <H2>Delivery register</H2>
      <Small>{s.committed || 0} committed · {s.additional || 0} additional · {s.carryover_pending || 0} earlier tasks pending. Completion and invoicing are separate.</Small>
      {s.deliverables.map(r => (
        <Card key={r.id} style={{ padding: 14, gap: 4 }}>
          <T w={600}>{r.code} · {r.title}</T>
          <Small>{r.work_kind.replaceAll('_', ' ')} · Service {r.service_month} · {r.status}{r.carryover ? ' · Carryover' : ''}</Small>
          <Small>Target {os.date(r.target_date)} · Actual {os.date(r.actual_date)}</Small>
          {Object.entries(r.evidence || {}).map(([k, v]) => k === 'screenshot'
            ? <AuthImage key={k} path={screenshotPath(v)} alt={'Posting evidence for ' + r.title} resizeMode="contain" style={{ width: '100%', height: 220, borderRadius: 8, marginTop: 6, backgroundColor: '#f7f8fa' }} />
            : k.endsWith('_url')
              ? <Pressable key={k} onPress={() => openLink(v)} accessibilityRole="link"><T w={500} color={C.activeText} style={{ marginTop: 4 }}>{k.replaceAll('_', ' ')} ↗</T></Pressable>
              : <View key={k} style={{ marginTop: 4 }}><T w={600} size={13}>{k.replaceAll('_', ' ')}</T><Prose>{v}</Prose></View>)}
        </Card>
      ))}
    </View>
  );
}

export function ReportContent({ r }) {
  const os = useOS(), d = r.data, s = d.snapshot, p = s?.performance || {};
  return (
    <View style={{ gap: 14 }}>
      <View style={{ backgroundColor: '#fff0e4', borderRadius: 14, padding: 18, gap: 6 }}>
        <T w={600} size={15} color="#b04a09">onespace.</T>
        <Small color="#6a4a32">{os.S.settings.agency} / {os.clientName(r.client_id)}</Small>
        <T size={24} ls={-0.6} lh={30} color="#333">{r.title}</T>
        <Small color="#6a4a32">{os.date(d.period_start)} — {os.date(d.period_end)}</Small>
      </View>
      {s ? (
        <>
          <View style={{ marginHorizontal: -20 }}>
            <Stats cols={3}>
              <Stat compact label="Delivered" value={`${s.delivered} / ${s.planned}`} />
              <Stat compact label="Spend" value={os.money(p.spend_minor)} />
              <Stat compact label="Leads" value={p.leads || 0} />
            </Stats>
          </View>
          <Card style={{ padding: 16, flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
            {[['Approved, awaiting publication', s.approved], ['Recorded effort', (s.minutes / 60).toFixed(1) + ' hours'], ['Conversions', p.conversions || 0], ['Recorded revenue', os.money(p.revenue_minor)]].map(([a, b]) => (
              <View key={a} style={{ width: '50%', paddingRight: 8 }}><Small>{a}</Small><T w={600}>{String(b)}</T></View>
            ))}
          </Card>
        </>
      ) : <Card highlight style={{ padding: 14 }}><T size={13} color={C.highlightText}>Draft: preview current evidence before submitting. The snapshot freezes at submission for approval.</T></Card>}
      <ReportEvidence s={s} />
      <View><H2>Results &amp; context</H2><Prose style={{ marginTop: 6 }}>{d.summary || 'No commentary added.'}</Prose></View>
      <View><H2>Next steps</H2><Prose style={{ marginTop: 6 }}>{d.next_steps || 'No next steps added.'}</Prose></View>
      {s && <Hint>{s.measurement_note} Snapshot: {s.generated_at}</Hint>}
    </View>
  );
}

// "Team delivery plan" for a task (DeliveryDetail in the web app).
export function DeliveryPlan({ r }) {
  const os = useOS(), S = os.S;
  if (r.type !== 'task' || S.user.client) return null;
  const p = r.data.delivery;
  const plan = S.permissions.manage && <Btn small label="Plan dates & people" onPress={() => openSheet('plan', { id: r.id })} />;
  if (!p) return (
    <View style={{ paddingTop: 18, paddingHorizontal: 20, gap: 10 }}>
      <H2>Team delivery plan</H2>
      <Card style={{ padding: 14, gap: 10 }}><Small>This task uses the earlier workflow. Plan dates and people to enable step handovers and completion evidence.</Small>{plan}</Card>
    </View>
  );
  const step = (a, s) => openSheet('step', { id: r.id, a, step: s?.id || '' });
  return (
    <View style={{ paddingTop: 18, paddingHorizontal: 20 }}>
      <Row style={{ justifyContent: 'space-between', marginBottom: 4 }}>
        <H2>Team delivery plan</H2>
        {S.permissions.manage && canPlan(r) && <Pressable onPress={() => openSheet('plan', { id: r.id })} hitSlop={8}><T w={500} size={13} color={C.activeText}>Plan dates</T></Pressable>}
      </Row>
      <Small style={{ marginBottom: 10 }}>{title(p.state)} · Target {os.date(p.target_date)} · Service month {r.data.service_month || '—'}</Small>
      {p.blocker && (
        <Card highlight style={{ padding: 14, marginBottom: 10, gap: 6 }}>
          <T w={600}>Waiting on {p.blocker.waiting_on}</T>
          <Small>{p.blocker.note} · Follow up {os.date(p.blocker.follow_up)}</Small>
          <Btn small label="Resolve blocker" onPress={() => step('unblock')} style={{ alignSelf: 'flex-start' }} />
        </Card>
      )}
      {(p.steps || []).length > 0 && <Card>
        {(p.steps || []).map((s, i) => {
          const mine = +s.user_id === S.user.id;
          const actions = [];
          if (ready(s, p) && mine && !completed(r)) actions.push(s.status === 'in_progress'
            ? <Btn key="f" small variant="primary" label="Complete my part" onPress={() => step('finish_step', s)} />
            : <Btn key="s" small label="Start" onPress={() => step('start', s)} />);
          if (s.kind === 'work' && mine) actions.push(<Btn key="t" small variant="text" label="Log time" onPress={() => step('time', s)} />);
          if (s.kind === 'work' && s.status === 'done' && S.permissions.manage && !completed(r)) actions.push(<Btn key="r" small variant="text" label="Return for correction" onPress={() => step('return_step', s)} />);
          return (
            <Li key={s.id} first={i === 0} align="flex-start" chev={false}
              left={<View style={[{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }, s.status === 'done' ? { backgroundColor: '#e8f5ec' } : { borderWidth: 1, borderColor: '#d5d8dd' }]}><T size={12} color={s.status === 'done' ? C.calmText : C.muted}>{s.status === 'done' ? '✓' : '○'}</T></View>}
              main={s.label} sub={`${os.person(s.user_id)} · ${os.date(s.start_date)} – ${os.date(s.due_date)} · ${s.days} working day${s.days > 1 ? 's' : ''}`}
              right={<Badge s={s.status} />}>
              {!!s.output && <Prose style={{ marginTop: 6 }}>{s.output}</Prose>}
              {s.history?.length > 0 && <History items={s.history} />}
              {actions.length > 0 && <Row style={{ marginTop: 10, flexWrap: 'wrap' }}>{actions}</Row>}
            </Li>
          );
        })}
      </Card>}
      {!(p.steps || []).length && <Card style={{ padding: 14 }}><Small>No step plan yet. {S.permissions.manage ? 'Plan dates and people to release work to the team.' : 'Your manager plans dates and people.'}</Small></Card>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
        {S.permissions.manage && p.state === 'planned' && <Btn variant="primary" label="Release to team" onPress={() => step('release')} />}
        {!completed(r) && <Btn label="Completion & evidence" onPress={() => openSheet('evidence', { id: r.id })} />}
        {!completed(r) && !p.blocker && <Btn label="Mark waiting" onPress={() => step('block')} />}
      </View>
      {!!p.completed_at && <Hint>Completed {p.completed_at} · Evidence frozen with this task.</Hint>}
    </View>
  );
}

function History({ items }) {
  const os = useOS();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginTop: 6 }}>
      <Pressable onPress={() => setOpen(o => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }}><T w={500} size={12} color={C.activeText}>Handover history ({items.length}) {open ? '▴' : '▾'}</T></Pressable>
      {open && items.map((h, i) => <Small key={i} style={{ marginTop: 4 }}>{os.person(h.user_id)} · {h.at} · {h.output || h.note || ''}</Small>)}
    </View>
  );
}

// Expandable block (replaces <details>).
export function Disclosure({ label, children }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable onPress={() => setOpen(o => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={[st.row, { gap: 6, paddingVertical: 8 }]}>
        <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}><Icon name="chev" size={16} color={C.activeText} /></View>
        <T w={500} size={13} color={C.activeText}>{label}</T>
      </Pressable>
      {open && children}
    </View>
  );
}

export const monogramLeft = name => <View style={[st.mono, { width: 36, height: 36, borderRadius: 9 }]}><T w={600} size={12} color={C.monoText}>{initials(name)}</T></View>;
