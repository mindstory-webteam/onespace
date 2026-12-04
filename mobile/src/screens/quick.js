// Quick actions: tiles on every home screen, plus Payslips, Payroll (HR), Documents, Opinions and Holidays.
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useOS } from '../lib/os';
import { api, getServer } from '../lib/api';
import { openLink } from '../lib/device';
import { go, hrPage, openSheet } from '../lib/nav';
import { Badge, Bar, Btn, Card, Chips, Empty, Hint, IconBtn, Li, List, Loading, Page, Row, Section, Small, T, Top } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { C, F } from '../ui/theme';
import { LoadError, useApi } from './hr';

const money = v => '₹' + Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const monthName = m => new Date(m + '-01T12:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const dayName = d => new Date(d + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const TILE = {
  leave: ['leaf', '#eaf1ff', '#2f55a8', 'Leave', '/leave'], attendance: ['clock', '#e8f5ec', '#22693a', 'Attendance', '/attendance'],
  payslips: ['receipt', '#fff0e4', '#9a4a07', 'Payslip', '/payslips'], payroll: ['receipt', '#fff0e4', '#9a4a07', 'Payroll', '/payroll'],
  documents: ['folder', '#fff4d6', '#7a5600', 'Documents', '/documents'], opinions: ['chat', '#f1ebfb', '#5b3f99', 'Opinions', '/opinions'],
  holidays: ['sun', '#e6f3f3', '#1f6363', 'Holidays', '/holidays'], approvals: ['check', '#fff4d6', '#7a5600', 'Approvals', '/approvals'],
  team: ['people', '#e8f5ec', '#22693a', 'Directory', '/people'], profile: ['user', '#f1f2f4', '#50555c', 'My profile', '/profile'],
};
const DOC = { requested: ['pd', 'Requested'], uploaded: ['rv', 'In review'], verified: ['ok', 'Verified'], returned: ['ch', 'Returned'], issued: ['ok', 'Issued'], published: ['pr', 'Company'] };

async function openSigned(os, path, key = 'url') {
  await os.act(async () => { const d = await api(path); await openLink(getServer() + d[key]); }, null);
}

function Tile({ k, count }) {
  const { S } = useOS();
  const [icon, bg, fg, label, p] = TILE[k];
  const path = k === 'leave' || k === 'attendance' ? hrPage(S, k) : p;
  return (
    <Pressable onPress={() => go(path)} accessibilityRole="button" accessibilityLabel={label + (count ? `, ${count} waiting` : '')}
      style={({ pressed }) => [{ flexBasis: '31%', flexGrow: 1, minHeight: 104, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 10 }, pressed && { opacity: 0.8 }]}>
      <View style={{ width: 48, height: 48, borderRadius: 15, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={24} color={fg} /></View>
      <T w={700} size={13.5}>{label}</T>
      {!!count && <View style={{ position: 'absolute', zIndex: 2, top: 8, right: 8, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}><T w={700} size={11} lh={13} color="#fff">{count}</T></View>}
    </Pressable>
  );
}

// The 3 × 2 grid on every home screen ("View all" opens the full list).
export function QuickActions({ title = 'Quick actions' }) {
  const os = useOS();
  if (!os.S || os.S.user.client) return null;
  const q = os.S.hr?.quick || {}, hr = os.S.permissions.hr;
  const counts = { leave: os.S.hr?.leave_waiting, documents: q.documents, opinions: q.opinions, payslips: q.payslip_new ? 'New' : 0 };
  const keys = ['leave', 'attendance', hr ? 'payroll' : 'payslips', 'documents', 'opinions', 'holidays'];
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 24 }}>
      <Row style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <T w={700} size={17}>{title}</T>
        <Pressable onPress={() => go('/quick')} hitSlop={8} accessibilityRole="link" style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}><T w={600} size={13.5} color={C.activeText}>View all</T><Icon name="chev" size={16} color={C.activeText} /></Pressable>
      </Row>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{keys.map(k => <Tile key={k} k={k} count={counts[k]} />)}</View>
      {q.next_holiday && <Pressable onPress={() => go('/holidays')} style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: '#e6f3f3' }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.paper, alignItems: 'center', justifyContent: 'center' }}><Icon name="sun" size={19} color="#1f6363" /></View>
        <View style={{ flex: 1 }}><T w={700} size={14}>Next holiday · {q.next_holiday.name}</T><Small>{dayName(q.next_holiday.date)} · {q.next_holiday.days_away === 0 ? 'today' : `${q.next_holiday.days_away} days away`}</Small></View>
        <Icon name="chev" size={18} color="#1f6363" />
      </Pressable>}
    </View>
  );
}

export function QuickAll() {
  const os = useOS();
  if (!os.S) return <Loading />;
  const hr = os.S.permissions.hr;
  const group = (t, keys) => <><T w={600} size={12} color={C.muted} style={{ paddingHorizontal: 20, paddingTop: 22, paddingBottom: 10 }}>{t}</T>
    <View style={{ paddingHorizontal: 20, flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{keys.map(k => <Tile key={k} k={k} />)}</View></>;
  return (
    <Page header={<Bar title="Quick actions" />}>
      {group('Time off & attendance', ['leave', 'attendance', 'holidays'])}
      {group('Pay & documents', [hr ? 'payroll' : 'payslips', ...(hr ? ['payslips'] : []), 'documents'])}
      {group('People', ['opinions', 'approvals', 'profile'])}
    </Page>
  );
}

// ---- Payslips -------------------------------------------------------------------------------

export function Payslips() {
  const os = useOS();
  const [d, reload, err] = useApi('hr/payslips');
  const [year, setYear] = useState(os.today().slice(0, 4));
  if (!os.S || !d) return err ? <LoadError error={err} retry={reload} /> : <Loading />;
  const last = d.payslips[0];
  const years = [...new Set(d.payslips.map(s => s.month.slice(0, 4)))];
  return (
    <Page onRefresh={reload} header={<Bar title="Payslips" />}>
      {last ? <View style={{ paddingHorizontal: 20, paddingTop: 4 }}><Card style={{ padding: 16 }}>
        <Row style={{ justifyContent: 'space-between' }}><Small w={600}>{monthName(last.month)} · net pay</Small><Badge tone="ok" text="Paid" /></Row>
        <T w={700} size={34} ls={-1.2} lh={40} style={{ marginTop: 6 }}>{money(last.net)}</T>
        <Small>Gross {money(last.data.gross)} · deductions {money(last.data.total_deductions)} · {last.data.lop_days} LOP days</Small>
        <Row style={{ marginTop: 14, gap: 10 }}>
          <Btn label="View details" style={{ flex: 1 }} onPress={() => go('/payslip?id=' + last.id)} />
          <Btn variant="primary" icon="download" label="PDF" style={{ flex: 1 }} onPress={() => openSigned(os, 'hr/payslips/' + last.id, 'print_url')} />
        </Row>
      </Card></View> : <View style={{ padding: 20 }}><Empty text="No payslips yet" sub="HR publishes payslips each month. They appear here." /></View>}
      {years.length > 1 && <View style={{ paddingTop: 16 }}><Chips items={years.map(y => [y, y])} value={year} onChange={setYear} /></View>}
      {d.payslips.length > 0 && <Section title="All payslips">
        <List items={d.payslips.filter(s => years.length < 2 || s.month.startsWith(year))} render={(s, f) => <Li key={s.id} first={f} onPress={() => go('/payslip?id=' + s.id)}
          left={<View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: C.peach, alignItems: 'center', justifyContent: 'center' }}><Icon name="receipt" size={17} color={C.monoText} /></View>}
          main={monthName(s.month)} sub={`Paid ${new Date(s.published_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}${s.data.lop_days ? ` · ${s.data.lop_days} LOP` : ''}`} right={<T w={700}>{money(s.net)}</T>} />} />
      </Section>}
      <Hint style={{ paddingHorizontal: 20 }}>Only you and HR can see your payslips. LOP days come from approved leave.</Hint>
    </Page>
  );
}

const Line = ({ k, v, bold, first }) => (
  <Row style={{ justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: first ? 0 : 1, borderTopColor: C.lineSoft }}>
    <T w={bold ? 700 : 400} size={14} style={{ flex: 1 }}>{k}</T><T w={bold ? 700 : 500} size={14}>{v}</T>
  </Row>
);

export function Payslip() {
  const os = useOS();
  const { id } = useLocalSearchParams();
  const [s, reload, err] = useApi('hr/payslips/' + id);
  if (!os.S || !s) return err ? <LoadError error={err} retry={reload} /> : <Loading />;
  const d = s.data;
  return (
    <Page header={<Bar title={monthName(s.month)} right={<IconBtn name="download" label="Open PDF" onPress={() => openLink(getServer() + s.print_url)} />} />}>
      <View style={{ paddingHorizontal: 20, paddingTop: 4 }}><Card style={{ padding: 16, alignItems: 'center' }}>
        <Small w={600}>Net pay</Small><T w={700} size={38} ls={-1.4} lh={44}>{money(s.net)}</T><Small>{s.name} · paid {new Date(s.published_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</Small>
      </Card></View>
      <Section title="Earnings"><Card>{d.earnings.map(([k, v], i) => <Line key={k} k={k} v={money(v)} first={i === 0} />)}<Line k="Gross earnings" v={money(d.gross)} bold /></Card></Section>
      <Section title="Deductions"><Card>{d.deductions.map(([k, v], i) => <Line key={k} k={k} v={money(v)} first={i === 0} />)}<Line k="Total deductions" v={money(d.total_deductions)} bold /></Card></Section>
      <Section title="Attendance this month"><Card>
        <Line k="Working days" v={d.working_days} first /><Line k="Paid days" v={d.paid_days} /><Line k="Leave taken" v={Object.entries(d.leave || {}).map(([t, n]) => `${n} ${t}`).join(', ') || 'None'} /><Line k="LOP days" v={d.lop_days} />
      </Card></Section>
    </Page>
  );
}

// ---- Payroll (HR) ---------------------------------------------------------------------------

export function Payroll() {
  const os = useOS();
  const [month, setMonth] = useState(os.today().slice(0, 7));
  const [d, reload, err] = useApi('hr/payroll?month=' + month);
  if (!os.S || !d) return err ? <LoadError error={err} retry={reload} /> : <Loading />;
  const shift = n => { const [y, m] = month.split('-').map(Number); const t = new Date(y, m - 1 + n, 1); setMonth(`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`); };
  const run = async (path, msg) => { await os.act(() => api(path, { month }), msg); await reload(); };
  const label = { draft: ['pd', 'Draft'], published: ['ok', 'Published'], not_generated: ['nt', 'Not generated'], no_salary: ['ch', 'Salary not set'] };
  return (
    <Page onRefresh={reload} header={<Bar title="Payroll" />}>
      <Row style={{ paddingHorizontal: 20, justifyContent: 'space-between' }}>
        <IconBtn name="back" label="Previous month" onPress={() => shift(-1)} /><T w={700} size={16}>{monthName(month)}</T>
        <Pressable onPress={() => shift(1)} accessibilityLabel="Next month" style={{ width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', transform: [{ scaleX: -1 }] }}><Icon name="back" size={20} color={C.ink} /></Pressable>
      </Row>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><Card style={{ padding: 16 }}>
        <Row style={{ justifyContent: 'space-between' }}><Small w={600}>Total net pay</Small><Badge tone={d.published ? 'ok' : 'pd'} text={d.published ? 'Published' : 'Draft'} /></Row>
        <T w={700} size={32} ls={-1.2} lh={38} style={{ marginTop: 6 }}>{money(d.total_net)}</T>
        <Small>{d.rows.filter(r => r.salary_set).length} people with a salary · {d.rows.reduce((n, r) => n + (r.data?.lop_days || 0), 0)} LOP days from approved leave</Small>
        <Row style={{ gap: 10, marginTop: 14 }}>
          <Btn label="Generate" icon="receipt" style={{ flex: 1 }} onPress={() => run('hr/payroll/generate', 'Drafts updated.')} />
          <Btn variant="primary" label="Publish" style={{ flex: 1 }} onPress={() => run('hr/payroll/publish', 'Payslips published.')} />
        </Row>
      </Card></View>
      <Section title="Employees">
        <List items={d.rows} render={(r, f) => <Li key={r.employee_id} first={f} onPress={() => openSheet('salary', { k: os.stash(r) })} main={r.name}
          sub={r.data ? `${r.data.paid_days} paid days${r.data.lop_days ? ` · ${r.data.lop_days} LOP` : ''} · ${money(r.data.net)}` : 'Tap to set salary'} right={<Badge tone={label[r.status][0]} text={label[r.status][1]} />} />} />
      </Section>
      <Hint style={{ paddingHorizontal: 20 }}>Tap a person to set their monthly salary. Publishing shows each person their payslip.</Hint>
    </Page>
  );
}

// ---- Documents ------------------------------------------------------------------------------

export function Documents() {
  const os = useOS();
  const [tab, setTab] = useState('all');
  const [d, reload, err] = useApi('hr/documents');
  if (!os.S || !d) return err ? <LoadError error={err} retry={reload} /> : <Loading />;
  const me = os.S.user.id;
  const docs = d.documents.filter(x => tab === 'all' || (tab === 'mine' ? x.employee_id === me : tab === 'company' ? x.category === 'company' : x.employee_id !== me && x.category !== 'company'));
  const review = async (x, action) => { await os.act(() => api(`hr/documents/${x.id}/review`, { action }), action === 'acknowledge' ? 'Acknowledged.' : 'Verified.'); await reload(); };
  const open = x => openSigned(os, `hr/documents/${x.id}/link`);
  const iconFor = x => x.category === 'company' ? ['doc', C.infoBg, C.info] : x.status === 'verified' ? ['shield', C.calmBg, C.calmText] : ['folder', '#fff4d6', '#7a5600'];
  return (
    <Page onRefresh={reload} header={<Top eyebrow={d.can_manage ? 'People & HR' : 'You'} title="Documents" sub={d.can_manage ? 'Verify uploads, request documents, publish policies.' : 'Your letters, ID proofs and company policies.'} right={<IconBtn name="upload" label="Upload document" onPress={() => openSheet('upload-doc')} />} />}>
      <View style={{ paddingTop: 12 }}><Chips items={[['all', 'All · ' + d.documents.length], ['mine', 'Mine'], ['company', 'Company'], ...(d.can_manage ? [['others', 'Employees']] : [])]} value={tab} onChange={setTab} /></View>
      {d.needs_action.length > 0 && <Section title="Needs your action">
        <Card>{d.needs_action.map((x, i) => <Li key={x.id} first={i === 0} chev={false} main={x.category === 'company' ? x.title : (x.status === 'returned' ? 'Upload again: ' : 'Upload ') + x.title}
          sub={x.category === 'company' ? 'Read and acknowledge' : x.note || (x.due_date ? 'Due ' + dayName(x.due_date) : 'Requested by HR')}
          left={<View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: x.status === 'returned' ? '#ffece8' : C.peach, alignItems: 'center', justifyContent: 'center' }}><Icon name={x.category === 'company' ? 'doc' : 'upload'} size={17} color={x.status === 'returned' ? C.danger : C.monoText} /></View>}
          right={x.category === 'company' ? <Btn small variant="primary" label="Acknowledge" onPress={() => review(x, 'acknowledge')} /> : <Btn small variant="primary" label="Upload" onPress={() => openSheet('upload-doc', { id: x.id, title: x.title })} />} />)}</Card>
      </Section>}
      {d.to_verify.length > 0 && <Section title="To verify">
        <Card>{d.to_verify.map((x, i) => <Li key={x.id} first={i === 0} onPress={() => openSheet('doc-review', { k: os.stash(x) })} main={x.title} sub={`${x.employee_name} · ${x.name}`} right={<Badge tone="rv" text="Review" />} />)}</Card>
      </Section>}
      <Section title={tab === 'company' ? 'Company documents' : 'Documents'}>
        <List items={docs} empty={<Empty text="No documents here" sub="Uploads and HR letters appear here." />}
          render={(x, f) => { const [ic, bg, fg] = iconFor(x); const st = DOC[x.status] || ['nt', x.status]; return <Li key={x.id} first={f} onPress={x.has_file ? () => open(x) : undefined} chev={false}
            left={<View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}><Icon name={ic} size={17} color={fg} /></View>}
            main={x.title} sub={`${x.category === 'company' ? 'Company' : x.employee_id === me ? 'You' : x.employee_name} · ${x.name || 'no file yet'}`} right={<Badge tone={st[0]} text={st[1]} />} />; }} />
      </Section>
      <Hint style={{ paddingHorizontal: 20 }}>Personal documents are visible only to you and HR. Tap a document to open it.</Hint>
    </Page>
  );
}

// ---- Opinions -------------------------------------------------------------------------------

function PollCard({ p, reload }) {
  const os = useOS();
  const [ans, setAns] = useState(p.my_answers || p.questions.map(q => (q.type === 'text' ? '' : null)));
  const [open, setOpen] = useState(p.kind === 'poll' || !p.my_answers);
  const set = (i, v) => setAns(a => a.map((x, k) => (k === i ? v : x)));
  const send = async () => { await os.act(() => api(`hr/opinions/${p.id}/answer`, { answers: ans }), p.kind === 'poll' ? 'Vote saved.' : 'Thank you. Answers saved.'); await reload(); };
  return (
    <Card style={{ padding: 16, marginTop: 12 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Badge tone={p.kind === 'poll' ? 'pr' : 'pd'} text={p.kind === 'poll' ? `Poll${p.closes_on ? ' · closes ' + dayName(p.closes_on) : ''}` : `Survey · ${p.questions.length} questions`} />
        <Small>{p.responses} of {p.eligible} answered</Small>
      </Row>
      <T w={700} size={16} style={{ marginTop: 12 }}>{p.title}</T>
      <Small>From {p.created_by}{p.anonymous ? ' · anonymous' : ''}</Small>
      {!!p.description && <T size={14} style={{ marginTop: 6 }}>{p.description}</T>}
      {open ? p.questions.map((q, i) => (
        <View key={i} style={{ marginTop: 12 }}>
          {p.kind === 'survey' && <T w={700} size={14.5}>{i + 1}. {q.text}</T>}
          {q.type === 'choice' && q.options.map((o, k) => {
            const r = p.results?.[i]; const pct = r?.total ? Math.round(r.counts[k] / r.total * 100) : null; const on = ans[i] === k;
            return <Pressable key={k} disabled={p.closed} onPress={() => set(i, k)} style={{ marginTop: 8, minHeight: 46, borderRadius: 12, borderWidth: 1.5, borderColor: on ? C.primary : C.input, overflow: 'hidden', justifyContent: 'center', paddingHorizontal: 14 }}>
              {pct !== null && <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: pct + '%', backgroundColor: on ? C.peach : C.bg }} />}
              <Row><T w={on ? 700 : 500} style={{ flex: 1 }}>{o}</T>{pct !== null && <T w={700} size={13}>{pct}%</T>}</Row>
            </Pressable>;
          })}
          {q.type === 'scale' && <Row style={{ marginTop: 8, justifyContent: 'space-between' }}>{[1, 2, 3, 4, 5].map(n => <Pressable key={n} disabled={p.closed} onPress={() => set(i, n)} style={{ width: 52, height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: ans[i] === n ? C.primary : C.input, backgroundColor: ans[i] === n ? C.peach : C.paper, alignItems: 'center', justifyContent: 'center' }}><T w={700} size={18}>{n}</T></Pressable>)}</Row>}
          {q.type === 'text' && <TextInput multiline value={ans[i] || ''} editable={!p.closed} onChangeText={v => set(i, v)} placeholder="Your answer (optional)" placeholderTextColor={C.faint}
            style={{ marginTop: 8, minHeight: 80, borderWidth: 1, borderColor: C.input, borderRadius: 12, padding: 12, fontFamily: F[400], fontSize: 16, color: C.ink, textAlignVertical: 'top' }} />}
        </View>
      )) : <Small style={{ marginTop: 10 }}>You answered this survey. Thank you.</Small>}
      {!p.closed && (open ? <Btn variant="primary" full label={p.my_answers ? 'Update answer' : p.kind === 'poll' ? 'Vote' : 'Submit answers'} style={{ marginTop: 14 }} onPress={send} />
        : <Btn full label="Change my answers" style={{ marginTop: 12 }} onPress={() => setOpen(true)} />)}
      {p.closed && <Small style={{ marginTop: 10 }}>Closed.</Small>}
      {p.my_answers && p.kind === 'poll' && !p.closed && <Small style={{ marginTop: 8 }}>You voted. You can change your vote until it closes.</Small>}
    </Card>
  );
}

export function Opinions() {
  const os = useOS();
  const [tab, setTab] = useState('open');
  const [d, reload, err] = useApi('hr/opinions');
  if (!os.S || !d) return err ? <LoadError error={err} retry={reload} /> : <Loading />;
  const polls = d.polls.filter(p => (tab === 'open' ? !p.closed : p.closed));
  const vote = async i => { await os.act(() => api('hr/ideas', { id: i.id, vote: !i.voted }), null); await reload(); };
  return (
    <Page onRefresh={reload} header={<Top eyebrow="People" title="Opinions" sub="Polls, surveys and ideas. Share what you think." right={<IconBtn name="plus" label="Share an idea" onPress={() => openSheet('idea')} />} />}>
      <View style={{ paddingTop: 12 }}><Chips items={[['open', `Open · ${d.polls.filter(p => !p.closed).length}`], ['closed', 'Closed'], ['ideas', `Ideas · ${d.ideas.length}`]]} value={tab} onChange={setTab} /></View>
      {d.can_manage && tab !== 'ideas' && <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><Btn icon="plus" label="New poll" full onPress={() => openSheet('poll')} /></View>}
      {tab !== 'ideas' ? <View style={{ paddingHorizontal: 20 }}>{polls.length ? polls.map(p => <PollCard key={p.id + ':' + p.responses} p={p} reload={reload} />) : <View style={{ paddingTop: 12 }}><Empty text={`No ${tab} polls`} sub="HR posts polls and surveys here." /></View>}</View>
        : <Section title="Ideas from the team" action="Share an idea" onAction={() => openSheet('idea')}>
          <List items={d.ideas} empty={<Empty text="No ideas yet" sub="Be the first to share one." />} render={(i, f) => <Li key={i.id} first={f} chev={false}
            left={<View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#f1ebfb', alignItems: 'center', justifyContent: 'center' }}><Icon name="chat" size={17} color="#5b3f99" /></View>}
            main={i.title} sub={`${i.author} · ${i.status === 'review' ? 'under review' : i.status}`}
            right={<Pressable onPress={() => vote(i)} accessibilityLabel={i.voted ? 'Remove upvote' : 'Upvote'} style={{ minWidth: 52, minHeight: 40, borderRadius: 10, borderWidth: 1.5, borderColor: i.voted ? C.primary : C.input, backgroundColor: i.voted ? C.peach : C.paper, alignItems: 'center', justifyContent: 'center' }}><T w={700} size={13}>▲ {i.votes}</T></Pressable>} />} />
        </Section>}
    </Page>
  );
}

// ---- Holidays -------------------------------------------------------------------------------

export function Holidays() {
  const os = useOS();
  const [d, reload, err] = useApi('hr/holidays');
  if (!os.S || !d) return err ? <LoadError error={err} retry={reload} /> : <Loading />;
  const n = d.next;
  const upcoming = d.holidays.filter(h => !h.past);
  const pick = async (h, on) => { await os.act(() => api(`hr/holidays/${h.id}/pick`, { pick: on }), on ? 'Optional holiday picked.' : 'Removed.'); await reload(); await os.refresh(); };
  return (
    <Page onRefresh={reload} header={<Top eyebrow="Time off" title="Holidays" sub={`Optional holidays: pick up to ${d.optional_allowed} a year. You have ${upcoming.filter(h => h.picked).length} coming up.`} right={d.can_edit ? <IconBtn name="plus" label="Add holiday" onPress={() => openSheet('holiday')} /> : null} />}>
      {n && <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><View style={{ borderRadius: 20, backgroundColor: '#e6f3f3', padding: 18, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
        <View style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: C.paper, alignItems: 'center', justifyContent: 'center' }}>
          <T w={700} size={11} color="#1f6363">{new Date(n.date + 'T12:00:00').toLocaleDateString('en-IN', { month: 'short' }).toUpperCase()}</T><T w={700} size={24} lh={28}>{n.date.slice(8)}</T>
        </View>
        <View style={{ flex: 1 }}><Small w={600} color="#1f6363">Next holiday · {n.days_away === 0 ? 'today' : `in ${n.days_away} days`}</Small><T w={700} size={18}>{n.name}</T><Small>{new Date(n.date + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'long' })} · {n.kind} holiday</Small></View>
      </View></View>}
      <Section title="Upcoming">
        <List items={upcoming} empty={<Empty text="No holidays listed" sub={d.can_edit ? 'Add your office holidays.' : 'HR adds the holiday list here.'} />}
          render={(h, f) => <Li key={h.id} first={f} chev={false}
            left={<View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}><T w={700} size={9.5} color={C.muted}>{new Date(h.date + 'T12:00:00').toLocaleDateString('en-IN', { month: 'short' }).toUpperCase()}</T><T w={700} size={16} lh={18}>{h.date.slice(8)}</T></View>}
            main={h.name} sub={`${dayName(h.date)} · ${h.kind}${h.picked ? ' · picked' : ''}`}
            right={<Row style={{ gap: 8 }}>
              {h.kind === 'optional' && <Btn small variant={h.picked ? undefined : 'primary'} label={h.picked ? 'Remove' : 'Pick'} onPress={() => pick(h, !h.picked)} />}
              {d.can_edit && <IconBtn name="edit" label={'Edit ' + h.name} size={17} onPress={() => openSheet('holiday', { k: os.stash(h) })} />}
            </Row>} />} />
      </Section>
      <Hint style={{ paddingHorizontal: 20 }}>Holidays are skipped when leave days are counted.</Hint>
    </Page>
  );
}
