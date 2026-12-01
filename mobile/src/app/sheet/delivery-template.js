import { useLocalSearchParams } from 'expo-router';
import { useOS } from '../../lib/os';
import { Loading } from '../../ui/kit';
import { DeliveryTemplateForm } from '../../forms/delivery';

export default function Screen() {
  const p = useLocalSearchParams();
  const { S } = useOS();
  if (!S) return <Loading />;
  return <DeliveryTemplateForm tid={p.tid || ''} />;
}
