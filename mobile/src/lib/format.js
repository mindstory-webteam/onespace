// Formatting helpers. Same behaviour as the web dashboard's lib/format.js.
export const labels = { mywork: 'My work', monthly: 'Monthly delivery', attention: 'Needs attention', approvals: 'Approvals', billing: 'Monthly billing', profile: 'My profile', audit: 'Audit trail', home: 'Overview', clients: 'Clients', work: 'Delivery', campaigns: 'Performance', agreements: 'Agreements', funds: 'Client funds', reports: 'Reports', team: 'People', time: 'Time', settings: 'Settings' };
export const statusMap = { client: ['active', 'paused', 'archived'], project: ['draft', 'active', 'paused', 'completed', 'archived'], task: ['planned', 'in_progress', 'internal_review', 'internal_approved', 'client_review', 'changes_requested', 'approved', 'published', 'archived'], campaign: ['draft', 'active', 'paused', 'ended', 'archived'], agreement: ['draft'], report: ['draft'], connection: ['configured', 'disabled'], automation: ['active', 'paused'] };
export const roleNames = { onespace_admin: 'Main Admin', onespace_hr: 'HR', onespace_manager: 'Team Head', onespace_member: 'Team Member', onespace_finance: 'Finance only', onespace_client: 'Client' };
export const ROLE_LABEL = { admin: 'Main Admin', hr: 'HR', head: 'Team Head', member: 'Team Member', client: 'Client' };
export const CHANNELS = ['Organic', 'Performance', 'Website', 'Video', 'Design', 'Operations'];
export const SCOPE_STREAMS = ['Organic', 'Performance', 'Video', 'Website', 'Design', 'Operations'];

export const taskCode = r => r.task_code || 'OS-' + String(r.id).padStart(5, '0');
export const title = s => String(s ?? '').replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
export const initials = n => String(n || '').split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase();
export const opts = list => list.map(o => (Array.isArray(o) ? o : [o, title(o)]));
export const uniq = a => Array.from(new Set(a));

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthLong = ym => { const [y, m] = String(ym).split('-'); return (LONG_MONTHS[+m - 1] || '') + ' ' + y; };

export function makeFormat(S) {
  const currency = () => S?.settings?.currency || 'INR';
  const money = n => {
    const v = (+n || 0) / 100;
    try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency(), maximumFractionDigits: 2 }).format(v); }
    catch { return currency() + ' ' + v.toFixed(2); }
  };
  const today = () => {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: S?.settings?.timezone || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
    catch { return localToday(); }
  };
  // "1 Dec" — built by hand so it is identical on Hermes, iOS, Android and web.
  const date = d => {
    if (!d) return 'No date';
    const [, m, day] = String(d).slice(0, 10).split('-');
    return m ? `${+day} ${MONTHS[+m - 1]}` : String(d);
  };
  const records = t => (S?.records || []).filter(r => r.type === t);
  const record = id => (S?.records || []).find(r => r.id === +id);
  const clientName = id => record(id)?.title || 'No client';
  const person = id => (S?.team || []).find(u => u.id === +id)?.name || 'Unassigned';
  const deliverableOptions = current => uniq([...(S?.settings?.deliverable_types || 'Social media creative\nConcept video\nAnchor video\nBasic SEO\nAdvanced SEO\nOther').split('\n').filter(Boolean), ...(current ? [current] : [])]);
  const clientsOptions = () => [['', 'Choose client'], ...records('client').map(r => [r.id, r.title])];
  const teamOptions = () => [[0, 'Unassigned'], ...(S?.team || []).filter(u => !u.roles.includes('onespace_client')).map(u => [u.id, u.name])];
  return { currency, money, today, date, records, record, clientName, person, deliverableOptions, clientsOptions, teamOptions };
}

// Converts form numbers the way the web recordPayload() does.
const NUMBER_KEYS = ['estimate_minutes', 'hour_budget', 'renewal_day', 'revision', 'leads', 'conversions', 'impressions', 'clicks'];
export function dataValue(key, v) {
  if (key.endsWith('_minor')) return Math.round(Number(v || 0) * 100);
  if (NUMBER_KEYS.includes(key)) return Number(v || 0);
  return v;
}

export function csvQuote(v) {
  return '"' + String(v ?? '').replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"', '""') + '"';
}
export const csvText = rows => rows.map(r => r.map(csvQuote).join(',')).join('\r\n');

export const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
