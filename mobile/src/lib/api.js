// HTTP client for the Onespace Python API.
// The mobile app signs in with the email code flow and receives a bearer token
// (POST /api/auth/verify with client: "mobile"). Every request sends
// "Authorization: Bearer <token>", so no cookies or CSRF tokens are needed.
import { Platform } from 'react-native';
import { getItem, removeItem, setItem } from './storage';

const TOKEN_KEY = 'onespace.token';
const SERVER_KEY = 'onespace.server';

// Default server: EXPO_PUBLIC_API_URL from mobile/.env (or eas.json for store builds),
// otherwise the live Onespace server. For a backend on your own computer set
// EXPO_PUBLIC_API_URL=http://<your-LAN-IP>:8000 (Android emulator: http://10.0.2.2:8000).
// People can also change it on the sign-in screen ("Server · Change").
export const PRODUCTION_SERVER = 'https://onespace.myndpixel.com';
export const DEFAULT_SERVER = (process.env.EXPO_PUBLIC_API_URL || PRODUCTION_SERVER).replace(/\/+$/, '');

let server = DEFAULT_SERVER;
let token = '';
let onUnauthorized = () => {};

export const getServer = () => server;
export const getToken = () => token;
export const setUnauthorizedHandler = fn => { onUnauthorized = fn; };

export async function loadSession() {
  server = (await getItem(SERVER_KEY)) || DEFAULT_SERVER;
  token = (await getItem(TOKEN_KEY)) || '';
  return { server, token };
}

export function normaliseServer(value) {
  let v = String(value || '').trim().replace(/\/+$/, '');
  if (v.endsWith('/api')) v = v.slice(0, -4);
  if (v && !/^https?:\/\//i.test(v)) v = 'https://' + v;
  return v;
}

export async function setServer(value) {
  const v = normaliseServer(value) || DEFAULT_SERVER;
  server = v;
  if (v === DEFAULT_SERVER) await removeItem(SERVER_KEY); else await setItem(SERVER_KEY, v);
  return v;
}

export async function saveToken(value) {
  token = value || '';
  if (token) await setItem(TOKEN_KEY, token); else await removeItem(TOKEN_KEY);
}

export const url = path => server + (path.startsWith('/') ? path : '/api/' + path);
export const authHeaders = () => (token ? { Authorization: 'Bearer ' + token } : {});

async function send(path, init) {
  let res;
  try {
    res = await fetch(url(path), init);
  } catch {
    const e = Error(`Could not reach Onespace at ${server}. Check your connection and the server address.`);
    e.status = 0;
    e.code = 'network';
    throw e;
  }
  let data = {};
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok) {
    const e = Error(data.message || 'Request failed. Try again.');
    e.status = res.status;
    e.code = data.code;
    e.data = data.data;
    if (res.status === 401 && token && !path.startsWith('auth/')) onUnauthorized(e);
    throw e;
  }
  return data;
}

// GET when body is undefined, otherwise POST a JSON body (same contract as the web client).
export function api(path = '', body) {
  return send(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...authHeaders(), Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Multipart upload. `asset` comes from expo-image-picker.
export function upload(path, field, asset) {
  const form = new FormData();
  const name = asset.fileName || 'photo.' + ((asset.mimeType || 'image/jpeg').split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  if (Platform.OS === 'web' && asset.file) form.append(field, asset.file, asset.file.name || name);
  else form.append(field, { uri: asset.uri, name, type: asset.mimeType || 'image/jpeg' });
  return sendUpload(path, form);
}

// Uploads: a dropped connection usually means the file was too big for the server (or the network dropped mid-way).
async function sendUpload(path, form) {
  try {
    return await send(path, { method: 'POST', headers: { ...authHeaders(), Accept: 'application/json' }, body: form });
  } catch (e) {
    if (e.code === 'network') e.message = 'The upload did not reach Onespace. The file may be too large for the server, or the connection dropped. Try again on Wi-Fi or with a smaller file.';
    if (e.status === 413) e.message = 'That file is too large for the server. Choose a smaller one.';
    throw e;
  }
}

export const auth = {
  request: email => send('auth/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) }),
  verify: (challenge, code) => send('auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge, code, client: 'mobile' }) }),
  logout: () => send('auth/logout', { method: 'POST', headers: authHeaders() }),
};

export async function health(base = server) {
  const res = await fetch(base + '/api/health');
  if (!res.ok) throw Error('HTTP ' + res.status);
  return res.json();
}

// Multipart upload with extra text fields. `asset` comes from expo-document-picker or expo-image-picker.
export function uploadForm(path, fields, field, asset) {
  const form = new FormData();
  Object.entries(fields || {}).forEach(([k, v]) => form.append(k, String(v ?? '')));
  const name = asset.name || asset.fileName || 'document.' + ((asset.mimeType || 'image/jpeg').split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  if (Platform.OS === 'web' && asset.file) form.append(field, asset.file, asset.file.name || name);
  else form.append(field, { uri: asset.uri, name, type: asset.mimeType || 'application/octet-stream' });
  return sendUpload(path, form);
}
