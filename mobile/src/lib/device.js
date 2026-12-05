// Device features: CSV export (share sheet), print / save as PDF, photo picking and links.
import { Alert, Linking, Platform } from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { csvText, escapeHtml } from './format';

const web = Platform.OS === 'web';

export async function exportCsv(filename, rows) {
  const text = '﻿' + csvText(rows);
  if (web) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return;
  }
  const file = new File(Paths.cache, filename);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: filename, UTI: 'public.comma-separated-values-text' });
  else throw Error('Sharing is not available on this device.');
}

const PRINT_CSS = `body{font-family:-apple-system,Inter,Segoe UI,Roboto,sans-serif;color:#292929;padding:28px;line-height:1.55;font-size:13px}
h1{font-size:26px;letter-spacing:-.6px;margin:6px 0}h2{font-size:18px;margin:22px 0 8px}h3{font-size:14px;margin:18px 0 6px}
.eb{font-size:10px;letter-spacing:1.4px;color:#6b6b6b;text-transform:uppercase;font-weight:600}.muted{color:#6b6b6b}
.prose{white-space:pre-wrap}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;border:1px solid #e8e5e1;border-radius:10px;padding:14px;margin:14px 0}
.grid small{display:block;color:#6b6b6b;font-size:11px}.note{background:#fff4e9;border:1px solid #f3dfcc;padding:10px 12px;border-radius:8px}
.item{border-top:1px solid #efece8;padding:10px 0}.hash{font-size:10px;color:#8a837c;word-break:break-all}`;

export const htmlDoc = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${PRINT_CSS}</style></head><body>${body}</body></html>`;

// Opens the system print dialog; "Save as PDF" is offered there on iOS, Android and browsers.
export async function printHtml(title, body) {
  const html = htmlDoc(title, body);
  if (web) {
    const w = window.open('', '_blank');
    if (!w) throw Error('Allow pop-ups to print this document.');
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
    return;
  }
  await Print.printAsync({ html });
}

// Creates a PDF file and opens the share sheet (Files, Mail, WhatsApp, Drive…).
export async function sharePdf(title, body) {
  if (web) return printHtml(title, body);
  const { uri } = await Print.printToFileAsync({ html: htmlDoc(title, body) });
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
}

// Phone photos are often 3–8 MB (and HEIC on iPhone). Shrink to at most `max` px on the long side as a JPEG
// (~200–600 KB) so uploads stay under the server's limits and work on slow mobile data.
export async function shrinkImage(asset, max = 1600) {
  if (!asset?.uri) return asset;
  try {
    const big = Math.max(asset.width || 0, asset.height || 0);
    const resize = big > max ? [{ resize: (asset.width || 0) >= (asset.height || 0) ? { width: max } : { height: max } }] : [];
    const out = await ImageManipulator.manipulateAsync(asset.uri, resize, { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG });
    const shrunk = { uri: out.uri, width: out.width, height: out.height, mimeType: 'image/jpeg', fileName: 'photo.jpg' };
    if (web) {
      const blob = await (await fetch(out.uri)).blob();
      shrunk.file = new globalThis.File([blob], 'photo.jpg', { type: 'image/jpeg' }); // the browser File, not expo-file-system's
    }
    return shrunk;
  } catch {
    return asset; // fall back to the original; the server still checks the size
  }
}

// Lets the person take a photo or choose one. Resolves to an ImagePicker asset (shrunk to a JPEG) or null.
export function pickImage({ camera = true } = {}) {
  return new Promise(resolve => {
    const library = async () => {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!web && !perm.granted) { Alert.alert('Photos access needed', 'Allow photo access in Settings to choose an image.'); resolve(null); return; }
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      resolve(res.canceled ? null : await shrinkImage(res.assets[0]));
    };
    const shoot = async () => {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) { Alert.alert('Camera access needed', 'Allow camera access in Settings to take a photo.'); resolve(null); return; }
      const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 });
      resolve(res.canceled ? null : await shrinkImage(res.assets[0]));
    };
    if (web || !camera) { library().catch(() => resolve(null)); return; }
    Alert.alert('Add image', undefined, [
      { text: 'Take photo', onPress: () => shoot().catch(() => resolve(null)) },
      { text: 'Choose from library', onPress: () => library().catch(() => resolve(null)) },
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
    ], { cancelable: true, onDismiss: () => resolve(null) });
  });
}

export async function openLink(url) {
  try { await Linking.openURL(url); } catch { Alert.alert('Could not open link', url); }
}

// Cross-platform confirmation (Alert.alert has no buttons on web).
export function confirm(title, message, okText = 'Continue') {
  if (web) return Promise.resolve(window.confirm(message ? title + '\n\n' + message : title));
  return new Promise(resolve => Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
    { text: okText, onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}
