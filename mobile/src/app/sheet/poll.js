import { useOS } from '../../lib/os';
import { Loading } from '../../ui/kit';
import { PollForm } from '../../forms/quick';

export default function Screen() {
  const os = useOS();
  if (!os.S) return <Loading />;
  return <PollForm />;
}
