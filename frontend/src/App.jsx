// Application shell: sign-in gate, sidebar, top bar, page routing (#hash), dialogs and toasts.
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import Login from './Login.jsx';
import { api, authCall, setCsrf } from './lib/api.js';
import { icons, initials, labels, makeFormat } from './lib/format.js';
import { Btn, OS, useOS as useOSValue } from './ui.jsx';
import logo from './mindstory-logo.png';
import { Home } from './pages/Home.jsx';
import { Clients } from './pages/Clients.jsx';
import { Work } from './pages/Work.jsx';
import { Campaigns, Agreements, Reports } from './pages/Records.jsx';
import { Funds } from './pages/Funds.jsx';
import { Team, TimePage } from './pages/People.jsx';
import { SettingsPage } from './pages/Settings.jsx';
import { ApprovalsPage } from './pages/Approvals.jsx';
import { BillingPage } from './pages/Billing.jsx';
import { ProfilePage } from './pages/Profile.jsx';
import { AuditPage } from './pages/Audit.jsx';
import { MyWork, Monthly, Attention } from './delivery/Pages.jsx';
import { AgreementPreview } from './dialogs/AgreementPreview.jsx';
import { DocumentsPage, HolidaysPage, OpinionsPage, PayrollPage, PayslipsPage } from './pages/Quick.jsx';
import { AdminPeopleStrip, AttendancePage, HeadHome, HRHome, LaterPage, LeavePage, MemberHome, MyTeamPage, ROLE_LABEL, RolesPage } from './pages/HR.jsx';

const freshUi = () => ({ query: '', clientFilter: '', statusFilter: '', channelFilter: '', workKindFilter: '', invoiceFilter: '', billingData: null, auditData: null });

export default function App() {
  const [phase, setPhase] = useState('loading');
  const [S, setS] = useState(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(() => location.hash.slice(1) || 'home');
  const [ui, setUiState] = useState(freshUi);
  const [view, setView] = useState('list');
  const [persist, setPersist] = useState({ billingMonth: '', billingClient: '', auditNumber: 1, auditActor: '', auditFrom: '', auditTo: '', deliveryMonth: '', deliveryClient: '' });
  const [modal, setModal] = useState(null);
  const [preview, setPreview] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toastState, setToastState] = useState({ text: '', cls: '' });
  const seq = useRef(0);
  const toastTimer = useRef(null);

  const load = useCallback(async () => {
    try {
      const data = await api('bootstrap');
      setCsrf(data.csrf);
      setS(data);
      setPhase('app');
    } catch (e) {
      if (e.status === 401) setPhase('login');
      else { setError(e.message); setPhase(e.code === 'portal_inactive' ? 'blocked' : 'error'); }
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const onHash = () => { setPage(location.hash.slice(1) || 'home'); setUiState(freshUi()); setMenuOpen(false); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const toast = useCallback((text, isError = false) => {
    setToastState({ text, cls: 'show' + (isError ? ' error' : '') });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastState(t => ({ ...t, cls: '' })), 5000);
  }, []);

  const refresh = useCallback(async () => {
    const data = await api('bootstrap');
    setCsrf(data.csrf);
    setS(data);
    return data;
  }, []);

  async function logout(e) {
    e?.preventDefault();
    try { await authCall('logout'); } catch { /* already signed out */ }
    setS(null); setModal(null); setPreview(null); setPhase('login');
    history.replaceState(null, '', location.pathname);
    setPage('home');
  }

  if (phase === 'loading') return <p className="loading">Opening Onespace…</p>;
  if (phase === 'login') return <Login onSignedIn={() => { setPhase('loading'); load(); }} />;
  if (phase === 'blocked') return <div className="load-error"><h1>Portal access</h1><p>{error}</p><button onClick={logout}>Sign out</button></div>;
  if (phase === 'error' || !S) return (
    <div className="load-error"><h1>Onespace could not open</h1><p>{error}</p><button onClick={() => location.reload()}>Try again</button>
      <p>If your session expired, reload the site home page to sign in with email OTP.</p></div>
  );

  const fmt = makeFormat(S);
  // Role-based menu: each role gets its own groups. Pages also check permissions on the server.
  const P = S.permissions, role = S.user.role;
  const groups = S.user.client
    ? [['', ['home', 'profile', ...['work', 'campaigns', 'agreements', 'funds', 'reports'].filter(p => !S.user.portal_sections || S.user.portal_sections.includes(({ work: 'task', campaigns: 'campaign', agreements: 'agreement', funds: 'funds', reports: 'report' })[p]))]]]
    : role === 'hr' ? [
      ['', ['home', 'approvals']],
      ['PEOPLE & HR', ['team', 'attendance', 'leave', 'payroll', 'documents', 'opinions', 'holidays', 'claims', 'time']],
      ['YOU', ['mywork', 'payslips', 'profile']],
    ] : role === 'head' ? [
      ['', ['home', 'mywork', 'approvals', 'attention']],
      ['MY TEAM', ['myteam', 'work', ...(P.manage ? ['monthly'] : []), 'attendance', 'leave', 'time']],
      ['AGENCY', ['clients', 'campaigns', ...(P.manage || P.finance ? ['agreements', 'reports'] : []), ...(P.finance ? ['funds', 'billing'] : [])]],
      ['YOU', ['payslips', 'documents', 'opinions', 'holidays', 'profile']],
    ] : role === 'member' ? [
      ['', ['home', 'mywork', 'approvals']],
      ['WORK', ['work', 'clients', 'time', ...(P.finance ? ['funds', 'billing', 'agreements', 'reports'] : [])]],
      ['YOU', ['attendance', 'leave', 'payslips', 'documents', 'opinions', 'holidays', 'profile']],
    ] : [
      ['', ['home', 'mywork', ...(P.manage ? ['monthly'] : []), 'attention', 'approvals']],
      ['YOUR AGENCY', ['clients', 'work', 'campaigns', ...(P.manage || P.finance ? ['agreements'] : []), ...(P.finance ? ['funds'] : []), ...(P.manage || P.finance ? ['billing', 'reports'] : [])]],
      ['PEOPLE & HR', [...(P.manage || P.team ? ['team'] : []), 'attendance', 'leave', 'payroll', 'documents', 'opinions', 'holidays', 'time']],
      ['SYSTEM', ['profile', ...(P.settings ? ['roles', 'audit', 'settings'] : [])]],
    ];
  const allowed = () => groups.flatMap(([, items]) => items);
  const nav = allowed();
  const current = nav.includes(page) ? page : 'home';

  const os = {
    S, ...fmt, page: current, ui, view, setView, persist,
    setUi: patch => setUiState(u => ({ ...u, ...patch })),
    setPersist: patch => setPersist(p => ({ ...p, ...patch })),
    allowed: nav, refresh, toast, logout,
    openDialog: (titleText, render, wide = false) => setModal({ seq: ++seq.current, title: titleText, render, wide }),
    closeDialog: () => setModal(null),
    openPreview: data => setPreview(data),
    closePreview: () => setPreview(null),
  };

  const pages = {
    home: Home, mywork: MyWork, monthly: Monthly, attention: Attention, approvals: ApprovalsPage, clients: Clients, work: Work,
    campaigns: Campaigns, agreements: Agreements, funds: Funds, billing: BillingPage, reports: Reports, team: Team, time: TimePage,
    profile: ProfilePage, audit: AuditPage, settings: SettingsPage,
    attendance: AttendancePage, leave: LeavePage, myteam: MyTeamPage, roles: RolesPage, payroll: PayrollPage, payslips: PayslipsPage, documents: DocumentsPage, opinions: OpinionsPage, holidays: HolidaysPage, claims: LaterPage, policies: LaterPage,
  };
  if (current === 'home' && !S.user.client) pages.home = { hr: HRHome, head: HeadHome, member: MemberHome }[role] || AdminHome;
  const Page = pages[current];
  const openTasks = fmt.records('task').filter(r => !['published', 'archived'].includes(r.status) && (role !== 'member' || r.assigned_to === S.user.id)).length;
  const approvalsWaiting = S.records.filter(r => r.data.approval?.status === 'pending' && r.data.approval.steps[r.data.approval.cursor]?.user_id === S.user.id).length + (S.hr?.leave_waiting || 0);

  async function timerAction(action) {
    try { await api('timer', { action }); await refresh(); toast(action === 'stop' ? 'Time saved.' : 'Timer discarded.'); }
    catch (e) { toast(e.message, true); }
  }

  return (
    <OS.Provider value={os}>
      <aside className={'sidebar' + (menuOpen ? ' open' : '')}>
        <a className="brand" href="#home"><span className="brand-symbol">o<span></span></span>onespace<span className="brand-period">.</span></a>
        <div className="agency-switch"><img className="agency-logo" src={logo} alt="Mindstory" /><div><strong>{S.settings.agency}</strong><small>{S.user.client ? 'Client portal' : 'Agency account'}</small></div><span className="muted">⌄</span></div>
        <nav aria-label="Main navigation">
          {groups.map(([cap, items]) => (
            <Fragment key={cap || 'main'}>
              {cap && <span className="nav-caption">{cap}</span>}
              {items.map(n => {
                const count = n === 'work' ? openTasks : n === 'approvals' ? approvalsWaiting : n === 'leave' ? (S.hr?.leave_waiting || 0) : n === 'documents' ? (S.hr?.quick?.documents || 0) : n === 'opinions' ? (S.hr?.quick?.opinions || 0) : 0;
                const later = ['claims', 'policies'].includes(n);
                return <a key={n} href={'#' + n} className={'nav-item ' + (current === n ? 'active' : '') + (later ? ' later' : '')}><span className="nav-icon">{icons[n]}</span>{n === 'team' && role === 'hr' ? 'Employees' : n === 'home' ? 'Dashboard' : labels[n]}{later ? <span className="nav-later">Later</span> : count ? <span className="nav-count">{count}</span> : null}</a>;
              })}
            </Fragment>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="quiet-note"><span className="green-dot"></span>One place. Clear progress.</div>
          <div className="profile">
            <a href="#profile" aria-label="My profile"><ProfileAvatar /></a>
            <div><strong>{S.user.name}</strong><small>{S.user.client ? 'Client' : ROLE_LABEL[role] || 'Team account'}{S.user.team ? ' · ' + S.user.team : ''}</small></div>
            <a className="logout" href="/" title="Sign out" onClick={logout}>Logout</a>
          </div>
        </div>
      </aside>
      <main>
        <div className="topbar">
          <Btn cls="icon-button mobile-menu" action="menu" aria-label="Toggle navigation" onClick={() => setMenuOpen(o => !o)}>☰</Btn>
          <div className="breadcrumb">{S.settings.agency} <span>/</span> <strong>{current === 'home' ? 'Dashboard' : labels[current]}</strong></div>
          <div className="top-actions">
            {S.timer && <><Btn action="stop-timer" cls="timer-pill" onClick={() => timerAction('stop')}><span className="green-dot"></span> Timer running · Stop</Btn><Btn action="discard-timer" cls="text-button" onClick={() => timerAction('discard')}>Discard</Btn></>}
            <span className="top-date">{fmt.date(fmt.today())}</span>{!S.user.client && <span className="role-pill">{ROLE_LABEL[role]}</span>}<span className="avatar">{initials(S.user.name)}</span>
          </div>
        </div>
        <div className="page"><Page key={current} /></div>
        <footer>onespace <span>By Mindstory · Made for meaningful work.</span><small>v{S.version}</small></footer>
      </main>
      <Modal modal={modal} onClosed={() => setModal(null)} />
      {preview && <AgreementPreview data={preview} />}
      <div id="toast" role="status" aria-live="polite" className={toastState.cls}>{toastState.text}</div>
    </OS.Provider>
  );
}

export function ProfileAvatar() {
  const { S } = useOSValue();
  return S.profile?.photo
    ? <img className="avatar profile-photo" src={S.profile.photo} alt={S.user.name} />
    : <span className="avatar dark">{initials(S.user.name)}</span>;
}


function ModalBody({ render }) { return render(); }

function Modal({ modal, onClosed }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (modal) {
      if (!d.open) d.showModal();
      d.querySelector('input,textarea,select,button')?.focus();
    } else if (d.open) d.close();
  }, [modal?.seq, modal]);
  const close = () => onClosed();
  return (
    <dialog id="modal" aria-label="Record editor" className={modal?.wide ? 'wide' : ''} ref={ref}
      onClose={() => { if (!ref.current?.open) onClosed(); }}>
      {modal && <>
        <div className="modal-heading"><h2>{modal.title}</h2><Btn action="close" cls="icon-button" aria-label="Close" onClick={close}>×</Btn></div>
        <ModalBody key={modal.seq} render={modal.render} />
      </>}
    </dialog>
  );
}

// Main Admin dashboard: the full agency overview plus today's people, leave and own punch card.
function AdminHome() {
  return <><Home /><AdminPeopleStrip /></>;
}
