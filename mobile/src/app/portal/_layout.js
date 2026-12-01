// Client portal tabs: Home, Work, Agreements, Reports, Account. Sections the agency has
// not shared with this client are hidden.
import { Tabs } from 'expo-router';
import { useOS } from '../../lib/os';
import { TabBar } from '../../ui/TabBar';

export default function PortalTabs() {
  const { S, allowed } = useOS();
  // Only hide once the session has loaded, so deep links to a tab survive a cold start.
  const hide = key => (!S || allowed.includes(key) ? {} : { href: null });
  return (
    <Tabs tabBar={props => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: 'Home', icon: 'home' }} />
      <Tabs.Screen name="work" options={{ title: 'Work', icon: 'list', ...hide('work') }} />
      <Tabs.Screen name="agreements" options={{ title: 'Agreements', icon: 'doc', ...hide('agreements') }} />
      <Tabs.Screen name="reports" options={{ title: 'Reports', icon: 'chart', ...hide('reports') }} />
      <Tabs.Screen name="account" options={{ title: 'Account', icon: 'user' }} />
    </Tabs>
  );
}
