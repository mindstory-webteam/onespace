import { useLocalSearchParams } from 'expo-router';
import { useOS } from '../../lib/os';
import { Loading } from '../../ui/kit';
import { PersonForm } from '../../forms/sheets';

export default function Screen() {
  const p = useLocalSearchParams();
  const { S } = useOS();
  if (!S) return <Loading />;
  return <PersonForm id={p.id ? +p.id : 0} />;
}
