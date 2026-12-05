// Leave management (0.7): Leave home (application / cancellation / comp-off tabs), apply leave,
// request comp-off, leave detail with the approval timeline, and the Approvals screen for approvers.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useOS } from '../lib/os';
import { api } from '../lib/api';
import { confirm } from '../lib/device';
import { go, openSheet } from '../lib/nav';
import { Badge, Bar, Btn, Card, Empty, Loading, Page, Row, Small, T, goBack } from '../ui/kit';
import { FormError, Sheet, useSubmit } from '../ui/form';
import { Icon } from '../ui/Icon';
import { C, F } from '../ui/theme';
import { LoadError } from './hr';

// ---- models & helpers -----------------------------------------------------------------------
// LeaveType {code, name, balance, availed, unlimited, exempt, pending} · LeaveRequest {id, code, kind, type,
// from_date, to_date, days, day_type, reason, status, step_now, steps, can_delete, can_request_cancel, cancel_pending}
// Approver {step, name, initials, role, status, remark, decided_at} — all shaped by the server (see docs/API.md).

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const asDate = s => new Date(s + 'T12:00:00');
export const dmy = s => { const d = asDate(s); return `${String(d.getDate()).padStart(2, '0')} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
export const dayBits = s => { const d = asDate(s); return [String(d.getDate()).padStart(2, '0'), `${MON[d.getMonth()]} ${d.getFullYear()}`, DAYS[d.getDay()]]; };
export const stamp = iso => { if (!iso) return ''; const d = new Date(iso); return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`; };
export const num = n => (Number(n) % 1 ? Number(n).toFixed(1) : String(Number(n)));
export const TAG = { CL: ['#fff0e4', '#9a4a07'], SL: ['#eaf1ff', '#2f55a8'], LOP: ['#ffece8', '#a23c25'], WH: ['#e8f5ec', '#22693a'], WO: ['#f1f2f4', '#50555c'], CO: ['#f1ebfb', '#5b3f99'] };
export const STATUS = { pending: ['pd', 'Pending'], approved: ['ok', 'Approved'], rejected: ['ch', 'Rejected'], cancelled: ['nt', 'Cancelled'] };
export const GREEN = '#22693a', RED = '#a23c25', BRIGHT_RED = '#c0392b';
export const isOffline = e => /network|failed to fetch|offline|timed? ?out/i.test(String(e || ''));

export function TypeTag({ code, days }) {
  const [bg, fg] = TAG[code] || TAG.WO;
  return <View style={{ backgroundColor: bg, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3 }}><T w={700} size={11.5} lh={15} color={fg}>{code}{days !== undefined ? ':' + num(days) : ''}</T></View>;
}
export const Code = ({ text }) => <View style={{ backgroundColor: C.lineSoft, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3 }}><T w={700} size={11.5} lh={15} color={C.body} style={{ fontVariant: ['tabular-nums'] }}>{text}</T></View>;
const Req = () => <T w={700} size={13} color={BRIGHT_RED}> *</T>;
export const Label = ({ text, req }) => <T w={600} size={13} color={C.body}>{text}{req ? <Req /> : null}</T>;
export const ErrLine = ({ text }) => (text ? <Row style={{ gap: 6, marginTop: 6 }}><Icon name="alert" size={15} color={RED} /><T size={12.5} color={RED} w={500} style={{ flex: 1 }}>{text}</T></Row> : null);
export const Box = ({ on, off }) => <View style={{ width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: on ? C.primary : off ? '#e1e3e7' : '#c8ccd2', backgroundColor: on ? C.primary : off ? C.lineSoft : C.paper, alignItems: 'center', justifyContent: 'center' }}>{on && <Icon name="check" size={14} color="#fff" width={2.6} />}</View>;
export const Sec = ({ children, first }) => <View style={{ padding: 16, borderTopWidth: first ? 0 : 1, borderTopColor: C.lineSoft }}>{children}</View>;

export function Opt({ label, on, off, onPress }) {
  return (
    <Pressable onPress={off ? undefined : onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: off }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
      <Box on={on} off={off} /><T w={600} size={15} color={off ? '#a3a8b0' : C.ink}>{label}</T>
    </Pressable>
  );
}

function DaysCount({ n }) {
  return (
    <View style={{ flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 16 }}>
      <Label text="Days" />
      <Row style={{ gap: 8, marginTop: 4 }}><T w={700} size={44} lh={48} ls={-1.6} color={BRIGHT_RED}>{num(n)}</T><View><T w={700} size={14} lh={17}>Days</T><Small>off</Small></View></Row>
    </View>
  );
}

export function BigDate({ value, label, req, onPress, error }) {
  const bits = value ? dayBits(value) : null;
  return (
    <View style={{ flex: 1 }}>
      <Label text={label} req={req} />
      {bits ? (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label} ${dmy(value)}, change`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, minHeight: 50 }}>
          <T w={700} size={44} lh={48} ls={-1.6}>{bits[0]}</T><View><T w={700} size={14} lh={17}>{bits[1]}</T><Small>{bits[2]}</Small></View>
        </Pressable>
      ) : <Btn icon="cal" label="Pick date" onPress={onPress} style={{ marginTop: 6, justifyContent: 'flex-start', borderColor: error ? '#d9826a' : C.input }} />}
    </View>
  );
}

// Month calendar in a modal (no native date picker module needed).
export function CalendarModal(props) {
  return (
    <Modal visible={props.visible} transparent animationType="fade" onRequestClose={props.onClose}>
      {props.visible && <CalendarBody {...props} />}
    </Modal>
  );
}

function CalendarBody({ value, min, onPick, onClose, title }) {
  const [ym, setYm] = useState((value || min || new Date().toISOString().slice(0, 10)).slice(0, 7));
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay(), count = new Date(y, m, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  const shift = n => { const d = new Date(y, m - 1 + n, 1); setYm(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };
  return (
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(27,29,33,.38)', justifyContent: 'center', padding: 20 }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: C.paper, borderRadius: 20, padding: 16, maxWidth: 420, width: '100%', alignSelf: 'center' }}>
          <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <Pressable onPress={() => shift(-1)} accessibilityLabel="Previous month" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Icon name="back" size={20} color={C.ink} /></Pressable>
            <View style={{ alignItems: 'center' }}><Small>{title}</Small><T w={700} size={16}>{MON[m - 1]} {y}</T></View>
            <Pressable onPress={() => shift(1)} accessibilityLabel="Next month" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', transform: [{ scaleX: -1 }] }}><Icon name="back" size={20} color={C.ink} /></Pressable>
          </Row>
          <View style={{ flexDirection: 'row' }}>{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <T key={i} w={600} size={12} color={C.muted} center style={{ width: '14.28%' }}>{d}</T>)}</View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
            {cells.map((d, i) => {
              if (!d) return <View key={'e' + i} style={{ width: '14.28%', height: 44 }} />;
              const dis = min && d < min, on = d === value;
              return (
                <Pressable key={d} disabled={dis} onPress={() => { onPick(d); onClose(); }} accessibilityLabel={dmy(d)} style={{ width: '14.28%', height: 44, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.primary : 'transparent' }}>
                    <T w={on ? 700 : 500} color={on ? '#fff' : dis ? C.faint : C.ink}>{+d.slice(8)}</T>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
  );
}

export function BottomSheet({ visible, onClose, title, children }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(27,29,33,.38)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: C.paper, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 32 }}>
          <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: C.grab, alignSelf: 'center', marginBottom: 14 }} />
          {!!title && <T w={700} size={17} style={{ marginBottom: 8 }}>{title}</T>}
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function MenuItem({ icon, label, onPress, danger }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderTopWidth: 1, borderTopColor: C.lineSoft }, pressed && { opacity: 0.7 }]}>
      <Icon name={icon} size={20} color={danger ? RED : C.ink} /><T w={600} size={15} color={danger ? RED : C.ink}>{label}</T>
    </Pressable>
  );
}

// Paged list from GET hr/leave/requests (infinite scroll + pull to refresh).
function usePaged(query) {
  const os = useOS();
  const [state, setState] = useState({ q: '', rows: null, meta: { counts: {}, has_more: false, page: 1 } });
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const qref = useRef(query);
  useEffect(() => { qref.current = query; }, [query]);
  const ready = !!os.S;
  const load = useCallback(async (page = 1) => {
    if (!ready) return;
    try {
      const d = await api(`hr/leave/requests?${query}&per_page=20&page=${page}`);
      if (qref.current !== query) return;
      setState(st => ({ q: query, rows: page === 1 || st.q !== query ? d.requests : [...(st.rows || []), ...d.requests], meta: d }));
      setError('');
    } catch (e) { setError(e.message); }
  }, [query, ready]);
  useFocusEffect(useCallback(() => { load(1); }, [load]));
  const fresh = state.q === query;
  const rows = fresh ? state.rows : null, meta = fresh ? state.meta : { counts: {}, has_more: false, page: 1 };
  const next = async () => { if (!meta.has_more || more) return; setMore(true); await load(meta.page + 1); setMore(false); };
  return { rows, meta, error, reload: () => load(1), next, more };
}

export function Skeleton() {
  const bar = (w, h, mt = 0) => <View style={{ width: w, height: h, borderRadius: 6, backgroundColor: C.line, marginTop: mt }} />;
  return <Card>{[0, 1, 2].map(i => <View key={i} style={{ padding: 16, borderTopWidth: i ? 1 : 0, borderTopColor: C.lineSoft }}><Row style={{ gap: 8 }}>{bar(92, 20)}{bar(40, 20)}</Row>{bar('70%', 14, 10)}{bar('45%', 11, 8)}</View>)}</Card>;
}

export function ErrorCard({ error, retry }) {
  const off = isOffline(error);
  const old = /no route|not found|404/i.test(String(error || ''));
  return (
    <Card style={{ padding: 16, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#ffece8', alignItems: 'center', justifyContent: 'center' }}><Icon name="alert" size={20} color={RED} /></View>
      <View style={{ flex: 1 }}><T w={700}>{off ? 'You are offline' : old ? 'Server update needed' : 'Could not load'}</T><Small>{off ? 'Check your connection. Showing what was last loaded.' : old ? 'Your Onespace server is older than this app. Ask your admin to run the update.' : error}</Small></View>
      <Btn small label="Retry" onPress={retry} />
    </Card>
  );
}

function RequestRow({ r, first, onMenu, showStatus, extra }) {
  const st = STATUS[r.status] || ['nt', r.status];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', borderTopWidth: first ? 0 : 1, borderTopColor: C.lineSoft }}>
      <View style={{ flex: 1, minWidth: 0, paddingVertical: 14, paddingLeft: 16 }}>
        <Pressable onPress={() => go('/leave-detail?id=' + r.id)} accessibilityRole="button" accessibilityLabel={`${r.code}, ${r.reason}`} style={({ pressed }) => pressed && { opacity: 0.7 }}>
          <Row style={{ gap: 8, flexWrap: 'wrap' }}>
            <Code text={r.code} /><TypeTag code={r.type} days={r.days} />
            {r.day_type === 'half' && <Badge tone="pr" text="Half day" />}
            {showStatus && <Badge tone={st[0]} text={st[1]} />}
            {r.cancel_pending && <Badge tone="pd" text="Cancel pending" />}
            {r.kind === 'cancel' && <Badge tone="rv" text={'Cancel ' + (r.parent_code || '')} />}
          </Row>
          <T w={700} size={15} style={{ marginTop: 8 }} numberOfLines={2}>{r.reason || '—'}</T>
          <T size={12.5} w={500} color="#1f6363" style={{ marginTop: 3 }}>{dmy(r.from_date)} › {dmy(r.to_date)}</T>
          {r.status === 'pending' && <Small style={{ marginTop: 2 }}>Waiting for {r.approver_name}{r.steps > 1 ? ` · step ${r.step_now} of ${r.steps}` : ''}</Small>}
        </Pressable>
        {extra}
      </View>
      <Pressable onPress={() => onMenu(r)} hitSlop={6} accessibilityRole="button" accessibilityLabel={'More for ' + r.code} style={{ width: 44, height: 44, marginTop: 8, marginRight: 4, alignItems: 'center', justifyContent: 'center' }}><Icon name="dots" size={20} color={C.body} /></Pressable>
    </View>
  );
}

export function StatusChips({ items, value, onChange }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
      {items.map(([v, l, n]) => {
        const on = v === value;
        return (
          <Pressable key={v} onPress={() => onChange(v)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: on ? '#f2b98a' : C.input, backgroundColor: on ? C.peach : C.paper, justifyContent: 'center' }}>
            <T w={on ? 700 : 500} size={13.5} color={on ? '#9a4a07' : C.body}>{l}{n !== undefined ? ` · ${n}` : ''}</T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function BalanceTable({ balances, year }) {
  const rows = balances.filter(b => b.code !== 'CO' || b.balance > 0 || b.availed > 0);
  return (
    <Card style={{ overflow: 'hidden' }}>
      <Row style={{ justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 2 }}><T w={700} size={15.5}>Leave balance · {year}</T><Small>Days</Small></Row>
      <Row style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8 }}>
        <T w={600} size={12} color={C.muted} style={{ flex: 1 }}>Type</T><T w={600} size={12} color={C.muted} style={{ width: 80, textAlign: 'right' }}>Balance</T><T w={600} size={12} color={C.muted} style={{ width: 80, textAlign: 'right' }}>Availed</T>
      </Row>
      {rows.map(b => (
        <Row key={b.code} style={{ paddingHorizontal: 16, paddingVertical: 9, borderTopWidth: 1, borderTopColor: C.lineSoft }}>
          <Row style={{ flex: 1, gap: 8, minWidth: 0 }}><TypeTag code={b.code} /><T size={14} numberOfLines={1} style={{ flexShrink: 1 }}>{b.name}</T></Row>
          <T w={700} size={14} color={GREEN} style={{ width: 80, textAlign: 'right' }}>{b.unlimited ? '—' : num(b.balance)}</T>
          <T w={700} size={14} color={RED} style={{ width: 80, textAlign: 'right' }}>{num(b.availed)}</T>
        </Row>
      ))}
    </Card>
  );
}

const TABS = [['application', 'Leave application'], ['cancellation', 'Leave cancellation'], ['compoff', 'Comp-off']];
function Tabs({ value, onChange }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingTop: 4 }} accessibilityRole="tablist">
      {TABS.map(([v, l]) => {
        const on = v === value;
        return (
          <Pressable key={v} onPress={() => onChange(v)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={{ minHeight: 40, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: on ? C.ink : C.input, backgroundColor: on ? C.ink : C.paper, justifyContent: 'center' }}>
            <T w={600} size={14} color={on ? '#fff' : '#50555c'}>{l}</T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

// ---- Leave home ------------------------------------------------------------------------------

export function LeaveHome({ stacked }) {
  const os = useOS();
  const [tab, setTab] = useState('application');
  const [status, setStatus] = useState('pending');
  const [cstatus, setCstatus] = useState('approved');
  const [scope, setScope] = useState('mine');
  const [menu, setMenu] = useState(null);
  const [bal, setBal] = useState(null);
  const [co, setCo] = useState(null);
  const [waiting, setWaiting] = useState(0);
  const S = os.S;
  const role = S?.user?.role;
  const approver = ['admin', 'hr', 'head'].includes(role) || waiting > 0;
  const loadSide = useCallback(async () => {
    if (!os.S) return;
    try { setBal(await api('hr/leave/balance')); } catch { /* the list shows the error */ }
    try { setCo(await api('hr/leave/compoff')); } catch { /* optional */ }
    try { setWaiting((await api('hr/leave/approvals')).waiting); } catch { /* optional */ }
  }, [os.S]);
  useFocusEffect(useCallback(() => { loadSide(); }, [loadSide]));

  const sc = scope === 'mine' ? 'scope=mine' : 'scope=team';
  const query = tab === 'application' ? `${sc}&kind=leave&status=${status}`
    : tab === 'compoff' ? `${sc}&kind=compoff&status=${status}`
      : cstatus === 'pending' ? `${sc}&kind=cancel&status=pending` : `${sc}&kind=leave&status=${cstatus}`;
  const list = usePaged(query);
  if (!S) return <Loading />;
  const refresh = async () => { await Promise.all([list.reload(), loadSide()]); };
  const onScroll = e => { const { layoutMeasurement: l, contentOffset: o, contentSize: s } = e.nativeEvent; if (l.height + o.y >= s.height - 300) list.next(); };
  const c = list.meta.counts || {};

  const del = async r => {
    setMenu(null);
    if (!(await confirm(`Delete ${r.code}?`, 'The request is removed and approvers stop seeing it. This cannot be undone.', 'Delete'))) return;
    await os.act(() => api(`hr/leave/requests/${r.id}/decision`, { action: 'delete' }), `${r.code} deleted.`);
    await refresh();
  };
  const askCancel = r => { setMenu(null); openSheet('leave-cancel', { k: os.stash(r) }); };
  const approvalBtn = approver ? (
    <Pressable onPress={() => go('/leave-approvals')} accessibilityRole="button" accessibilityLabel={`Approval, ${waiting} waiting`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: C.input, backgroundColor: C.paper }}>
      <Icon name="check" size={18} color={C.ink} /><T w={600} size={14.5}>Approval</T>
      {waiting > 0 && <View style={{ minWidth: 20, height: 20, borderRadius: 10, backgroundColor: BRIGHT_RED, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}><T w={700} size={11} lh={13} color="#fff">{waiting}</T></View>}
    </Pressable>
  ) : null;

  const listBody = list.rows === null ? (list.error ? <ErrorCard error={list.error} retry={list.reload} /> : <Skeleton />) : (
    <>
      {!!list.error && <View style={{ marginBottom: 12 }}><ErrorCard error={list.error} retry={list.reload} /></View>}
      {list.rows.length ? <Card>{list.rows.map((r, i) => (
        <RequestRow key={r.id} r={r} first={i === 0} onMenu={setMenu} showStatus={tab === 'cancellation' || scope === 'team'}
          extra={<>
            {scope === 'team' && <Small style={{ marginTop: 2 }}>{r.employee_name}</Small>}
            {tab === 'cancellation' && r.can_request_cancel && <Btn small icon="undo" label="Request cancellation" onPress={() => askCancel(r)} style={{ alignSelf: 'flex-start', marginTop: 10 }} />}
          </>} />
      ))}</Card> : <Card style={{ padding: 22, alignItems: 'center' }}>
        <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: C.peach, alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={22} color="#9a4a07" /></View>
        <T w={700} style={{ marginTop: 10 }}>{tab === 'compoff' ? 'No comp-off requests here' : `No ${(tab === 'cancellation' ? cstatus : status).replace('pending', 'pending')} requests`}</T>
        <Small center>Requests appear here as soon as they are sent.</Small>
      </Card>}
      {list.more && <Small center style={{ paddingTop: 12 }}>Loading more…</Small>}
      {list.meta.has_more && !list.more && <Btn label="Load more" full onPress={list.next} style={{ marginTop: 12 }} />}
    </>
  );

  return (
    <Page onRefresh={refresh} onScroll={onScroll} header={<Bar title="Leave" back={!!stacked} right={approvalBtn} />}>
      <Tabs value={tab} onChange={t => { setTab(t); setStatus('pending'); }} />
      {['hr', 'admin', 'head'].includes(role) && <View style={{ paddingTop: 12 }}><StatusChips items={[['mine', 'My requests'], ['team', role === 'head' ? 'My team' : 'Everyone']]} value={scope} onChange={setScope} /></View>}
      {tab === 'application' && <>
        {scope === 'mine' && <View style={{ paddingHorizontal: 20, paddingTop: 14 }}>{bal ? <BalanceTable balances={bal.balances} year={bal.year} /> : <Skeleton />}</View>}
        <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><Btn variant="primary" icon="plus" label="Apply leave" full onPress={() => go('/leave-apply')} /></View>
        <View style={{ paddingTop: 18 }}><StatusChips items={[['pending', 'Pending', c.pending || 0], ['approved', 'Approved', c.approved || 0], ['rejected', 'Rejected', c.rejected || 0]]} value={status} onChange={setStatus} /></View>
      </>}
      {tab === 'cancellation' && <>
        <Small style={{ paddingHorizontal: 20, paddingTop: 12 }}>Cancel approved leave you no longer need. It goes to the same approvers; once approved, the days come back to your balance.</Small>
        <View style={{ paddingTop: 14 }}><StatusChips items={[['approved', 'Approved'], ['pending', 'Cancel pending'], ['cancelled', 'Cancelled']]} value={cstatus} onChange={setCstatus} /></View>
      </>}
      {tab === 'compoff' && <>
        {scope === 'mine' && <View style={{ paddingHorizontal: 20, paddingTop: 14 }}><Card style={{ padding: 16 }}>
          <Row style={{ justifyContent: 'space-between' }}><T w={600} size={12} color={C.muted}>Comp-off balance</T><TypeTag code="CO" /></Row>
          <Row style={{ gap: 24, marginTop: 6 }}>
            <View><T w={700} size={38} lh={42} color={GREEN}>{num(co?.available || 0)}</T><Small>available</Small></View>
            <View><T w={700} size={38} lh={42} color={RED}>{num(co?.used || 0)}</T><Small>used</Small></View>
          </Row>
          <Small style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.lineSoft }}>
            {co?.next_expiry ? `Next expiry ${dmy(co.next_expiry)} (${co.expiry_days} days after you earned it). ` : `Comp-off days expire ${co?.expiry_days || 60} days after you earn them. `}Use them with Apply leave → Comp-off.
          </Small>
        </Card></View>}
        <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><Btn variant="primary" icon="plus" label="Request comp-off" full onPress={() => go('/compoff-apply')} /></View>
        <View style={{ paddingTop: 18 }}><StatusChips items={[['pending', 'Pending', c.pending || 0], ['approved', 'Approved', c.approved || 0], ['rejected', 'Rejected', c.rejected || 0]]} value={status} onChange={setStatus} /></View>
      </>}
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>{listBody}</View>
      {tab === 'compoff' && <Small style={{ paddingHorizontal: 20, paddingTop: 12 }}>Comp-off is earned for a week off or holiday you worked.</Small>}

      <BottomSheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.code}>
        {menu && <>
          <MenuItem icon="eye" label="View details" onPress={() => { const r = menu; setMenu(null); go('/leave-detail?id=' + r.id); }} />
          {menu.can_request_cancel && <MenuItem icon="undo" label="Request cancellation" onPress={() => askCancel(menu)} />}
          {menu.can_delete && <MenuItem icon="trash" label="Delete request" danger onPress={() => del(menu)} />}
          {menu.can_decide && <MenuItem icon="check" label="Approve or reject" onPress={() => { setMenu(null); go('/leave-approvals'); }} />}
        </>}
      </BottomSheet>
    </Page>
  );
}

// ---- Apply leave -----------------------------------------------------------------------------

export function ApplyLeave() {
  const os = useOS();
  const [bal, setBal] = useState(null);
  const [f, setF] = useState({ type: '', from: '', to: '', day_type: 'full', reason: '', new_contact: false, contact_phone: '', contact_address: '' });
  const [errs, setErrs] = useState({});
  const [pick, setPick] = useState('');
  const [typeOpen, setTypeOpen] = useState(false);
  const [preview, setPreview] = useState({ key: '', days: 0 });
  const set = (k, v) => { setF(p => ({ ...p, [k]: v })); setErrs(e => ({ ...e, [k === 'from' || k === 'to' ? 'date' : k]: '' })); };
  useEffect(() => { if (os.S) api('hr/leave/balance').then(setBal).catch(e => setErrs({ form: e.message })); }, [os.S]);
  // Working days for the chosen dates (week offs and holidays skipped) from the server's own rules.
  const pkey = f.from && f.to && f.to >= f.from ? `${f.from}|${f.to}|${f.day_type}` : '';
  useEffect(() => {
    if (!pkey) return undefined;
    let live = true;
    const [a, b, t] = pkey.split('|');
    api(`hr/leave/days?from=${a}&to=${b}&day_type=${t}`).then(d => live && setPreview({ key: pkey, days: d.days })).catch(() => live && setPreview({ key: pkey, days: 0 }));
    return () => { live = false; };
  }, [pkey]);
  const S = os.S;
  const boss = S?.team?.find(u => u.id === S.user.reports_to);
  const b = bal?.balances.find(x => x.code === f.type);
  const avail = b ? (b.unlimited ? null : Number(b.balance) - Number(b.pending || 0)) : null;
  const single = f.from && f.from === f.to;
  const days = pkey && preview.key === pkey ? preview.days : 0;
  const save = useSubmit(async () => {
    const e = {};
    if (!f.type) e.type = 'Choose a leave type.';
    if (!f.from || !f.to) e.date = 'Pick the From and To dates.';
    else if (f.to < f.from) e.date = 'The To date cannot be before the From date.';
    if (!f.reason.trim()) e.reason = 'Add a reason.';
    if (f.new_contact && !f.contact_phone.trim()) e.contact = 'Add the contact number.';
    if (!e.type && b && !b.unlimited && !b.exempt && days > avail) e.type = `Not enough ${b.name}: ${num(avail)} left, ${num(days)} asked. Choose LOP or another type.`;
    setErrs(e);
    if (Object.values(e).some(Boolean)) throw Error('Fix the fields marked in red.');
    try {
      const r = await api('hr/leave/apply', f);
      await os.refresh();
      os.toast(`${r.code} sent to ${r.approver_name} for approval.`);
      goBack();
    } catch (err) {
      if (/overlap/i.test(err.message)) setErrs({ date: err.message });
      else if (/balance/i.test(err.message)) setErrs({ type: err.message });
      throw err;
    }
  });
  if (!S) return <Loading />;
  return (
    <Page header={<Bar title="Apply leave" />}>
      <Small style={{ paddingHorizontal: 20 }}>Goes to {boss ? `${boss.name} (Team Head), then HR` : 'HR'}.</Small>
      <Card style={{ marginHorizontal: 20, marginTop: 8, overflow: 'hidden' }}>
        <Sec first>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
            <Label text="Leave type" req />
            <T w={700} size={14.5}>Balance: <T w={700} size={14.5} color={b ? (b.unlimited ? GREEN : avail <= 0 ? BRIGHT_RED : GREEN) : BRIGHT_RED}>{b ? (b.unlimited ? 'No limit' : num(avail)) : '00'}</T></T>
          </Row>
          <Pressable onPress={() => setTypeOpen(true)} accessibilityRole="button" accessibilityLabel={b ? 'Leave type ' + b.name : 'Select leave type'}
            style={{ marginTop: 6, minHeight: 50, borderWidth: 1, borderColor: errs.type ? '#d9826a' : C.input, borderRadius: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <T w={b ? 600 : 400} size={15.5} color={b ? C.ink : C.faint}>{b ? `${b.code} · ${b.name}` : 'Select leave type'}</T><Icon name="chev" size={18} color={C.body} />
          </Pressable>
          <ErrLine text={errs.type} />
        </Sec>
        <Sec>
          <Row style={{ gap: 10, alignItems: 'flex-end' }}>
            <BigDate label="From" req value={f.from} onPress={() => setPick('from')} error={!!errs.date && !f.from} />
            <View style={{ paddingBottom: 14 }}><Icon name="arrow" size={22} color={C.info} /></View>
            <BigDate label="To" req value={f.to} onPress={() => setPick('to')} error={!!errs.date && !f.to} />
          </Row>
          <ErrLine text={errs.date} />
        </Sec>
        <Sec>
          <Row style={{ alignItems: 'stretch', gap: 12 }}>
            <View style={{ flex: 1.4 }}>
              <Label text="Day type" req />
              <Row style={{ gap: 14, marginTop: 4, flexWrap: 'wrap' }}>
                <Opt label="Full day" on={f.day_type === 'full'} onPress={() => set('day_type', 'full')} />
                <Opt label="Half day" on={f.day_type === 'half'} off={!single} onPress={() => set('day_type', 'half')} />
              </Row>
              {!single && <Small>Half day only when From and To are the same day.</Small>}
            </View>
            <DaysCount n={days} />
          </Row>
        </Sec>
        <Sec>
          <Label text="Reason" req />
          <TextInput multiline value={f.reason} onChangeText={v => set('reason', v)} placeholder="Why do you need this leave?" placeholderTextColor={C.faint} accessibilityLabel="Reason"
            style={{ marginTop: 6, minHeight: 84, borderWidth: 1, borderColor: errs.reason ? '#d9826a' : C.input, borderRadius: 12, padding: 12, fontFamily: F[400], fontSize: 16, color: C.ink, textAlignVertical: 'top' }} />
          <ErrLine text={errs.reason} />
        </Sec>
        <Sec>
          <Opt label="Enter new contact details" on={f.new_contact} onPress={() => set('new_contact', !f.new_contact)} />
          {f.new_contact ? <View style={{ gap: 12, marginTop: 8 }}>
            <View><Label text="Contact number" req /><TextInput value={f.contact_phone} onChangeText={v => { set('contact_phone', v); setErrs(e => ({ ...e, contact: '' })); }} keyboardType="phone-pad" placeholder="+91 …" placeholderTextColor={C.faint} accessibilityLabel="Contact number"
              style={{ marginTop: 6, minHeight: 50, borderWidth: 1, borderColor: errs.contact ? '#d9826a' : C.input, borderRadius: 12, paddingHorizontal: 14, fontFamily: F[400], fontSize: 16, color: C.ink }} /><ErrLine text={errs.contact} /></View>
            <View><Label text="Address while on leave" /><TextInput multiline value={f.contact_address} onChangeText={v => set('contact_address', v)} accessibilityLabel="Address while on leave"
              style={{ marginTop: 6, minHeight: 72, borderWidth: 1, borderColor: C.input, borderRadius: 12, padding: 12, fontFamily: F[400], fontSize: 16, color: C.ink, textAlignVertical: 'top' }} /></View>
          </View> : <Small style={{ marginLeft: 32 }}>For reaching you while you are away.</Small>}
        </Sec>
      </Card>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <Card style={{ padding: 12, flexDirection: 'row', gap: 10, backgroundColor: C.bg }}><Icon name="sun" size={18} color="#1f6363" /><Small style={{ flex: 1 }}>Week offs and holidays are not counted. LOP and work from home are not limited by balance.</Small></Card>
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 16 }}>
        <Btn variant="primary" icon="check" label="Apply leave" full busy={save.busy} onPress={save.run} />
        <Small style={{ marginTop: 10 }}>Fields marked <T size={12.5} color={BRIGHT_RED}>*</T> are required.</Small>
        <FormError error={save.error && !Object.values(errs).some(Boolean) ? save.error : errs.form} />
      </View>

      <CalendarModal visible={!!pick} title={pick === 'from' ? 'From' : 'To'} value={f[pick]} min={pick === 'to' ? f.from : ''} onClose={() => setPick('')}
        onPick={d => { if (pick === 'from') { set('from', d); if (!f.to || f.to < d) set('to', d); } else set('to', d); if (pick === 'from' ? d !== f.to : d !== f.from) set('day_type', 'full'); }} />
      <BottomSheet visible={typeOpen} onClose={() => setTypeOpen(false)} title="Leave type">
        {(bal?.balances || []).map((x, i) => {
          const left = x.unlimited ? 'No limit' : `${num(Number(x.balance) - Number(x.pending || 0))} left`;
          const zero = !x.unlimited && Number(x.balance) - Number(x.pending || 0) <= 0;
          return (
            <Pressable key={x.code} onPress={() => { set('type', x.code); setTypeOpen(false); }} accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderTopWidth: i ? 1 : 0, borderTopColor: C.lineSoft }}>
              <TypeTag code={x.code} /><T w={600} style={{ flex: 1 }}>{x.name}</T><T w={600} size={13} color={zero ? RED : GREEN}>{zero && !x.exempt ? '0' : left}</T>
              {f.type === x.code && <Icon name="check" size={18} color={C.primary} />}
            </Pressable>
          );
        })}
      </BottomSheet>
    </Page>
  );
}

// ---- Request comp-off ------------------------------------------------------------------------

export function ApplyCompoff() {
  const os = useOS();
  const [f, setF] = useState({ date: '', day_type: 'full', reason: '' });
  const [errs, setErrs] = useState({});
  const [pick, setPick] = useState(false);
  const [co, setCo] = useState(null);
  useEffect(() => { if (os.S) api('hr/leave/compoff').then(setCo).catch(() => {}); }, [os.S]);
  const set = (k, v) => { setF(p => ({ ...p, [k]: v })); setErrs(e => ({ ...e, [k]: '' })); };
  const save = useSubmit(async () => {
    const e = {};
    if (!f.date) e.date = 'Pick the day you worked.';
    if (!f.reason.trim()) e.reason = 'Add a reason.';
    setErrs(e);
    if (Object.values(e).some(Boolean)) throw Error('Fix the fields marked in red.');
    try {
      const r = await api('hr/leave/compoff', f);
      await os.refresh(); os.toast(`${r.code} sent to ${r.approver_name} for approval.`); goBack();
    } catch (err) { setErrs({ date: err.message }); throw err; }
  });
  if (!os.S) return <Loading />;
  return (
    <Page header={<Bar title="Request comp-off" />}>
      <Small style={{ paddingHorizontal: 20 }}>For a week off or holiday you worked.</Small>
      <Card style={{ marginHorizontal: 20, marginTop: 8, overflow: 'hidden' }}>
        <Sec first><BigDate label="Day you worked" req value={f.date} onPress={() => setPick(true)} error={!!errs.date} /><ErrLine text={errs.date} /></Sec>
        <Sec><Row style={{ alignItems: 'stretch', gap: 12 }}>
          <View style={{ flex: 1.4 }}><Label text="Day type" req /><Row style={{ gap: 14, marginTop: 4, flexWrap: 'wrap' }}>
            <Opt label="Full day" on={f.day_type === 'full'} onPress={() => set('day_type', 'full')} />
            <Opt label="Half day" on={f.day_type === 'half'} onPress={() => set('day_type', 'half')} />
          </Row></View>
          <DaysCount n={f.day_type === 'half' ? 0.5 : f.date ? 1 : 0} />
        </Row></Sec>
        <Sec>
          <Label text="Reason" req />
          <TextInput multiline value={f.reason} onChangeText={v => set('reason', v)} placeholder="What did you work on?" placeholderTextColor={C.faint} accessibilityLabel="Reason"
            style={{ marginTop: 6, minHeight: 84, borderWidth: 1, borderColor: errs.reason ? '#d9826a' : C.input, borderRadius: 12, padding: 12, fontFamily: F[400], fontSize: 16, color: C.ink, textAlignVertical: 'top' }} />
          <ErrLine text={errs.reason} />
        </Sec>
      </Card>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><Card style={{ padding: 12, backgroundColor: C.bg }}><Small>Once approved, the days are added to your comp-off balance. They expire {co?.expiry_days || 60} days after the day you worked.</Small></Card></View>
      <View style={{ paddingHorizontal: 20, paddingTop: 16 }}>
        <Btn variant="primary" icon="check" label="Send for approval" full busy={save.busy} onPress={save.run} />
        <FormError error={save.error && !Object.values(errs).some(Boolean) ? save.error : ''} />
      </View>
      <CalendarModal visible={pick} title="Day you worked" value={f.date} onClose={() => setPick(false)} onPick={d => set('date', d)} />
    </Page>
  );
}

// ---- Leave detail ----------------------------------------------------------------------------

export function Avatar({ initials, status }) {
  const badge = { approved: ['#2e8b57', 'check'], pending: ['#e08a2e', 'clock'], rejected: [BRIGHT_RED, 'x'] }[status];
  return (
    <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.avatar, alignItems: 'center', justifyContent: 'center' }}>
      <T w={700} size={14} color={C.avatarText}>{initials}</T>
      {badge && <View style={{ position: 'absolute', right: -3, bottom: -3, width: 20, height: 20, borderRadius: 10, backgroundColor: badge[0], borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}><Icon name={badge[1]} size={11} color="#fff" width={3} /></View>}
    </View>
  );
}

export function LeaveDetail() {
  const os = useOS();
  const { id } = useLocalSearchParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => { if (!os.S) return; try { setD(await api('hr/leave/requests/' + id)); setError(''); } catch (e) { setError(e.message); } }, [id, os.S]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  if (!os.S || !d) return error ? <LoadError error={error} retry={load} /> : <Loading />;
  const st = STATUS[d.status] || ['nt', d.status];
  const del = async () => {
    if (!(await confirm(`Delete ${d.code}?`, 'The request is removed and approvers stop seeing it. This cannot be undone.', 'Delete'))) return;
    const out = await os.act(() => api(`hr/leave/requests/${d.id}/decision`, { action: 'delete' }), `${d.code} deleted.`);
    if (out) goBack();
  };
  const date = (v, label) => { const [n, my, wd] = dayBits(v); return <View style={{ flex: 1 }}><T w={600} size={12} color={C.muted}>{label}</T><Row style={{ gap: 8, marginTop: 4 }}><T w={700} size={44} lh={48} ls={-1.6}>{n}</T><View><T w={700} size={14} lh={17}>{my}</T><Small>{wd}</Small></View></Row></View>; };
  const kindTitle = d.kind === 'compoff' ? 'Comp-off request' : d.kind === 'cancel' ? `Cancellation of ${d.parent_code}` : 'Leave type';
  return (
    <Page onRefresh={load} header={<Bar title={d.code} />}>
      <Row style={{ paddingHorizontal: 20, gap: 8, flexWrap: 'wrap' }}><Badge tone={st[0]} text={st[1]} />{d.cancel_pending && <Badge tone="pd" text="Cancel pending" />}<Small>Applied {stamp(d.created_at)}</Small></Row>
      <Card style={{ marginHorizontal: 20, marginTop: 12, overflow: 'hidden' }}>
        <Sec first><T w={600} size={12} color={C.muted}>{kindTitle}</T><Row style={{ gap: 8, marginTop: 4 }}><TypeTag code={d.type} /><T w={700} size={16}>{d.type_name}</T></Row>{!os.S.user || d.mine ? null : <Small style={{ marginTop: 4 }}>{d.employee_name}</Small>}</Sec>
        <Sec><Row style={{ gap: 10, alignItems: 'flex-end' }}>{date(d.from_date, d.kind === 'compoff' ? 'Worked on' : 'From')}{d.kind !== 'compoff' && <><View style={{ paddingBottom: 12 }}><Icon name="arrow" size={22} color={C.info} /></View>{date(d.to_date, 'To')}</>}</Row></Sec>
        <Sec><Row style={{ alignItems: 'stretch', gap: 12 }}>
          <View style={{ flex: 1.4 }}><T w={600} size={12} color={C.muted}>Day type</T><Row style={{ gap: 14, marginTop: 4, flexWrap: 'wrap' }}><Opt label="Full day" on={d.day_type !== 'half'} off={d.day_type === 'half'} /><Opt label="Half day" on={d.day_type === 'half'} off={d.day_type !== 'half'} /></Row></View>
          <DaysCount n={d.days} />
        </Row></Sec>
        <Sec><T w={600} size={12} color={C.muted}>Reason</T><T style={{ marginTop: 2 }}>{d.reason || '—'}</T></Sec>
        {!!d.contact_phone && <Sec><T w={600} size={12} color={C.muted}>Contact while away</T><T style={{ marginTop: 2 }}>{d.contact_phone}{d.contact_address ? '\n' + d.contact_address : ''}</T></Sec>}
      </Card>
      <T w={600} size={12} color={C.muted} style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>Approval</T>
      <Card style={{ marginHorizontal: 20 }}>
        {d.timeline.map((a, i) => {
          const col = { approved: GREEN, pending: '#9a4a07', rejected: RED, waiting: C.muted, skipped: C.faint }[a.status];
          const txt = { approved: `Approved · ${stamp(a.decided_at)}`, pending: 'Waiting for approval', rejected: `Rejected · ${stamp(a.decided_at)}`, waiting: 'Next, after the step above', skipped: 'Not needed' }[a.status];
          return (
            <View key={a.step} style={{ flexDirection: 'row', gap: 12, padding: 16, borderTopWidth: i ? 1 : 0, borderTopColor: C.lineSoft }}>
              <Avatar initials={a.initials} status={a.status} />
              <View style={{ flex: 1 }}>
                <T w={700}>{a.name} <T size={12.5} color={C.muted}>· {a.role}</T></T>
                <T w={600} size={13.5} color={col} style={{ marginTop: 2 }}>{txt}</T>
                {!!a.decided_by_name && <Small>By {a.decided_by_name}</Small>}
                {!!a.remark && <View style={{ marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: a.status === 'rejected' ? '#ffece8' : C.bg }}><T size={13.5} color={a.status === 'rejected' ? '#7d2c1b' : C.body}>“{a.remark}”</T></View>}
              </View>
            </View>
          );
        })}
      </Card>
      {d.status === 'rejected' && <Small style={{ paddingHorizontal: 20, paddingTop: 12 }}>A rejection ends the request. No days were deducted.</Small>}
      {d.can_decide && <View style={{ paddingHorizontal: 20, paddingTop: 18 }}><Btn variant="primary" icon="check" label="Approve or reject" full onPress={() => go('/leave-approvals')} /></View>}
      {d.can_request_cancel && <View style={{ paddingHorizontal: 20, paddingTop: 18 }}><Btn icon="undo" label="Request cancellation" full onPress={() => openSheet('leave-cancel', { k: os.stash(d) })} /></View>}
      {d.can_delete && <View style={{ paddingHorizontal: 20, paddingTop: 18 }}>
        <Btn icon="trash" label="Delete request" full color={RED} onPress={del} />
        <Small center style={{ marginTop: 8 }}>You can delete it while it is still pending.</Small>
      </View>}
    </Page>
  );
}

// ---- Approvals (approvers) -------------------------------------------------------------------

export function LeaveApprovals() {
  const os = useOS();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(0);
  const load = useCallback(async () => { if (!os.S) return; try { setD(await api('hr/leave/approvals')); setError(''); } catch (e) { setError(e.message); } }, [os.S]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  if (!os.S || !d) return error ? <LoadError error={error} retry={load} /> : <Loading />;
  const approve = async r => {
    setBusy(r.id);
    const out = await os.act(() => api(`hr/leave/requests/${r.id}/decision`, { action: 'approve' }),
      o => (o.status === 'approved' ? `${r.code} approved.` : `${r.code} approved. Sent to ${o.approver_name}.`));
    setBusy(0);
    if (out) load();
  };
  return (
    <Page onRefresh={load} header={<Bar title="Approvals" />}>
      <Small style={{ paddingHorizontal: 20 }}>Leave, cancellation and comp-off requests waiting for you.</Small>
      <View style={{ paddingTop: 14 }}><StatusChips items={[['w', 'Waiting', d.waiting], ['d', 'Done this month', d.done_this_month]]} value="w" onChange={() => {}} /></View>
      {!!error && <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><ErrorCard error={error} retry={load} /></View>}
      {d.requests.length === 0 ? <View style={{ padding: 20 }}><Empty text="Nothing waiting" sub="New requests from your team appear here." /></View> : d.requests.map(r => (
        <Card key={r.id} style={{ marginHorizontal: 20, marginTop: 12, padding: 16 }}>
          <Row style={{ gap: 12 }}>
            <Avatar initials={r.employee_name.split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase()} />
            <View style={{ flex: 1, minWidth: 0 }}><T w={700} numberOfLines={1}>{r.employee_name}</T><Small>{r.kind === 'cancel' ? 'Cancellation' : r.kind === 'compoff' ? 'Comp-off' : 'Leave'}{r.steps > 1 ? ` · step ${r.step_now} of ${r.steps}` : ''}</Small></View>
            <Code text={r.code} />
          </Row>
          <Row style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}><TypeTag code={r.type} days={r.days} />{r.day_type === 'half' && <Badge tone="pr" text="Half day" />}<T w={600} size={13.5} color="#1f6363">{r.from_date === r.to_date ? dmy(r.from_date) : `${dmy(r.from_date)} › ${dmy(r.to_date)}`}</T></Row>
          <Pressable onPress={() => go('/leave-detail?id=' + r.id)}><T style={{ marginTop: 8 }}>{r.reason || '—'}</T><T w={600} size={13} color={C.activeText} style={{ marginTop: 4 }}>View details</T></Pressable>
          <Row style={{ gap: 10, marginTop: 14 }}>
            <Btn icon="x" label="Reject" color={RED} style={{ flex: 1 }} onPress={() => openSheet('leave-reject', { k: os.stash(r) })} />
            <Btn variant="primary" icon="check" label="Approve" busy={busy === r.id} style={{ flex: 1 }} onPress={() => approve(r)} />
          </Row>
        </Card>
      ))}
    </Page>
  );
}

// ---- Sheets: reject with remark, request cancellation ---------------------------------------

export function RejectSheet({ r }) {
  const os = useOS();
  const [note, setNote] = useState('');
  const save = useSubmit(async () => {
    await api(`hr/leave/requests/${r.id}/decision`, { action: 'reject', note });
    await os.refresh(); goBack(); os.toast(`${r.code} rejected.`);
  });
  if (!r) return null;
  return (
    <Sheet title={`Reject ${r.code}?`}
      footer={<><Btn label="Back" style={{ flex: 1 }} onPress={() => goBack()} /><Btn label="Reject request" icon="x" busy={save.busy} style={{ flex: 1.4, backgroundColor: '#b23a26', borderColor: '#b23a26' }} color="#fff" onPress={save.run} /></>}>
      <Small>{`${r.employee_name} · ${r.type} · ${num(r.days)} day(s). They see your remark.`}</Small>
      <View><Label text="Remark (optional)" />
      <TextInput multiline value={note} onChangeText={setNote} accessibilityLabel="Remark" placeholder="Why it can't be approved" placeholderTextColor={C.faint}
        style={{ marginTop: 6, minHeight: 90, borderWidth: 1, borderColor: C.input, borderRadius: 12, padding: 12, fontFamily: F[400], fontSize: 16, color: C.ink, textAlignVertical: 'top' }} /></View>
      <FormError error={save.error} />
    </Sheet>
  );
}

export function CancelSheet({ r }) {
  const os = useOS();
  const [reason, setReason] = useState('');
  const save = useSubmit(async () => {
    const out = await api(`hr/leave/requests/${r.id}/cancel-request`, { reason });
    await os.refresh(); goBack(); os.toast(`${out.code} sent to ${out.approver_name} for approval.`);
  });
  if (!r) return null;
  return (
    <Sheet title={`Cancel ${r.code}?`}
      footer={<><Btn label="Keep leave" style={{ flex: 1 }} onPress={() => goBack()} /><Btn variant="primary" icon="undo" label="Request cancellation" busy={save.busy} style={{ flex: 1.6 }} onPress={save.run} /></>}>
      <Small>{`${r.type} · ${dmy(r.from_date)} › ${dmy(r.to_date)} · ${num(r.days)} day(s). It goes to the same approvers; once approved, the days come back to your balance.`}</Small>
      <View><Label text="Reason (optional)" />
      <TextInput multiline value={reason} onChangeText={setReason} accessibilityLabel="Reason" placeholder="Plans changed" placeholderTextColor={C.faint}
        style={{ marginTop: 6, minHeight: 80, borderWidth: 1, borderColor: C.input, borderRadius: 12, padding: 12, fontFamily: F[400], fontSize: 16, color: C.ink, textAlignVertical: 'top' }} /></View>
      <FormError error={save.error} />
    </Sheet>
  );
}

