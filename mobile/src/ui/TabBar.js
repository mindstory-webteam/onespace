// Bottom tab bar (Option B design): white bar docked to the bottom, a short orange line
// above the active tab, and for agency managers a raised orange "+" in the middle that
// opens the Create menu.
import { Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { T } from './kit';
import { C } from './theme';

// Expo Router 58 passes { state, descriptors, emitter, navigateToTab, insets } to a custom
// tab bar; older React Navigation versions passed { state, descriptors, navigation }.
// Both are supported so tab presses work on every version.
export function TabBar({ state, descriptors, emitter, navigateToTab, navigation, onCreate }) {
  const events = emitter || navigation;
  const insets = useSafeAreaInsets();
  const routes = state.routes.filter(r => {
    const o = descriptors[r.key]?.options || {};
    return !o.hidden && o.href !== null && o.tabBarItemStyle?.display !== 'none';
  });
  const tab = route => {
    const { options } = descriptors[route.key];
    const focused = state.routes[state.index].key === route.key;
    const color = focused ? C.activeText : C.muted;
    const onPress = () => {
      const event = events?.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (focused || event?.defaultPrevented) return;
      if (navigateToTab) navigateToTab(route.key);
      else navigation?.navigate(route.name, route.params);
    };
    return (
      <Pressable key={route.key} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={options.title}
        style={({ pressed }) => [{ flex: 1, alignItems: 'center', minHeight: 56 }, pressed && { opacity: 0.7 }]}>
        <View style={{ width: 28, height: 3, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, backgroundColor: focused ? C.primary : 'transparent', marginBottom: 7 }} />
        <View>
          <Icon name={options.icon} size={23} color={color} width={1.9} />
          {!!options.badge && <View style={{ position: 'absolute', top: -5, right: -11, minWidth: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: C.paper, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}><T w={700} size={10} lh={12} color="#fff">{options.badge}</T></View>}
        </View>
        <T w={600} size={11} color={color} numberOfLines={1} style={{ marginTop: 3 }}>{options.title}</T>
      </Pressable>
    );
  };
  const mid = Math.floor(routes.length / 2) - 1; // the "+" goes after "My work" in a five-tab bar
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: C.paper, borderTopWidth: 1, borderTopColor: C.line, paddingHorizontal: 4, paddingBottom: Math.max(insets.bottom, 10) }}>
      {routes.map((route, i) => (
        onCreate && i === mid ? [
          tab(route),
          <Pressable key="create" onPress={onCreate} accessibilityRole="button" accessibilityLabel="Create new" style={{ flex: 1, alignItems: 'center', minHeight: 56 }}>
            {({ pressed }) => (
              <View style={[{ width: 52, height: 52, borderRadius: 18, marginTop: -16, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: C.paper },
                Platform.OS === 'web' ? { boxShadow: '0 8px 18px -6px rgba(196,82,10,.55)' } : { shadowColor: C.primary, shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
                pressed && { opacity: 0.85 }]}>
                <Icon name="plus" size={24} color="#fff" width={2.4} />
              </View>
            )}
          </Pressable>,
        ] : tab(route)
      ))}
    </View>
  );
}
