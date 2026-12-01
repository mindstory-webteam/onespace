import { useLocalSearchParams } from 'expo-router';
import { useOS } from '../../lib/os';
import { Loading } from '../../ui/kit';
import { RecordForm } from '../../forms/RecordForm';

export default function Screen() {
  const p = useLocalSearchParams();
  const { S } = useOS();
  if (!S) return <Loading />;
  return <RecordForm type={p.type} id={p.id ? +p.id : 0} defaults={{ client_id: p.client_id ? +p.client_id : '' }} />;
}
