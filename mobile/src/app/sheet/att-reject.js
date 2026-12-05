import { useLocalSearchParams } from 'expo-router';
import { useOS } from '../../lib/os';
import { Loading } from '../../ui/kit';
import { AttRejectSheet } from '../../screens/attendance';

export default function Screen() {
  const p = useLocalSearchParams();
  const os = useOS();
  if (!os.S) return <Loading />;
  return <AttRejectSheet r={os.unstash(p.k)} />;
}
