import { useOS } from '../../lib/os';
import { Loading } from '../../ui/kit';
import { LeaveForm } from '../../forms/sheets';

export default function Screen() {
  const { S } = useOS();
  if (!S) return <Loading />;
  return <LeaveForm />;
}
