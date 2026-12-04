import { useLocalSearchParams } from 'expo-router';
import { useOS } from '../../lib/os';
import { Loading } from '../../ui/kit';
import { UploadDocForm } from '../../forms/quick';

export default function Screen() {
  const p = useLocalSearchParams();
  const os = useOS();
  if (!os.S) return <Loading />;
  return <UploadDocForm id={p.id ? +p.id : 0} title={p.title || ''} />;
}
