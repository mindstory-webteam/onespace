// Form controls and the bottom-sheet layout used by every create / edit flow.
import { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, F, R } from './theme';
import { Icon } from './Icon';
import { goBack, H2, IconBtn, MAX_W, Search, Small, T } from './kit';
import { opts } from '../lib/format';

export function useForm(initial) {
  const [v, setV] = useState(initial);
  const set = (k, val) => setV(p => ({ ...p, [k]: val }));
  const bind = k => ({ value: v[k], onChange: val => set(k, val) });
  return { v, set, setV, bind };
}

// Runs an async submit once at a time and keeps the latest error message for <FormError>.
export function useSubmit(fn) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  async function run(...args) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try { await fn(...args); } catch (e) { setError(e.message || 'Something went wrong.'); } finally { running.current = false; setBusy(false); }
  }
  return { run, busy, error, setError };
}

export const FormError = ({ error }) => (error ? <View accessibilityRole="alert" style={s.error}><T size={13} color={C.danger}>{error}</T></View> : null);

export function Label({ children, required }) {
  return <T w={500} size={13} color={C.body}>{children}{required ? ' *' : ''}</T>;
}

const KEYBOARD = { email: 'email-address', number: 'decimal-pad', int: 'number-pad', tel: 'phone-pad', url: 'url', date: 'numbers-and-punctuation', month: 'numbers-and-punctuation' };
const PLACEHOLDER = { date: 'YYYY-MM-DD', month: 'YYYY-MM', url: 'https://', email: 'name@company.com' };

export function Field({ label, value, onChange, type = 'text', multiline, rows = 4, placeholder, hint, required, editable = true, secure, maxLength, autoFocus, style }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={[s.field, style]}>
      {!!label && <Label required={required}>{label}</Label>}
      <TextInput
        value={value === undefined || value === null ? '' : String(value)}
        onChangeText={onChange}
        editable={editable}
        multiline={multiline}
        numberOfLines={multiline ? rows : 1}
        placeholder={placeholder ?? PLACEHOLDER[type]}
        placeholderTextColor="#a39d96"
        keyboardType={KEYBOARD[type] || 'default'}
        autoCapitalize={['email', 'url', 'date', 'month'].includes(type) || secure ? 'none' : 'sentences'}
        autoCorrect={!['email', 'url'].includes(type)}
        autoComplete={type === 'email' ? 'email' : undefined}
        secureTextEntry={secure}
        maxLength={maxLength}
        autoFocus={autoFocus}
        accessibilityLabel={label}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        textAlignVertical={multiline ? 'top' : 'center'}
        style={[s.input, multiline && { minHeight: 22 * rows + 20, paddingTop: 10 }, focus && { borderColor: C.primary }, !editable && { backgroundColor: '#f6f4f1', color: C.muted }]}
      />
      {!!hint && <Small>{hint}</Small>}
    </View>
  );
}

// A select: tap to open a searchable option list. options: [[value, label]] or ['value'].
export function Select({ label, value, onChange, options, required, placeholder = 'Choose…', disabled, hint }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const insets = useSafeAreaInsets();
  const list = opts(options);
  const current = list.find(([v]) => String(v) === String(value));
  const shown = q ? list.filter(([, l]) => String(l).toLowerCase().includes(q.toLowerCase())) : list;
  return (
    <View style={s.field}>
      {!!label && <Label required={required}>{label}</Label>}
      <Pressable accessibilityRole="button" accessibilityLabel={(label || 'Choose') + ': ' + (current ? current[1] : placeholder)} disabled={disabled}
        onPress={() => { setQ(''); setOpen(true); }} style={[s.input, s.select, disabled && { backgroundColor: '#f6f4f1' }]}>
        <T size={15} color={current ? C.ink : '#a39d96'} style={{ flex: 1 }} numberOfLines={1}>{current ? current[1] : placeholder}</T>
        <View style={{ transform: [{ rotate: '90deg' }] }}><Icon name="chev" size={16} color={C.muted} /></View>
      </Pressable>
      {!!hint && <Small>{hint}</Small>}
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close options" />
        <View style={[s.picker, { paddingBottom: insets.bottom + 12 }]}>
          <View style={s.grab} />
          <View style={[s.row, { paddingHorizontal: 20, paddingBottom: 6 }]}><H2 style={{ flex: 1 }}>{label || 'Choose'}</H2><IconBtn name="x" label="Close" plain onPress={() => setOpen(false)} /></View>
          {list.length > 8 && <Search value={q} onChange={setQ} placeholder="Search options…" />}
          <FlatList data={shown} keyExtractor={([v]) => String(v)} keyboardShouldPersistTaps="handled" style={{ maxHeight: 420 }}
            renderItem={({ item: [v, l] }) => {
              const on = String(v) === String(value);
              return (
                <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { onChange(v); setOpen(false); }} style={({ pressed }) => [s.option, pressed && { backgroundColor: '#faf6f1' }]}>
                  <T w={on ? 600 : 400} size={15} color={on ? C.activeText : C.ink} style={{ flex: 1 }}>{l}</T>
                  {on && <Icon name="check" size={18} color={C.primary} />}
                </Pressable>
              );
            }} />
        </View>
      </Modal>
    </View>
  );
}

// Multi-select rendered as toggle chips (replaces <select multiple>).
export function Multi({ label, value = [], onChange, options, hint }) {
  const list = opts(options);
  const has = v => value.map(String).includes(String(v));
  return (
    <View style={s.field}>
      {!!label && <Label>{label}</Label>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {list.map(([v, l]) => (
          <Pressable key={String(v)} accessibilityRole="checkbox" accessibilityState={{ checked: has(v) }} onPress={() => onChange(has(v) ? value.filter(x => String(x) !== String(v)) : [...value, v])}
            style={[s.chip, has(v) && s.chipOn]}>
            {has(v) && <Icon name="check" size={14} color={C.activeText} />}
            <T w={has(v) ? 600 : 400} size={13} color={has(v) ? C.activeText : C.body}>{l}</T>
          </Pressable>
        ))}
      </View>
      {!!hint && <Small>{hint}</Small>}
    </View>
  );
}

export function Check({ label, value, onChange }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: !!value }} onPress={() => onChange(!value)} style={[s.row, { gap: 10, paddingVertical: 8, alignItems: 'flex-start' }]}>
      <View style={[s.box, value && { backgroundColor: C.primary, borderColor: C.primary }]}>{value && <Icon name="check" size={14} color="#fff" width={2.4} />}</View>
      <T size={14} color={C.body} style={{ flex: 1 }}>{label}</T>
    </Pressable>
  );
}

export function Group({ title, children, style }) {
  return (
    <View style={[s.group, style]}>
      {!!title && <T w={600} size={13} color={C.ink} style={{ marginBottom: 2 }}>{title}</T>}
      {children}
    </View>
  );
}

export const Two = ({ children }) => {
  const items = (Array.isArray(children) ? children : [children]).filter(Boolean);
  const rows = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return <>{rows.map((r, i) => <View key={i} style={{ flexDirection: 'row', gap: 12 }}>{r.map((c, j) => <View key={j} style={{ flex: 1, minWidth: 0 }}>{c}</View>)}{r.length === 1 && <View style={{ flex: 1 }} />}</View>)}</>;
};

// Modal sheet layout: grab handle, title, close button, scrolling body and a sticky footer.
export function Sheet({ title, children, footer, onClose = goBack }) {
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }} edges={Platform.OS === 'ios' ? ['left', 'right'] : ['top', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.inner}>
          <View style={[s.grab, { marginTop: 10 }]} />
          <View style={[s.row, { paddingLeft: 20, paddingRight: 8, paddingBottom: 4 }]}>
            <H2 size={18} style={{ flex: 1 }} accessibilityRole="header">{title}</H2>
            <IconBtn name="x" label="Close" plain onPress={onClose} />
          </View>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
          <View style={[s.inner, { paddingHorizontal: 20, gap: 14, paddingTop: 6 }]}>{children}</View>
        </ScrollView>
        {footer && <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}><View style={[s.inner, s.row, { gap: 10, paddingHorizontal: 20 }]}>{footer}</View></View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  inner: { width: '100%', maxWidth: MAX_W, alignSelf: 'center' },
  field: { gap: 6 },
  input: { minHeight: 44, borderWidth: 1, borderColor: C.input, borderRadius: R.button, backgroundColor: C.paper, paddingHorizontal: 12, paddingVertical: Platform.OS === 'web' ? 10 : 8, fontFamily: F[400], fontSize: 15, color: C.ink },
  select: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  error: { padding: 12, borderRadius: 10, backgroundColor: '#f8eeea', borderWidth: 1, borderColor: '#efd9d0' },
  backdrop: { flex: 1, backgroundColor: 'rgba(41,41,41,0.35)' },
  picker: { backgroundColor: C.paper, borderTopLeftRadius: R.sheet, borderTopRightRadius: R.sheet, paddingTop: 10, width: '100%', maxWidth: MAX_W, alignSelf: 'center' },
  grab: { width: 40, height: 5, borderRadius: 3, backgroundColor: C.grab, alignSelf: 'center', marginBottom: 10 },
  option: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 20, borderTopWidth: 1, borderTopColor: C.lineSoft },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 14, borderRadius: R.chip, borderWidth: 1, borderColor: C.input, backgroundColor: C.paper },
  chipOn: { backgroundColor: C.active, borderColor: C.activeLine },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: '#c9c3bc', alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  group: { gap: 12, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: '#fcfbf9' },
  footer: { backgroundColor: '#fcfbf9', borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12 },
});
