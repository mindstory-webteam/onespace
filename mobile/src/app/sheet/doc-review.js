import { useLocalSearchParams } from 'expo-router';
import { useOS } from '../../lib/os';
import { Loading } from '../../ui/kit';
import { DocReviewForm } from '../../forms/quick';

export default function Screen() {
  const p = useLocalSearchParams();
  const os = useOS();
  if (!os.S) return <Loading />;
  return <DocReviewForm doc={os.unstash(p.k)} />;
}
