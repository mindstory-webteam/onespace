// Building blocks that render exactly the markup the original app.js produced.
import { createContext, useContext, useRef, useState } from 'react';
import { title } from './lib/format.js';

export const OS = createContext(null);
export const useOS = () => useContext(OS);

export const Badge = ({ s }) => <span className={'badge ' + (s ?? '')}><i></i>{title(s)}</span>;

export function Btn({ children, action, cls = 'button', type = 'button', onClick, ...rest }) {
  return <button className={cls} data-action={action} type={type} onClick={onClick} {...rest}>{children}</button>;
}

export const Empty = ({ text, sub = '', children }) => (
  <div className="empty"><div className="empty-mark">◎</div><h3>{text}</h3><p>{sub}</p>{children}</div>
);

export const Header = ({ kicker, heading, sub, children }) => (
  <div className="page-heading">
    <div><p className="eyebrow">{kicker}</p><h1>{heading}</h1><p className="subtitle">{sub}</p></div>
    <div className="heading-actions">{children}</div>
  </div>
);

export const Stat = ({ label, value, sub, cls = '' }) => (
  <article className={'stat ' + cls}><span>{label}</span><strong>{value}</strong><small>{sub}</small></article>
);

export const Input = ({ label, name, value = '', type = 'text', ...rest }) => (
  <label>{label}<input type={type} name={name} defaultValue={value ?? ''} {...rest} /></label>
);

export const Area = ({ label, name, value = '', ...rest }) => (
  <label>{label}<textarea name={name} rows="4" defaultValue={value ?? ''} {...rest}></textarea></label>
);

export function Select({ label, name, options, value = '', ...rest }) {
  const opts = options.map(o => Array.isArray(o) ? o : [o, title(o)]);
  const match = opts.find(([v]) => String(v) === String(value));
  return (
    <label>{label}
      <select name={name} defaultValue={match ? String(match[0]) : undefined} {...rest}>
        {opts.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}
      </select>
    </label>
  );
}

// <Form> handles busy state and error display. <FormError/> renders the original
// <div id="form-error" role="alert"> and shows the latest error for its form.
const FormCtx = createContext('');
export const FormError = () => <div id="form-error" role="alert">{useContext(FormCtx)}</div>;

export function Form({ onSubmit, children, toastErrors = false, ...rest }) {
  const [error, setError] = useState('');
  const busy = useRef(false);
  const os = useOS();
  async function handle(e) {
    e.preventDefault();
    if (busy.current) return;
    const form = e.currentTarget;
    const button = form.querySelector('[type="submit"]') || form.querySelector('button:last-child');
    busy.current = true;
    if (button) button.disabled = true;
    setError('');
    try { await onSubmit(form, e); }
    catch (err) { if (toastErrors) os.toast(err.message, true); else setError(err.message); }
    finally { busy.current = false; if (button && button.isConnected) button.disabled = false; }
  }
  return <FormCtx.Provider value={error}><form onSubmit={handle} {...rest}>{children}</form></FormCtx.Provider>;
}

// A tiny helper for one-off button actions that should never run twice concurrently.
export function useBusy() {
  const busy = useRef(false);
  return async (fn, el) => {
    if (busy.current) return;
    busy.current = true;
    if (el) el.disabled = true;
    try { await fn(); } finally { busy.current = false; if (el && el.isConnected) el.disabled = false; }
  };
}
