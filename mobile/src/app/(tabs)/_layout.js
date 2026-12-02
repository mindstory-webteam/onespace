// Agency app tabs: Home, My work, Delivery, Approvals, More. Managers also get the
// centre "+" button that opens the Create menu.
import { Tabs } from 'expo-router';
import { useOS } from '../../lib/os';
import { TabBar } from '../../ui/TabBar';
import { openSheet } from '../../lib/nav';

export default function AgencyTabs() {
  const { S } = useOS();
  const mine = S ? S.records.filter(r => r.data.approval?.status === 'pending' && r.data.approval.steps[r.data.approval.cursor]?.user_id === S.user.id).length : 0;
  return (
    <Tabs tabBar={props => <TabBar {...props} onCreate={S?.permissions.manage ? () => openSheet('create') : undefined} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="home" options={{ title: 'Home', icon: 'home' }} />
      <Tabs.Screen name="mywork" options={{ title: 'My work', icon: 'clock' }} />
      <Tabs.Screen name="delivery" options={{ title: 'Delivery', icon: 'list' }} />
      <Tabs.Screen name="approvals" options={{ title: 'Approvals', icon: 'check', badge: mine || undefined }} />
      <Tabs.Screen name="more" options={{ title: 'More', icon: 'menu' }} />
    </Tabs>
  );
}
