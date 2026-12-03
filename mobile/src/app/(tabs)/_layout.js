// Bottom tabs per role. Every tab route exists for everyone; each role hides the tabs it does
// not use (the custom TabBar skips options.hidden).
//   Main Admin:  Home, My work, +, Delivery, Approvals, More
//   HR:          Home, Employees, Attendance, Leave, More
//   Team Head:   Home, Team, +, Delivery, Approvals, More
//   Team Member: Home, My tasks, Attendance, Leave, More
import { Tabs } from 'expo-router';
import { useOS } from '../../lib/os';
import { TabBar } from '../../ui/TabBar';
import { openSheet } from '../../lib/nav';

const TABS = {
  admin: ['home', 'mywork', 'delivery', 'approvals', 'more'],
  hr: ['home', 'employees', 'attendance', 'leave', 'more'],
  head: ['home', 'team', 'delivery', 'approvals', 'more'],
  member: ['home', 'mywork', 'attendance', 'leave', 'more'],
};

export default function AgencyTabs() {
  const { S } = useOS();
  const role = S?.user.role || 'admin';
  const shown = TABS[role] || TABS.admin;
  const leave = S?.hr?.leave_waiting || 0;
  const mine = S ? S.records.filter(r => r.data.approval?.status === 'pending' && r.data.approval.steps[r.data.approval.cursor]?.user_id === S.user.id).length : 0;
  const opt = (name, title, icon, badge) => ({ title, icon, badge: badge || undefined, hidden: !shown.includes(name) });
  const canCreate = S?.permissions.manage && ['admin', 'head'].includes(role);
  return (
    <Tabs tabBar={props => <TabBar {...props} onCreate={canCreate ? () => openSheet('create') : undefined} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="home" options={opt('home', 'Home', 'home')} />
      <Tabs.Screen name="mywork" options={opt('mywork', role === 'member' ? 'My tasks' : 'My work', role === 'member' ? 'task' : 'clock', role === 'member' ? S?.records.filter(r => r.type === 'task' && r.assigned_to === S.user.id && r.due_date && r.due_date < new Date().toISOString().slice(0, 10) && !['approved', 'published', 'archived'].includes(r.status)).length : 0)} />
      <Tabs.Screen name="employees" options={opt('employees', 'Employees', 'people')} />
      <Tabs.Screen name="team" options={opt('team', 'Team', 'people')} />
      <Tabs.Screen name="delivery" options={opt('delivery', 'Delivery', 'list')} />
      <Tabs.Screen name="attendance" options={opt('attendance', 'Attendance', 'clock')} />
      <Tabs.Screen name="leave" options={opt('leave', 'Leave', 'leaf', role === 'hr' ? leave : 0)} />
      <Tabs.Screen name="approvals" options={opt('approvals', 'Approvals', 'check', mine + leave)} />
      <Tabs.Screen name="more" options={opt('more', 'More', 'menu')} />
    </Tabs>
  );
}
