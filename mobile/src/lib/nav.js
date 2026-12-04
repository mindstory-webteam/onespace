// Navigation helpers so every screen opens records and sheets the same way.
import { router } from 'expo-router';

export const openRecord = r => r && router.push({ pathname: '/record/[id]', params: { id: String(r.id ?? r) } });
export const openSheet = (name, params = {}) => router.push({ pathname: '/sheet/' + name, params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v ?? '')])) });
export const go = path => router.push(path);

// New record of any type (openNew() in the web app).
export function openNew(type, params = {}) {
  if (['ledger', 'time', 'person'].includes(type)) openSheet(type, params);
  else openSheet('record', { type, ...params });
}
export const openEdit = (r, params = {}) => openSheet('record', { type: r.type, id: r.id, ...params });

// Close the current sheet, then optionally open a record.
export function closeSheet(openId) {
  if (router.canGoBack()) router.back();
  if (openId) setTimeout(() => openRecord(openId), 50);
}

// Leave and Attendance are bottom tabs only for HR and Team Members. Main Admin and Team Head
// have those tabs hidden (pushing a hidden tab does nothing), so they open the same screen as a page.
export const hrPage = (S, name) => (['hr', 'member'].includes(S?.user?.role) ? '/' + name : '/my-' + name);
