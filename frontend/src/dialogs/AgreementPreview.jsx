// Unsaved agreement preview shown above the editor (dialog#agreement-preview).
import { useEffect, useRef } from 'react';
import { useOS } from '../ui.jsx';

export function AgreementPreview({ data }) {
  const os = useOS();
  const ref = useRef(null);
  useEffect(() => { if (!ref.current.open) ref.current.showModal(); }, []);
  const body = data.body || 'Generate or enter your agreement terms first.';
  return (
    <dialog id="agreement-preview" className="wide" ref={ref} onClose={os.closePreview}>
      <div className="modal-heading"><h2>Agreement preview · not saved</h2><button className="button" id="close-agreement-preview" onClick={() => ref.current.close()}>Back to draft</button></div>
      <article className="agreement-sheet">
        <p className="eyebrow">{os.S.settings.agency} / AGREEMENT DRAFT</p>
        <h1>{data.title || 'Untitled agreement'}</h1>
        <p>{data.party}</p>
        {String(body).includes('{{') && <div className="info-note">Some template variables are still unfilled. Complete these before submission.</div>}
        <p className="prose">{body}</p>
      </article>
    </dialog>
  );
}
