// My profile: details, photo upload and verified email change (profilePage() in app.js).
import { api, upload } from '../lib/api.js';
import { roleNames, title, values } from '../lib/format.js';
import { Form, FormError, Header, Input, Select, useOS } from '../ui.jsx';
import { ProfileAvatar } from '../App.jsx';

export function ProfilePage() {
  const os = useOS(), S = os.S, p = S.profile || {};
  return <>
    <Header kicker="YOUR ACCOUNT" heading="My profile" sub="Keep your identity clear across tasks, approvals and activity." />
    <div className="settings-grid">
      <section className="panel">
        <Form id="profile-form" className="form-content" onSubmit={async form => {
          const out = await api('profile', values(form));
          await os.refresh(); os.toast(out.message || 'Saved successfully.');
        }}>
          <div className="profile-heading"><ProfileAvatar /><div><h2>{S.user.name}</h2><p>{p.email || ''}</p></div></div>
          <Input label="Display name" name="name" value={p.name || S.user.name} required />
          <Input label="Phone" name="phone" value={p.phone || ''} type="tel" />
          <Input label="Job title" name="job_title" value={p.job_title || ''} />
          <p className="hint">Access role: {(p.roles || []).filter(r => r !== 'administrator').map(r => roleNames[r] || title(r)).join(', ')}. Access permissions are controlled by an administrator.</p>
          <FormError />
          <button type="submit" className="button primary">Save profile</button>
        </Form>
      </section>
      <section className="panel">
        <Form id="photo-form" className="form-content" onSubmit={async form => {
          const out = await upload('profile/photo', new FormData(form));
          form.reset();
          await os.refresh(); os.toast(out.message || 'Saved successfully.');
        }}>
          <h2>Profile photo</h2>
          <p className="hint">JPEG, PNG or WebP. Maximum 2 MB. Photos are stored securely on the server.</p>
          <label>Choose photo<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required /></label>
          <FormError />
          <button className="button" type="submit">Upload photo</button>
        </Form>
        <Form id="email-form" className="form-content" onSubmit={async form => {
          const body = values(form);
          const out = await api('profile/email', body);
          if (body.action === 'request') {
            form.querySelector('[name="action"]').value = 'verify';
            form.querySelector('[name="code"]').required = true;
            os.toast(out.message);
            return;
          }
          form.reset();
          await os.refresh(); os.toast(out.message || 'Saved successfully.');
        }}>
          <h2>Change sign-in email</h2>
          <p className="hint">Your current email stays active until you verify the new one.</p>
          <Input label="New email" name="email" value="" type="email" required />
          <Input label="Verification code" name="code" value="" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} />
          <Select label="Action" name="action" options={[['request', 'Send verification code'], ['verify', 'Verify and update email']]} />
          <FormError />
          <button className="button" type="submit">Continue</button>
        </Form>
      </section>
    </div>
    <p className="mt"><a className="button" href="/" onClick={os.logout}>Log out of Onespace</a></p>
  </>;
}
