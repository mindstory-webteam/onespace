// HTML for printing / sharing agreements and reports as PDF (the web app used window.print()).
import { escapeHtml as e, title } from './format';

export function agreementHtml(os, r) {
  const d = r.data;
  const lines = (d.monthly_deliverables || []).map(i => `<p><strong>${e(i.quantity)} × ${e(i.title)}</strong>${i.components ? '<br><span class="muted prose">' + e(i.components) + '</span>' : ''}</p>`).join('');
  return `<p class="eb">${e(os.S.settings.agency)} / ${e(os.clientName(r.client_id))}</p>
<h1>${e(r.title)}</h1>
<p class="muted">${e(title(r.status))} · Revision ${e(d.revision || 1)} · Record v${e(r.version)}</p>
<div class="grid"><div><small>Fee</small>${e(os.money(d.fee_minor))}</div><div><small>Other party</small>${e(d.party_name || os.clientName(r.client_id))}</div>
<div><small>Start</small>${e(os.date(d.start_date))}</div><div><small>End</small>${e(os.date(d.end_date))}</div></div>
<h2>Scope</h2><p class="prose">${e(d.scope || '')}</p>${lines}
<h2>Terms</h2><p class="prose">${e(d.body || '')}</p>
${d.decision_name ? `<p class="note">${e(title(r.status))} by ${e(d.decision_name)} · ${e(d.decided_at)}${d.feedback ? '<br>' + e(d.feedback) : ''}</p>` : ''}
${d.document_hash ? `<p class="hash">Document SHA-256: ${e(d.document_hash)}</p>` : ''}`;
}

export function reportHtml(os, r) {
  const d = r.data, s = d.snapshot, p = s?.performance || {};
  const items = (s?.deliverables || []).map(x => `<div class="item"><strong>${e(x.code)} · ${e(x.title)}</strong><br><span class="muted">${e(x.work_kind.replaceAll('_', ' '))} · Service ${e(x.service_month)} · ${e(x.status)}${x.carryover ? ' · Carryover' : ''} · Target ${e(os.date(x.target_date))} · Actual ${e(os.date(x.actual_date))}</span>
${Object.entries(x.evidence || {}).filter(([k]) => k !== 'screenshot').map(([k, v]) => `<br><span>${e(k.replaceAll('_', ' '))}: ${e(v)}</span>`).join('')}</div>`).join('');
  return `<p class="eb">${e(os.S.settings.agency)} / ${e(os.clientName(r.client_id))}</p>
<h1>${e(r.title)}</h1><p class="muted">${e(os.date(d.period_start))} — ${e(os.date(d.period_end))}</p>
${s ? `<div class="grid"><div><small>Delivered</small>${e(s.delivered)} / ${e(s.planned)}</div><div><small>Recorded spend</small>${e(os.money(p.spend_minor))}</div>
<div><small>Leads</small>${e(p.leads || 0)}</div><div><small>Approved, awaiting publication</small>${e(s.approved)}</div>
<div><small>Recorded effort</small>${e((s.minutes / 60).toFixed(1))} hours</div><div><small>Conversions</small>${e(p.conversions || 0)}</div>
<div><small>Recorded revenue</small>${e(os.money(p.revenue_minor))}</div></div>` : '<p class="note">Draft: the snapshot freezes at submission for approval.</p>'}
${s?.deliverables ? `<h2>Delivery register</h2><p class="muted">${e(s.committed || 0)} committed · ${e(s.additional || 0)} additional · ${e(s.carryover_pending || 0)} earlier tasks pending.</p>${items}` : ''}
<h2>Results &amp; context</h2><p class="prose">${e(d.summary || 'No commentary added.')}</p>
<h2>Next steps</h2><p class="prose">${e(d.next_steps || 'No next steps added.')}</p>
${s ? `<p class="muted">${e(s.measurement_note)} Snapshot: ${e(s.generated_at)}</p>` : ''}`;
}
