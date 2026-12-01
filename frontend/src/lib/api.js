// Thin client for the Python API. Every request is same-origin (/api/...), sends the
// session cookie and, for POST requests, the CSRF token returned by /api/bootstrap.
let csrf = '';
export const setCsrf = token => { csrf = token || ''; };

async function parse(res) {
  let data = {};
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok) {
    const e = Error(data.message || 'Request failed. Try again.');
    e.status = res.status;
    e.code = data.code;
    throw e;
  }
  return data;
}

export async function api(path = '', body) {
  const res = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    headers: { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return parse(res);
}

export async function upload(path, formData) {
  const res = await fetch('/api/' + path, {
    method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf }, body: formData,
  });
  return parse(res);
}

export async function authCall(action, body) {
  const res = await fetch('/api/auth/' + action, {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
  });
  return parse(res);
}
