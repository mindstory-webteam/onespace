// Business rules shared by screens. Each function mirrors the web dashboard exactly so the
// mobile app shows the same buttons and warnings for the same data. The server enforces
// every rule again; these only decide what to offer.

export const defaultCfg = { version: 1, templates: [], working_days: [1, 2, 3, 4, 5], saturdays_off: [], holidays: [], leave: [] };
export const cfgOf = S => S.delivery_config || defaultCfg;
export const staffOf = S => [[0, 'Choose person'], ...S.team.filter(u => !u.roles.includes('onespace_client')).map(u => [u.id, u.name])];
export const canPlan = r => !['published', 'archived', 'client_review', 'approved', 'internal_approved'].includes(r.status) && r.data.approval?.status !== 'pending';
export const completed = r => ['published', 'archived'].includes(r.status);
export const ready = (s, p) => s.kind === 'work' && s.status !== 'done' && (s.depends || []).every(id => p.steps.find(t => t.id === id)?.status === 'done') && !p.blocker && !!p.released_at;

export function risk(os, r) {
  if (completed(r)) return [];
  const p = r.data.delivery, notes = [], cfg = cfgOf(os.S), today = os.today();
  if (!p || p.state === 'unplanned') notes.push('Needs a monthly plan');
  if (p?.calendar_version && p.calendar_version !== cfg.version) notes.push('Calendar / workflow defaults changed; review this plan');
  if (p?.state === 'planned') notes.push('Plan is waiting for release');
  if (p?.blocker) notes.push(`Waiting on ${p.blocker.waiting_on} · follow up ${os.date(p.blocker.follow_up)}`);
  if (r.due_date && r.due_date < today) notes.push('Delivery target overdue');
  for (const s of p?.steps || []) {
    if (s.status === 'done') continue;
    if (s.due_date < today) notes.push(s.label + ' is overdue');
    if (cfg.leave.some(l => +l.user_id === +s.user_id && l.from <= s.due_date && l.to >= s.start_date)) notes.push(s.label + ' overlaps team leave');
  }
  if (r.status === 'client_review') notes.push('Waiting for explicit client approval');
  return [...new Set(notes)];
}

// Which sections a person may open (allowed() in the web App.jsx).
export function allowedPages(S) {
  const P = S.permissions;
  if (S.user.client) {
    return ['home', 'profile', ...['work', 'campaigns', 'agreements', 'funds', 'reports'].filter(p => !S.user.portal_sections || S.user.portal_sections.includes(({ work: 'task', campaigns: 'campaign', agreements: 'agreement', funds: 'funds', reports: 'report' })[p]))];
  }
  const fin = P.finance ? ['funds', 'billing'] : [];
  // Role-based pages (the same groups as the web sidebar). The server checks every action too.
  switch (S.user.role) {
    case 'hr': return ['home', 'approvals', 'team', 'attendance', 'leave', 'payroll', 'payslips', 'documents', 'opinions', 'holidays', 'time', 'mywork', 'profile'];
    case 'head': return ['home', 'mywork', 'approvals', 'attention', 'myteam', 'work', ...(P.manage ? ['monthly'] : []), 'attendance', 'leave', 'time',
      'clients', 'campaigns', ...(P.manage || P.finance ? ['agreements', 'reports'] : []), ...fin, 'payslips', 'documents', 'opinions', 'holidays', 'profile'];
    case 'member': return ['home', 'mywork', 'approvals', 'work', 'clients', 'time', ...(P.finance ? ['agreements', 'reports', ...fin] : []), 'attendance', 'leave', 'payslips', 'documents', 'opinions', 'holidays', 'profile'];
    default: return ['home', 'mywork', ...(P.manage ? ['monthly'] : []), 'attention', 'approvals', 'clients', 'work', 'campaigns',
      ...(P.manage || P.finance ? ['agreements'] : []), ...(P.finance ? ['funds'] : []), ...(P.manage || P.finance ? ['billing'] : []),
      ...(P.manage || P.finance ? ['reports'] : []), ...(P.manage || P.team ? ['team'] : []), 'attendance', 'leave', 'payroll', 'payslips', 'documents', 'opinions', 'holidays', 'time', 'profile',
      ...(P.settings ? ['roles', 'audit', 'settings'] : [])];
  }
}

export function canEdit(S, r) {
  return !S.user.client && (S.permissions.manage || (S.permissions.finance && ['agreement', 'report'].includes(r.type)) || (r.type === 'task' && r.assigned_to === S.user.id));
}

// Workflow actions available on a record (WorkflowButtons in the web Details dialog).
export function workflowActions(S, r) {
  if (S.user.client || !['agreement', 'project', 'task', 'report'].includes(r.type)) return [];
  const a = r.data.approval, allowed = canEdit(S, r), dl = r.data.delivery, out = [];
  if (allowed && !(r.type === 'task' && dl && (!dl.released_at || dl.steps.some(s => s.kind === 'work' && s.status !== 'done') || dl.blocker)) && (!a || a.status !== 'pending')
    && (['draft', 'changes_requested'].includes(r.status) || (r.type === 'project' && r.status === 'paused') || (r.type === 'task' && ['in_progress', 'internal_review'].includes(r.status)))
    && !(r.type === 'agreement' && r.data.document_hash)) out.push({ kind: 'submit', label: 'Submit for approval', primary: true });
  if (a?.status === 'pending') {
    if (a.steps[a.cursor]?.user_id === S.user.id) out.push({ kind: 'approve', label: 'Approve step', primary: true }, { kind: 'changes', label: 'Request changes' });
    if (S.permissions.manage || a.submitted_by === S.user.id) out.push({ kind: 'withdraw', label: 'Withdraw', text: true });
  }
  if (allowed && r.status === 'internal_approved') {
    const kind = ({ project: 'activate', report: 'publish' })[r.type] || 'share';
    out.push({ kind, label: ({ agreement: 'Share in client portal', project: 'Activate engagement', task: 'Share for client review', report: 'Publish report' })[r.type], primary: true },
      { kind: 'reopen', label: 'Reopen for changes', text: true });
  }
  return out;
}

export function editState(S, r) {
  const d = r.data;
  const editable = !S.user.client && (S.permissions.manage || S.permissions.finance || S.permissions.settings || (r.type === 'task' && r.assigned_to === S.user.id));
  const locked = (['agreement', 'report'].includes(r.type) && !['draft', 'changes_requested'].includes(r.status)) || (r.type === 'agreement' && !!d.document_hash) || d.approval?.status === 'pending' || r.status === 'internal_approved';
  return { editable, locked, canRevise: editable && locked && ['agreement', 'report'].includes(r.type) && r.status !== 'pending_approval' };
}

// Records that need a decision (Home "Decisions waiting").
export const reviewsOf = S => S.records.filter(r => r.status === 'sent' || r.data.approval?.status === 'pending' || r.status === 'internal_approved' || (r.type === 'task' && ['internal_review', 'client_review'].includes(r.status)));
export const reviewLabel = r => (r.status === 'sent' ? 'Agreement acceptance' : r.status === 'client_review' ? 'Client approval' : r.status === 'internal_approved' ? 'Ready to share / activate' : 'Internal approval');

export function taskStages(status = 'planned') {
  return [status, ...({ planned: ['in_progress', 'archived'], in_progress: ['internal_review', 'archived'], internal_review: ['changes_requested', 'archived'], internal_approved: [], client_review: ['changes_requested', 'archived'], changes_requested: ['in_progress', 'internal_review', 'archived'], approved: ['published', 'archived'], published: ['archived'], archived: ['planned'] }[status] || [])];
}

export const APPROVAL_MODULES = { agreement: 'Agreements', project: 'Committed scope', task: 'Delivery review', report: 'Reports' };
export const EVIDENCE_KINDS = ['published_url', 'output_url', 'screenshot', 'actual_date', 'completion_note', 'activities'];
export const TEMPLATE_VARS = ['agency_name', 'party_name', 'party_address', 'party_email', 'start_date', 'end_date', 'service_scope', 'deliverables', 'fee', 'payment_terms'];
