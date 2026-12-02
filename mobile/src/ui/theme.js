// Design tokens for the approved "Option B · Light & fresh" mobile design.
export const C = {
  bg: '#f7f8fa', paper: '#ffffff', ink: '#1b1d21', body: '#3d4148', muted: '#666b73', faint: '#a7abb2',
  line: '#eceef1', lineSoft: '#f1f2f4', input: '#dfe2e6',
  primary: '#c4520a', brand: '#f58220', active: '#fff0e4', activeLine: '#f2b98a', activeText: '#b04a09',
  highlight: '#fff0e4', highlightLine: '#f6d2b3', highlightText: '#6a4a32',
  calm: '#2f8a4a', calmBg: '#e8f5ec', calmLine: '#cde8d5', calmText: '#22693a', progress: '#c4520a',
  mono: '#fff0e4', monoLine: '#fff0e4', monoText: '#9a4a07', avatar: '#eef0f3', avatarText: '#3d4148',
  signin: '#fff0e4', late: '#a23c25', danger: '#a23c25', track: '#f1f2f4', column: '#eef0f3', grab: '#d5d8dd',
  peach: '#fff0e4', peachText: '#6a4a32', info: '#2f55a8', infoBg: '#eaf1ff',
};

export const BADGE = {
  ok: ['#e8f5ec', '#22693a'], pr: ['#eaf1ff', '#2f55a8'], rv: ['#fff4d6', '#7a5600'],
  ch: ['#ffece8', '#a23c25'], pd: ['#fff0e4', '#9a4a07'], nt: ['#f1f2f4', '#50555c'],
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

export const F = { 400: 'DMSans_400Regular', 500: 'DMSans_500Medium', 600: 'DMSans_600SemiBold', 700: 'DMSans_700Bold' };
export const R = { card: 16, button: 12, sheet: 24, chip: 10 };
