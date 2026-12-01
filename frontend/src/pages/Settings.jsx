// Settings: delivery workflows, approval flows, agreement templates, agency defaults,
// integrations, automations, updates and recurring work (settingsPage() in app.js).
import { api } from '../lib/api.js';
import { title, values } from '../lib/format.js';
import { Area, Badge, Btn, Empty, Form, Header, Input, Select, useOS } from '../ui.jsx';
import { openDetails, openEdit, openFlowsEditor, openNew, openTemplateEditor } from '../actions.jsx';
import { DeliverySettings } from '../delivery/Pages.jsx';
import { runRetainers } from './Home.jsx';

const MODULES = { agreement: 'Agreements', project: 'Committed scope', task: 'Delivery review', report: 'Reports' };

function WorkflowSettings() {
  const os = useOS(), S = os.S;
  return <>
    <section className="panel settings-intro">
      <div className="panel-heading"><div><p className="eyebrow">CONTROL CENTRE</p><h2>Approval flows</h2><p>Choose people and their order. Empty routes block submission. Existing submissions keep their original route.</p></div>
        <Btn action="edit-flows" cls="button primary" onClick={() => openFlowsEditor(os)}>Edit flows</Btn></div>
      <div className="flow-summary">{Object.entries(MODULES).map(([k, l]) => {
        const steps = S.approval_flows?.modules[k] || [];
        return <div key={k}><strong>{l}</strong><p>{steps.length ? steps.map(s => os.person(s.user_id) + ' · ' + s.label).join(' → ') : <span className="late">Not configured</span>}</p></div>;
      })}</div>
    </section>
    <section className="panel settings-intro">
      <div className="panel-heading"><div><h2>Agreement templates</h2><p>Changes affect future drafts. Existing agreements retain their wording and template version.</p></div>
        <Btn action="template-new" onClick={() => openTemplateEditor(os)}>+ Add template</Btn></div>
      <div className="simple-list">{(S.templates || []).map(t => (
        <div key={t.id}><span><strong>{t.title}</strong><small>Version {t.version} · {t.active ? 'Active' : 'Inactive'}</small></span>
          <Btn action="template-edit" data-template={t.id} onClick={() => openTemplateEditor(os, t)}>Edit template</Btn></div>
      ))}</div>
    </section>
  </>;
}

export function SettingsPage() {
  const os = useOS(), S = os.S;
  async function testConnection(e, r) {
    const el = e.currentTarget;
    el.disabled = true;
    try { const out = await api(`connections/${r.id}/test`, {}); await os.refresh(); os.toast(`Endpoint responded: HTTP ${out.http_code}`, !out.ok); }
    catch (err) { os.toast(err.message, true); }
    finally { if (el.isConnected) el.disabled = false; }
  }
  async function runAutomations() {
    try { await api('automations/run', {}); await os.refresh(); os.toast('Pending jobs processed.'); }
    catch (err) { os.toast(err.message, true); }
  }
  const saveSettings = async form => { await api('settings', values(form)); await os.refresh(); os.toast('Saved successfully.'); };
  return <>
    <Header kicker="A SMALL SET OF USEFUL CONTROLS" heading="Settings" sub="Agency defaults, integrations, automations and updates." />
    <DeliverySettings />
    <WorkflowSettings />
    <div className="settings-grid">
      <section className="panel">
        <div className="panel-heading"><div><h2>Agency</h2><p>Simple defaults for everyone.</p></div></div>
        <Form id="settings-form" className="form-content" toastErrors onSubmit={saveSettings}>
          <Input label="Agency name" name="agency" value={S.settings.agency} />
          <div className="form-grid">
            <Select label="Currency" name="currency" options={['INR', 'USD', 'EUR', 'GBP', 'AED']} value={S.settings.currency} />
            <Input label="Daily working hours" name="daily_hours" value={S.settings.daily_hours} type="number" />
          </div>
          <Input label="Timezone" name="timezone" value={S.settings.timezone} />
          <Area label="Deliverable catalogue · one type per line" name="deliverable_types" value={S.settings.deliverable_types || os.deliverableOptions().join('\n')} />
          <p className="hint">Dates follow the agency timezone. Currency locks after financial records are added.</p>
          <button className="button primary">Save defaults</button>
        </Form>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>Integrations hub</h2><p>Reusable HTTPS endpoints and encrypted credentials.</p></div><Btn action="new-connection" onClick={() => openNew(os, 'connection')}>+ Add</Btn></div>
        <div className="simple-list">{os.records('connection').length ? os.records('connection').map(r => (
          <div key={r.id}><span><strong>{r.title}</strong><small>{r.data.provider || 'Custom API'} · {r.data.last_http_code ? 'Last test: HTTP ' + r.data.last_http_code : 'Not tested'}</small></span>
            <div><Btn action="test-connection" cls="text-button" data-id={r.id} onClick={e => testConnection(e, r)}>Test</Btn><Btn action="edit-record" cls="text-button" data-id={r.id} onClick={() => openEdit(os, r.type, r)}>Edit</Btn></div></div>
        )) : <Empty text="Connect once, reuse everywhere" sub="Add your own API or automation webhook." />}</div>
        <div className="panel-note">Native Meta, Google and Zoho sync adapters are not included in this version. Use the REST API (see /api/docs) for external access.</div>
      </section>
      <section className="panel full">
        <div className="panel-heading"><div><h2>Automations</h2><p>When something happens, run a set of actions.</p></div>
          <div className="heading-actions"><Btn action="run-automations" onClick={runAutomations}>Run pending jobs</Btn><Btn action="new-automation" cls="button primary" onClick={() => openNew(os, 'automation')}>+ Create rule</Btn></div></div>
        <div className="automation-list">{os.records('automation').length ? os.records('automation').map(r => (
          <button className="automation-row" data-open={r.id} key={r.id} onClick={() => openDetails(os, r)}>
            <span className="automation-icon">ϟ</span>
            <span><strong>{r.title}</strong><small>{title(r.data.trigger?.replaceAll('.', ' '))} · {r.data.filter_type} {r.data.filter_status ? 'is ' + title(r.data.filter_status) : ''} → {(r.data.actions || []).map(a => title(a.type)).join(', ')}</small></span>
            <Badge s={r.status} />
          </button>
        )) : <Empty text="Let routine work happen" sub="Create a trigger, choose conditions and add actions." />}</div>
        <details className="details"><summary>Recent automation jobs ({S.jobs.length})</summary>
          {S.jobs.length ? S.jobs.map(j => <div className="job" key={j.id}><span>#{j.id} <Badge s={j.status} /></span><span>{j.attempts} attempts</span><small>{j.last_error || ''}</small></div>) : <p>No jobs yet.</p>}
        </details>
        <div className="panel-note">Jobs run on the server’s background worker every hour, or immediately with Run pending jobs. Configure SMTP before relying on scheduled emails.</div>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>Updates</h2><p>Installed version {S.version}</p></div><Badge s="current" /></div>
        <div className="form-content">
          <p>Install each release as one complete update: replace the backend and frontend folders, reinstall dependencies and rebuild the frontend. Client records stay in the database in backend/data. Back up that folder first.</p>
          <p className="hint">See “Updating” in the README for the exact commands.</p>
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>Recurring work</h2><p>Prepare monthly commitment slots.</p></div></div>
        <div className="form-content">
          <p>Active retainers prepare unplanned slots once per month. Use Monthly delivery to plan future months, choose dates and release ready work. Running again does not duplicate slots.</p>
          <Btn action="run-retainers" onClick={() => runRetainers(os)}>Generate due deliverables</Btn>
          <p className="hint">Past months are not automatically backfilled.</p>
          <details><summary>Recent activity</summary>{S.audit.length ? S.audit.slice(0, 15).map(a => <p className="audit-line" key={a.id}>{a.action} <small>{a.created_at} UTC</small></p>) : <p>No activity yet.</p>}</details>
        </div>
      </section>
    </div>
  </>;
}
