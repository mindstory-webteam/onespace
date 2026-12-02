// Bottom tab bar from the approved designs: icon in a soft pill, label below.
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { T } from './kit';
import { C } from './theme';

// Expo Router 58 passes { state, descriptors, emitter, navigateToTab, insets } to a custom
// tab bar; older React Navigation versions passed { state, descriptors, navigation }.
// Both are supported so tab presses work on every version.
export function TabBar({ state, descriptors, emitter, navigateToTab, navigation }) {
  const events = emitter || navigation;
  const insets = useSafeAreaInsets();
  const routes = state.routes.filter(r => {
    const o = descriptors[r.key]?.options || {};
    return !o.hidden && o.href !== null && o.tabBarItemStyle?.display !== 'none';
  });
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: C.paper, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 4, paddingHorizontal: 6, paddingBottom: Math.max(insets.bottom, 8) }}>
      {routes.map(route => {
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
            style={{ flex: 1, alignItems: 'center', gap: 3, minHeight: 52, paddingTop: 6 }}>
            <View style={{ width: 52, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? C.active : 'transparent' }}>
              <Icon name={options.icon} size={22} color={color} />
              {!!options.badge && <View style={{ position: 'absolute', top: 0, right: 8, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}><T w={600} size={10} lh={12} color="#fff">{options.badge}</T></View>}
            </View>
            <T w={500} size={11} color={color} numberOfLines={1}>{options.title}</T>
          </Pressable>
        );
      })}
    </View>
  );
}
