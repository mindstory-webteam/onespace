// Design tokens shared with the approved mobile designs (Onespace dashboard design system).
export const C = {
  bg: '#f8f7f5', paper: '#ffffff', ink: '#292929', body: '#3f474c', muted: '#6b6b6b', faint: '#a39d96',
  line: '#e8e5e1', lineSoft: '#efece8', input: '#e0ddd8',
  primary: '#c35408', brand: '#f58220', active: '#fff0e2', activeLine: '#f3d3b5', activeText: '#9c4205',
  highlight: '#fff4e9', highlightLine: '#f3dfcc', highlightText: '#6b4a2a',
  calm: '#73947f', calmBg: '#f4f9f2', calmLine: '#d9e4d8', calmText: '#3f6146', progress: '#93ac99',
  mono: '#f6f4ef', monoLine: '#e6e4df', monoText: '#5f5a52', avatar: '#f0eae2', avatarText: '#5b5f64',
  signin: '#f8f4ef', late: '#a1573f', danger: '#8f5646', track: '#f0efec', column: '#f1efec', grab: '#dedad4',
};

export const BADGE = {
  ok: ['#edf4ee', '#3f6146'], pr: ['#eef1fa', '#4f5f8a'], rv: ['#faf2e6', '#7d5f24'],
  ch: ['#f8eeea', '#8f5646'], pd: ['#fff0dc', '#8a5208'], nt: ['#f1efec', '#5f5a55'],
};

// Status → badge tone, following the dashboard stylesheet's .badge.<status> rules.
const TONES = {
  ok: ['active', 'approved', 'accepted', 'published', 'deposit', 'current', 'completed', 'internal_approved', 'done', 'sent_ok', 'configured_ok', 'invoiced', 'approve'],
  pr: ['in_progress', 'project', 'configured', 'released', 'planned_ok'],
  rv: ['client_review', 'sent', 'retainer', 'additional_billable', 'waiting'],
  pd: ['pending_approval', 'internal_review', 'pending', 'to_invoice', 'planned_plan'],
  ch: ['changes_requested', 'declined', 'failed', 'refund', 'tax', 'blocked', 'changes', 'returned', 'withdrawn'],
};
export const toneOf = s => Object.keys(TONES).find(k => TONES[k].includes(s)) || 'nt';

export const F = { 400: 'Inter_400Regular', 500: 'Inter_500Medium', 600: 'Inter_600SemiBold', 700: 'Inter_700Bold' };
export const R = { card: 12, button: 10, sheet: 22, chip: 18 };
