// Home follows the signed-in role: Main Admin keeps the agency overview.
import { useOS } from '../../lib/os';
import { AgencyHome } from '../../screens/home';
import { HeadHome, HRHome, MemberHome } from '../../screens/hr';

export default function Home() {
  const { S } = useOS();
  const Screen = { hr: HRHome, head: HeadHome, member: MemberHome }[S?.user.role] || AgencyHome;
  return <Screen />;
}
