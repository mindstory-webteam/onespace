// Entry: opens sign-in, the agency app or the client portal depending on the session.
import { View } from 'react-native';
import { Redirect } from 'expo-router';
import { useOS } from '../lib/os';
import { Btn, H1, Loading, Sub, T } from '../ui/kit';
import { C } from '../ui/theme';
import { DevCredit } from '../ui/DevCredit';

export default function Index() {
  const { phase, S, error, retry, logout } = useOS();
  if (phase === 'loading') return <Loading />;
  if (phase === 'login') return <Redirect href="/sign-in" />;
  if (phase === 'app' && S) return <Redirect href={S.user.client ? '/portal' : '/home'} />;
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: C.signin, gap: 12 }}>
      <T w={600} size={28} ls={-1.4}>onespace<T w={600} size={28} color={C.brand}>.</T></T>
      <H1>{phase === 'blocked' ? 'Portal access' : 'Onespace could not open'}</H1>
      <Sub>{error}</Sub>
      {phase !== 'blocked' && <Btn variant="primary" label="Try again" onPress={retry} />}
      <Btn label="Sign out" onPress={logout} />
      <DevCredit style={{ position: 'absolute', left: 0, right: 0, bottom: 28 }} />
    </View>
  );
}
