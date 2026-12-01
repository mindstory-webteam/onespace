import { useLocalSearchParams } from 'expo-router';
import { useOS } from '../../lib/os';
import { Loading } from '../../ui/kit';
import { AgreementPreview } from '../../forms/sheets';

export default function Screen() {
  const p = useLocalSearchParams();
  const { S } = useOS();
  if (!S) return <Loading />;
  return <AgreementPreview stashKey={p.key} />;
}
