import { useLocalSearchParams } from 'expo-router';
import { useOS } from '../../lib/os';
import { Loading } from '../../ui/kit';
import { LedgerForm } from '../../forms/sheets';

export default function Screen() {
  const p = useLocalSearchParams();
  const { S } = useOS();
  if (!S) return <Loading />;
  return <LedgerForm clientId={p.client_id ? +p.client_id : ''} />;
}
