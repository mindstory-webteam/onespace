import { useOS } from '../../lib/os';
import { Loading } from '../../ui/kit';
import { CreateMenu } from '../../forms/sheets';

export default function Screen() {
  const { S } = useOS();
  if (!S) return <Loading />;
  return <CreateMenu />;
}
