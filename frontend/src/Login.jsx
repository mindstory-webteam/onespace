// Email one-time-code sign-in. Same markup and behaviour as the plugin's login page and login.js.
// Demo mode (server setting ONESPACE_DEMO_OTP=1): the code is shown here and filled in for you.
import { useEffect, useRef, useState } from 'react';
import { authCall } from './lib/api.js';
import logo from './mindstory-logo.png';
import devLogo from './mindpixel-logo.webp';
import './demo-login.css';

export default function Login({ onSignedIn }) {
  const [challenge, setChallenge] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);
  const [demoCode, setDemoCode] = useState('');
  const email = useRef(null), code = useRef(null);

  useEffect(() => {
    let live = true;
    fetch('/api/health', { credentials: 'same-origin' })
      .then(r => (r.ok ? r.json() : {}))
      .then(d => { if (live) setDemo(!!d.demo_otp); })
      .catch(() => {});
    return () => { live = false; };
  }, []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const data = challenge
        ? await authCall('verify', { challenge, code: code.current.value })
        : await authCall('request', { email: email.current.value });
      if (data.redirect) { onSignedIn(); return; }
      setChallenge(data.challenge);
      setMessage(data.message);
      setDemoCode(data.demo_code || '');
      setTimeout(() => {
        if (data.demo_code && code.current) code.current.value = data.demo_code;
        code.current?.focus();
      }, 0);
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setChallenge('');
    setDemoCode('');
    if (code.current) code.current.value = '';
    setMessage('Wait one minute before requesting another code.');
  }

  return (
    <div className="login-page">
      <div className="login-brand">onespace<span>.</span><img src={logo} alt="Mindstory Digital Partner" /></div>
      <main className="login-card">
        <span className="eyebrow">MINDSTORY / ONESPACE</span>
        <h1>Your work.<br />One clear place.</h1>
        <p>Sign in with your registered email.<br />For your team and your clients.</p>
        {demo && <div className="demo-banner" role="note"><strong>Demo mode</strong><span>Your sign-in code appears on this screen instead of by email. Use a registered email.</span></div>}
        <form id="login-form" onSubmit={submit}>
          <label>Email address<input id="email" ref={email} type="email" autoComplete="email" required placeholder="you@company.com" readOnly={!!challenge} /></label>
          <div id="code-step" hidden={!challenge}>
            {demoCode && (
              <div className="demo-code" aria-live="polite">
                <small>Your demo sign-in code</small>
                <strong>{demoCode}</strong>
                <button type="button" onClick={() => { if (code.current) code.current.value = demoCode; code.current?.focus(); }}>Fill in code</button>
              </div>
            )}
            <label>6-digit code<input id="code" ref={code} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000" required={!!challenge} /></label>
            <p className="hint">Expires in 10 minutes. Keep this page open.</p>
          </div>
          <p id="login-message" role="status" aria-live="polite">{message}</p>
          <button id="login-submit" className="button primary" disabled={busy}>{challenge ? 'Verify & sign in' : 'Send sign-in code'}</button>
          <button id="login-reset" className="text-button" type="button" hidden={!challenge} onClick={reset}>Use another email / request a new code</button>
        </form>
        <p className="hint">Client access is enabled by your account manager.<br />Your first successful code verifies your email.</p>
      </main>
      <div className="login-dev"><span>Developed by</span><img src={devLogo} alt="Mind Pixel" width="96" height="17" /></div>
    </div>
  );
}
