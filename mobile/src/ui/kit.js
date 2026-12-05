// UI building blocks matching the approved Onespace mobile designs.
import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { BADGE, C, F, R, toneOf } from './theme';
import { Icon } from './Icon';
import { initials, title as titleCase } from '../lib/format';

export const MAX_W = 760;

export function T({ w = 400, size = 14.5, color = C.ink, style, children, center, ls, lh, ...rest }) {
  return (
    <Text {...rest} style={[{ fontFamily: F[w], fontSize: size, color, lineHeight: lh || Math.round(size * 1.45), letterSpacing: ls, textAlign: center ? 'center' : undefined }, style]}>
      {children}
    </Text>
  );
}
export const Eyebrow = ({ children, style, color = C.muted }) => <T w={600} size={12} color={color} style={style}>{[].concat(children ?? '').join('')}</T>;
export const H1 = ({ children, size = 28, style }) => <T w={700} size={size} ls={-0.8} lh={Math.round(size * 1.15)} style={[{ marginTop: 2 }, style]}>{children}</T>;
export const H2 = ({ children, style, size = 17, ...rest }) => <T w={700} size={size} ls={-0.3} style={style} {...rest}>{children}</T>;
export const Sub = ({ children, style }) => <T size={14} color={C.muted} style={[{ marginTop: 6 }, style]}>{children}</T>;
export const Small = ({ children, style, color = C.muted, ...rest }) => <T size={12.5} color={color} style={style} {...rest}>{children}</T>;
export const Hint = ({ children, style }) => <T size={12.5} color={C.muted} lh={18} style={[{ marginTop: 8 }, style]}>{children}</T>;
export const Prose = ({ children, style }) => <T size={14} color={C.body} lh={21} style={style} selectable>{children}</T>;

export function Badge({ s, text, tone }) {
  const [bg, fg] = BADGE[tone || toneOf(s)];
  return (
    <View style={[st.badge, { backgroundColor: bg }]}>
      <View style={[st.dot, { backgroundColor: fg }]} />
      <T w={600} size={11.5} color={fg} lh={15} numberOfLines={1}>{text ?? titleCase(s)}</T>
    </View>
  );
}

export function Btn({ label, onPress, variant = 'default', icon, disabled, busy, full, small, style, color, accessibilityLabel }) {
  const primary = variant === 'primary', text = variant === 'text';
  const fg = color || (primary ? '#fff' : text ? C.activeText : C.body);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel || label} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [st.btn, small && st.btnSmall, primary && st.btnPrimary, text && st.btnText, full && { alignSelf: 'stretch' },
        (disabled || busy) && { opacity: 0.5 }, pressed && { opacity: 0.75 }, style]}>
      {busy ? <ActivityIndicator size="small" color={fg} /> : icon ? <Icon name={icon} size={18} color={fg} /> : null}
      {!!label && <T w={600} size={small ? 13.5 : 15} color={fg} numberOfLines={2} center style={{ flexShrink: 1 }}>{label}</T>}
    </Pressable>
  );
}

export function IconBtn({ name, onPress, label, plain, color = C.body, size = 20 }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6}
      style={({ pressed }) => [st.ib, plain && { borderWidth: 0, backgroundColor: 'transparent' }, pressed && { opacity: 0.6 }]}>
      <Icon name={name} size={size} color={color} />
    </Pressable>
  );
}

export const Card = ({ children, style, highlight }) => <View style={[st.card, highlight && st.highlight, style]}>{children}</View>;

export function Li({ main, sub, left, right, chev = true, first, onPress, children, align = 'center', mainColor }) {
  const body = (
    <>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof main === 'string' ? <T w={700} size={14.5} color={mainColor || C.ink}>{main}</T> : main}
        {!!sub && (typeof sub === 'string' ? <Small style={{ marginTop: 3 }}>{sub}</Small> : sub)}
        {children}
      </View>
      {right}
      {chev && onPress && <Icon name="chev" size={18} color={C.faint} />}
    </>
  );
  const style = [st.li, first && { borderTopWidth: 0 }, { alignItems: align }];
  if (!onPress) return <View style={style}>{body}</View>;
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [...style, pressed && { backgroundColor: C.bg }]}>{body}</Pressable>;
}

// A card of rows; the first row never draws a top border.
export function List({ items, render, empty }) {
  if (!items.length) return empty || null;
  return <Card>{items.map((x, i) => render(x, i === 0, i))}</Card>;
}

const STAT_ICON = { warn: ['#fff0e4', '#9a4a07'], info: ['#eaf1ff', '#2f55a8'], ok: ['#e8f5ec', '#22693a'], nt: ['#f1f2f4', '#50555c'] };

// A number card. With `icon`, a tinted icon circle sits above the number (Home tiles).
export function Stat({ label, value, sub, warn, compact, icon, tone }) {
  const len = String(value).length;
  const size = compact ? (len > 11 ? 14 : len > 8 ? 17 : 22) : (len > 13 ? 18 : 26);
  const [ibg, ifg] = STAT_ICON[tone || (warn ? 'warn' : 'nt')];
  if (icon) return (
    <Card style={{ padding: 14, flex: 1, minWidth: 0, gap: 10 }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: ibg, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={18} color={ifg} /></View>
      <View>
        <T w={700} size={len > 6 ? 20 : 26} ls={-0.8} lh={30} numberOfLines={1} adjustsFontSizeToFit>{String(value)}</T>
        <T w={600} size={13} numberOfLines={2} style={{ marginTop: 2 }}>{label}</T>
        {!!sub && <Small numberOfLines={1}>{sub}</Small>}
      </View>
    </Card>
  );
  return (
    <Card highlight={warn} style={{ padding: compact ? 12 : 16, flex: 1, minWidth: 0 }}>
      <T w={600} size={12.5} color={C.muted} numberOfLines={2}>{label}</T>
      <T w={700} size={size} ls={-0.8} style={{ marginTop: compact ? 2 : 6 }} numberOfLines={1} adjustsFontSizeToFit>{String(value)}</T>
      {!!sub && <Small style={{ marginTop: 2 }}>{sub}</Small>}
    </Card>
  );
}

export function Stats({ children, cols = 2 }) {
  const items = (Array.isArray(children) ? children : [children]).flat().filter(Boolean);
  const rows = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
  return (
    <View style={{ paddingHorizontal: 20, gap: cols === 3 ? 8 : 10 }}>
      {rows.map((row, i) => <View key={i} style={{ flexDirection: 'row', gap: cols === 3 ? 8 : 10 }}>{row}{row.length < cols && Array.from({ length: cols - row.length }, (_, k) => <View key={'f' + k} style={{ flex: 1 }} />)}</View>)}
    </View>
  );
}

export function Section({ title, action, onAction, children, right, style }) {
  return (
    <View style={[{ paddingTop: 24, paddingHorizontal: 20 }, style]}>
      {(title || action || right) && (
        <View style={[st.row, { justifyContent: 'space-between', marginBottom: 12 }]}>
          <H2 style={{ flex: 1 }}>{title}</H2>
          {right}
          {!!action && <Pressable onPress={onAction} hitSlop={8} accessibilityRole="link" style={[st.row, { gap: 2 }]}><T w={600} size={13.5} color={C.activeText}>{action}</T><Icon name="chev" size={16} color={C.activeText} /></Pressable>}
        </View>
      )}
      {children}
    </View>
  );
}

export function Chips({ items, value, onChange }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
      {items.map(([v, l]) => {
        const on = String(v) === String(value);
        return (
          <Pressable key={String(v)} onPress={() => onChange(v)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[st.chip, on && st.chipOn]}>
            <T w={on ? 700 : 500} size={13.5} color={on ? C.activeText : C.body}>{l}</T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Segmented({ items, value, onChange }) {
  return (
    <View style={st.seg}>
      {items.map(([v, l]) => (
        <Pressable key={v} onPress={() => onChange(v)} accessibilityRole="button" accessibilityState={{ selected: v === value }} style={[st.segItem, v === value && st.segOn]}>
          <T w={v === value ? 700 : 500} size={13} color={v === value ? C.ink : C.muted}>{l}</T>
        </Pressable>
      ))}
    </View>
  );
}

export function Empty({ text, sub, children }) {
  return (
    <Card style={{ paddingVertical: 28, paddingHorizontal: 20, alignItems: 'center' }}>
      <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: C.peach, alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={22} color={C.activeText} /></View>
      <T w={700} size={15} color={C.ink} center style={{ marginTop: 10 }}>{text}</T>
      {!!sub && <T size={13} color={C.muted} center style={{ marginTop: 4 }}>{sub}</T>}
      {children && <View style={{ marginTop: 12, alignSelf: 'stretch', alignItems: 'center' }}>{children}</View>}
    </Card>
  );
}

export const Info = ({ children, style }) => (
  <Card highlight style={[{ padding: 14 }, style]}>{typeof children === 'string' ? <T size={13} color={C.highlightText}>{children}</T> : children}</Card>
);

export const Mono = ({ name, size = 36, accent }) => (
  <View style={[st.mono, { width: size, height: size, borderRadius: size / 2 }, accent && { backgroundColor: C.active, borderColor: C.active }]}>
    {accent ? <Icon name="check" size={Math.round(size * 0.45)} color={C.activeText} /> : <T w={700} size={size > 40 ? 15 : 12.5} color={C.monoText}>{initials(name)}</T>}
  </View>
);

export const Avatar = ({ name, size = 32, dark }) => (
  <View style={[st.avatar, { width: size, height: size, borderRadius: size / 2 }, dark && { backgroundColor: C.primary }]}>
    <T w={700} size={Math.max(9, Math.round(size * 0.34))} color={dark ? '#fff' : C.avatarText}>{initials(name)}</T>
  </View>
);

export const Progress = ({ value }) => (
  <View style={st.track}><View style={[st.bar, { width: Math.max(0, Math.min(100, value)) + '%' }]} /></View>
);

export const Dot = ({ color = C.calm }) => <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />;

export function DetailGrid({ pairs }) {
  return (
    <Card style={{ padding: 16, flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
      {pairs.filter(Boolean).map(([a, b, c], i) => (
        <View key={i} style={{ width: '50%', paddingRight: 8 }}>
          <Small>{a}</Small>
          <T w={600} style={{ marginTop: 2 }}>{b === undefined || b === null || b === '' ? '—' : String(b)}</T>
          {!!c && <Small>{c}</Small>}
        </View>
      ))}
    </Card>
  );
}

export function Search({ value, onChange, placeholder, right }) {
  return (
    <View style={[st.row, { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10, gap: 8 }]}>
      <View style={st.search}>
        <Icon name="search" size={18} color={C.muted} />
        <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={C.faint} accessibilityLabel={placeholder}
          style={{ flex: 1, minWidth: 0, fontFamily: F[400], fontSize: 16, color: C.ink, paddingVertical: 12 }} autoCorrect={false} />
      </View>
      {right}
    </View>
  );
}

export const Loading = ({ text = 'Opening Onespace…' }) => (
  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 24 }}>
    <ActivityIndicator color={C.primary} />
    <T color={C.muted} style={{ marginTop: 12 }}>{text}</T>
  </View>
);

// Page header used by tab screens: eyebrow, title, subtitle and right-hand actions.
export function Top({ eyebrow, title, sub, right, back }) {
  const head = (
    <View style={[st.row, { paddingHorizontal: 20, paddingTop: back ? 4 : 22, paddingBottom: 6, alignItems: 'flex-start', gap: 12 }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {!!eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <H1>{title}</H1>
        {!!sub && <Sub>{sub}</Sub>}
      </View>
      {right && <View style={[st.row, { gap: 8 }]}>{right}</View>}
    </View>
  );
  if (!back) return head;
  return <View><View style={{ paddingHorizontal: 16, paddingTop: 10 }}><IconBtn name="back" label="Back" size={20} color={C.ink} onPress={() => goBack()} /></View>{head}</View>;
}

export const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

// Top bar for pushed screens: back, centred title, right actions.
export function Bar({ title, right, onBack = goBack, back = true }) {
  return (
    <View style={[st.row, { paddingHorizontal: 16, paddingVertical: 10, gap: 8 }]}>
      {back ? <IconBtn name="back" label="Back" size={20} color={C.ink} onPress={onBack} /> : <View style={{ width: 44 }} />}
      <H2 style={{ flex: 1, textAlign: 'center' }} numberOfLines={1}>{title}</H2>
      <View style={[st.row, { minWidth: 44, justifyContent: 'flex-end', gap: 6 }]}>{right}</View>
    </View>
  );
}

// Scrollable page with pull-to-refresh, an optional sticky footer and a floating action button.
// `topColor` paints the status-bar area (Home's peach header) while the page stays `bg`.
export function Page({ children, header, footer, fab, onRefresh, onScroll, scroll = true, bg = C.bg, topColor }) {
  const [refreshing, setRefreshing] = useState(false);
  const insets = useSafeAreaInsets();
  const refresh = onRefresh && (async () => { setRefreshing(true); try { await onRefresh(); } catch { /* toast shown by caller */ } finally { setRefreshing(false); } });
  const inner = <View style={st.inner}>{header}{children}</View>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg }} edges={topColor ? ['left', 'right'] : ['top', 'left', 'right']}>
      {!!topColor && <View style={{ height: insets.top, backgroundColor: topColor }} />}
      {scroll ? (
        <ScrollView keyboardShouldPersistTaps="handled" onScroll={onScroll} scrollEventThrottle={onScroll ? 200 : undefined} contentContainerStyle={{ paddingBottom: (footer ? 24 : 32) + (fab ? 72 : 0) }}
          refreshControl={refresh ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.primary} colors={[C.primary]} /> : undefined}>
          {inner}
        </ScrollView>
      ) : <View style={{ flex: 1 }}>{inner}</View>}
      {footer && <View style={[st.footer, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}><View style={[st.inner, st.row, { gap: 10, paddingHorizontal: 20 }]}>{footer}</View></View>}
      {fab}
    </SafeAreaView>
  );
}

export function Fab({ onPress, label = 'Create new', bottom = 20 }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [st.fab, { bottom }, pressed && { opacity: 0.85 }]}>
      <Icon name="plus" size={26} color="#fff" width={2.2} />
    </Pressable>
  );
}

export const Row = ({ children, style, gap = 8 }) => <View style={[st.row, { gap }, style]}>{children}</View>;
export const Gap = ({ h = 12 }) => <View style={{ height: h }} />;
export const Pad = ({ children, style }) => <View style={[{ paddingHorizontal: 20 }, style]}>{children}</View>;

export const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  inner: { width: '100%', maxWidth: MAX_W, alignSelf: 'center' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 3, paddingHorizontal: 9, borderRadius: 8, alignSelf: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 2 },
  btn: { minHeight: 48, paddingHorizontal: 18, borderRadius: R.button, borderWidth: 1, borderColor: C.input, backgroundColor: C.paper, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnSmall: { minHeight: 38, paddingHorizontal: 12, borderRadius: 10 },
  btnPrimary: { backgroundColor: C.primary, borderColor: C.primary },
  btnText: { borderWidth: 0, backgroundColor: 'transparent', paddingHorizontal: 8 },
  ib: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: R.card, overflow: 'hidden' },
  highlight: { backgroundColor: C.highlight, borderColor: C.highlightLine },
  li: { flexDirection: 'row', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderTopWidth: 1, borderTopColor: C.lineSoft, minHeight: 60 },
  chip: { minHeight: 38, paddingHorizontal: 14, borderRadius: R.chip, borderWidth: 1, borderColor: C.input, backgroundColor: C.paper, justifyContent: 'center' },
  chipOn: { backgroundColor: C.active, borderColor: C.activeLine },
  seg: { flexDirection: 'row', gap: 2, borderRadius: 12, padding: 3, backgroundColor: '#eef0f3' },
  segItem: { paddingVertical: 7, paddingHorizontal: 14, borderRadius: 9 },
  segOn: { backgroundColor: C.paper, shadowColor: '#1b1d21', shadowOpacity: 0.06, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  mono: { alignItems: 'center', justifyContent: 'center', borderWidth: 0, borderColor: C.monoLine, backgroundColor: C.mono },
  avatar: { alignItems: 'center', justifyContent: 'center', backgroundColor: C.avatar },
  track: { height: 6, borderRadius: 6, backgroundColor: C.track, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 6, backgroundColor: C.progress },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, borderWidth: 1, borderColor: C.input, borderRadius: R.button, backgroundColor: C.paper, paddingHorizontal: 14 },
  footer: { backgroundColor: C.paper, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12 },
  fab: { position: 'absolute', right: 20, width: 56, height: 56, borderRadius: 18, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', shadowColor: C.primary, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
});
