// Functions that open dialogs. They take the `os` context so any component can call them.
import { title } from './lib/format.js';
import { api } from './lib/api.js';
import { Details } from './dialogs/Details.jsx';
import { RecordEditor } from './dialogs/RecordEditor.jsx';
import { PersonEditor } from './pages/HR.jsx';
import { BillingEditor, CreateMenu, FlowsEditor, SimpleForm, TemplateEditor, WorkflowForm } from './dialogs/Misc.jsx';

export function openDetails(os, r) {
  if (!r) return;
  os.openDialog(r.title, () => <Details id={r.id} fallback={r} />, r.type === 'client' || r.type === 'report');
}

export function openEdit(os, type, r = null, defaults = {}) {
  os.openDialog(r ? 'Edit ' + title(type) : 'New ' + title(type), () => <RecordEditor type={type} r={r} defaults={defaults} />);
}

export function openSimpleForm(os, kind, id = 0) {
  if (kind === 'person') { os.openDialog(id ? 'Edit access' : 'Add person', () => <PersonEditor id={id} />); return; }
  os.openDialog(({ ledger: 'Record funds entry', time: 'Log time', person: id ? 'Edit access' : 'Add person', reverse: 'Reverse entry' })[kind],
    () => <SimpleForm kind={kind} id={id} />);
}

export function openNew(os, type) {
  if (['ledger', 'time', 'person'].includes(type)) openSimpleForm(os, type);
  else openEdit(os, type);
}

export function openCreateMenu(os) {
  os.openDialog('Create something new', () => <CreateMenu />);
}

export async function openWorkflow(os, kind, r) {
  if (kind === 'revise') {
    try {
      const result = await api('workflow/' + r.id, { version: r.version, action: 'revise' });
      const data = await os.refresh();
      openEdit(os, result.type, data.records.find(x => x.id === result.id) || result);
    } catch (e) { os.toast(e.message, true); }
    return;
  }
  os.openDialog(title(kind.replaceAll('-', ' ')), () => <WorkflowForm kind={kind} r={r} />);
}

export const openFlowsEditor = os => os.openDialog('Approval flows', () => <FlowsEditor />, true);
export const openTemplateEditor = (os, t = {}) => os.openDialog(t.id ? 'Edit agreement template' : 'New agreement template', () => <TemplateEditor t={t} />, true);
export const openBillingEditor = (os, r) => os.openDialog('Update invoice tracking', () => <BillingEditor r={r} />);
