// Small persistent key/value store: the device keychain/keystore on iOS and Android
// (expo-secure-store), and localStorage when the app runs in a web browser.
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const web = Platform.OS === 'web';

export async function getItem(key) {
  if (web) {
    try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
  }
  try { return await SecureStore.getItemAsync(key); } catch { return null; }
}

export async function setItem(key, value) {
  if (web) {
    try { globalThis.localStorage?.setItem(key, value); } catch { /* storage unavailable */ }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function removeItem(key) {
  if (web) {
    try { globalThis.localStorage?.removeItem(key); } catch { /* storage unavailable */ }
    return;
  }
  try { await SecureStore.deleteItemAsync(key); } catch { /* already gone */ }
}
