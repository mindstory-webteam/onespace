// Formatting helpers, identical in behaviour to the original app.js.
export const icons = { payslips: '₹', documents: '▤', opinions: '◌', holidays: '☼', attendance: '◴', leave: '☘', myteam: '♧', roles: '⚿', payroll: '₹', claims: '▭', policies: '▤', mywork: '◷', monthly: '▦', attention: '!', approvals: '✓', billing: '₹', profile: '◉', audit: '≡', home: '▦', clients: '◉', work: '☷', campaigns: '↗', agreements: '▤', funds: '▥', reports: '▧', team: '♧', time: '◷', settings: '⚙' };
export const labels = { payslips: 'Payslips', documents: 'Documents', opinions: 'Opinions', holidays: 'Holidays', attendance: 'Attendance', leave: 'Leave', myteam: 'My team', roles: 'Roles & permissions', payroll: 'Payroll', claims: 'Claims', policies: 'Policies', mywork: 'My work', monthly: 'Monthly delivery', attention: 'Needs attention', approvals: 'Approvals', billing: 'Monthly billing', profile: 'My profile', audit: 'Audit trail', home: 'Overview', clients: 'Clients', work: 'Delivery', campaigns: 'Performance', agreements: 'Agreements', funds: 'Client funds', reports: 'Reports', team: 'People', time: 'Time', settings: 'Settings' };
export const statusMap = { client: ['active', 'paused', 'archived'], project: ['draft', 'active', 'paused', 'completed', 'archived'], task: ['planned', 'in_progress', 'internal_review', 'internal_approved', 'client_review', 'changes_requested', 'approved', 'published', 'archived'], campaign: ['draft', 'active', 'paused', 'ended', 'archived'], agreement: ['draft'], report: ['draft'], connection: ['configured', 'disabled'], automation: ['active', 'paused'] };
export const roleNames = { onespace_admin: 'Main Admin', onespace_hr: 'HR', onespace_manager: 'Team Head', onespace_member: 'Team Member', onespace_finance: 'Finance only', onespace_client: 'Client' };

export const taskCode = r => r.task_code || 'OS-' + String(r.id).padStart(5, '0');
export const title = s => String(s || '').replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
export const initials = n => String(n || '').split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase();

export function makeFormat(S) {
  const currency = () => S?.settings.currency || 'INR';
  const money = n => new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency(), maximumFractionDigits: 2 }).format((+n || 0) / 100);
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: S?.settings.timezone || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const date = d => d ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'No date';
  const records = t => (S?.records || []).filter(r => r.type === t);
  const record = id => (S?.records || []).find(r => r.id === +id);
  const clientName = id => record(id)?.title || 'No client';
  const person = id => (S?.team || []).find(u => u.id === +id)?.name || 'Unassigned';
  const deliverableOptions = current => Array.from(new Set([...(S.settings.deliverable_types || 'Social media creative\nConcept video\nAnchor video\nBasic SEO\nAdvanced SEO\nOther').split('\n'), ...(current ? [current] : [])]));
  const clientsOptions = () => [['', 'Choose client'], ...records('client').map(r => [r.id, r.title])];
  const teamOptions = () => [[0, 'Unassigned'], ...S.team.filter(u => !u.roles.includes('onespace_client')).map(u => [u.id, u.name])];
  return { currency, money, today, date, records, record, clientName, person, deliverableOptions, clientsOptions, teamOptions };
}

// Form helpers mirroring values() and recordPayload() from app.js.
export const values = form => Object.fromEntries(new FormData(form));

export function recordPayload(form) {
  const raw = values(form), d = {}, b = { type: form.dataset.type, version: +form.dataset.version };
  for (const [k, v] of Object.entries(raw)) {
    if (k.startsWith('d.')) {
      const key = k.slice(2);
      if (['members', 'monthly_deliverables', 'actions', 'portal_sections'].includes(key)) continue;
      d[key] = key.endsWith('_minor') ? Math.round(Number(v) * 100) : ['estimate_minutes', 'hour_budget', 'renewal_day', 'revision', 'leads', 'conversions', 'impressions', 'clicks'].includes(key) ? Number(v) : v;
    } else b[k] = v;
  }
  for (const k of ['client_id', 'project_id', 'assigned_to']) if (k in b) b[k] = +b[k];
  b.visible = form.querySelector('[name="visible"]')?.checked ? 1 : 0;
  if (b.type === 'client' && form.querySelector('[name="d.portal_sections"]')) d.portal_sections = [...form.querySelectorAll('[name="d.portal_sections"] option:checked')].map(o => o.value);
  if (b.type === 'project') d.members = [...form.querySelectorAll('[name="d.members"] option:checked')].map(o => +o.value);
  if (['project', 'agreement'].includes(b.type)) d.monthly_deliverables = [...form.querySelectorAll('.scope-row')].map(row => Object.fromEntries([...row.querySelectorAll('[data-scope]')].map(el => [el.dataset.scope, ['quantity', 'estimate_minutes'].includes(el.dataset.scope) ? +el.value : el.value])));
  if (b.type === 'automation') d.actions = [...form.querySelectorAll('.action-row')].map(row => ({ type: row.querySelector('[name="action_type"]').value, ...Object.fromEntries([...row.querySelectorAll('[name^="a."]')].map(el => [el.name.slice(2), ['a.days', 'a.connection_id'].includes(el.name) ? +el.value : el.value])) }));
  // Unchecked multi-selects are absent from FormData; drop the scalar copies FormData produced.
  delete b['d.members']; delete b['d.portal_sections'];
  b.data = d;
  return b;
}

export function csvQuote(v) {
  return '"' + String(v ?? '').replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"', '""') + '"';
}

export function downloadCsv(filename, rows) {
  const csv = rows.map(r => r.map(csvQuote).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
