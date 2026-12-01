// App state: the signed-in session, the /api/bootstrap snapshot (S), toasts and helpers.
// Screens read it with useOS(); after any change they call refresh() to reload S,
// exactly like the web dashboard.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { api, auth, loadSession, saveToken, setUnauthorizedHandler } from './api';
import { makeFormat } from './format';
import { allowedPages } from './logic';
import { T } from '../ui/kit';

const OS = createContext(null);
export const useOS = () => useContext(OS);

const stash = new Map();
let stashSeq = 0;

function resetTo(path) {
  try { if (router.canDismiss()) router.dismissAll(); } catch { /* nothing to dismiss */ }
  router.replace(path);
}

export function OSProvider({ children }) {
  const [phase, setPhase] = useState('loading'); // loading | login | app | blocked | error
  const [S, setS] = useState(null);
  const [error, setError] = useState('');
  const [toastState, setToast] = useState({ text: '', error: false, n: 0 });
  const timer = useRef(null);
  const [fade] = useState(() => new Animated.Value(0));

  const toast = useCallback((text, isError = false) => {
    setToast(t => ({ text, error: isError, n: t.n + 1 }));
    Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }).start();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true }).start(), 4500);
  }, [fade]);

  const load = useCallback(async () => {
    try {
      const data = await api('bootstrap');
      setS(data);
      setPhase('app');
      return data;
    } catch (e) {
      if (e.status === 401) { await saveToken(''); setPhase('login'); return null; }
      setError(e.message);
      setPhase(e.code === 'portal_inactive' ? 'blocked' : 'error');
      return null;
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(async () => {
      await saveToken('');
      setS(null);
      setPhase('login');
      resetTo('/sign-in');
    });
    (async () => {
      const { token } = await loadSession();
      if (!token) { setPhase('login'); return; }
      await load();
    })();
  }, [load]);

  const refresh = useCallback(async () => {
    const data = await api('bootstrap');
    setS(data);
    return data;
  }, []);

  const signedIn = useCallback(async token => {
    await saveToken(token);
    setPhase('loading');
    const data = await load();
    if (data) resetTo('/');
  }, [load]);

  const logout = useCallback(async () => {
    try { await auth.logout(); } catch { /* already signed out */ }
    await saveToken('');
    setS(null);
    setPhase('login');
    resetTo('/sign-in');
  }, []);

  const retry = useCallback(async () => { setPhase('loading'); await load(); }, [load]);

  const value = useMemo(() => {
    const fmt = makeFormat(S);
    return {
      phase, S, error, toast, refresh, logout, signedIn, retry, ...fmt,
      allowed: S ? allowedPages(S) : [],
      // Pass an object to a sheet route without serialising it into the URL.
      stash: obj => { const k = 'k' + ++stashSeq; stash.set(k, obj); return k; },
      unstash: k => stash.get(k),
      // Run an action, refresh, toast. Errors become an error toast.
      act: async (fn, message = 'Saved successfully.') => {
        try { const out = await fn(); await refresh(); if (message) toast(typeof message === 'function' ? message(out) : message); return out; }
        catch (e) { toast(e.message, true); return null; }
      },
    };
  }, [phase, S, error, toast, refresh, logout, signedIn, retry]);

  return (
    <OS.Provider value={value}>
      {children}
      <Toast state={toastState} fade={fade} />
    </OS.Provider>
  );
}

function Toast({ state, fade }) {
  const insets = useSafeAreaInsets();
  if (!state.text) return null;
  return (
    <Animated.View pointerEvents="none" accessibilityLiveRegion="polite" accessibilityRole="alert"
      style={[styles.toast, { bottom: insets.bottom + 96, opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] }, state.error && { backgroundColor: '#8f5646' }]}>
      <View><T size={14} w={500} color="#fff" center>{state.text}</T></View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: { position: 'absolute', left: 20, right: 20, alignSelf: 'center', maxWidth: 520, marginHorizontal: 'auto', backgroundColor: '#292929', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
});
