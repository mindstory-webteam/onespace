// Root navigator: fonts, app state, sign-in guard and the stack of screens and sheets.
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { OSProvider, useOS } from '../lib/os';
import { Loading } from '../ui/kit';
import { C } from '../ui/theme';

function Guard() {
  const { phase, S } = useOS();
  const segments = useSegments();
  useEffect(() => {
    const top = segments[0];
    if (phase === 'login' && top !== 'sign-in') router.replace('/sign-in');
    if (phase === 'app' && S && top === 'sign-in') router.replace('/');
    // Agency people never see the client portal and clients never see agency screens.
    if (phase === 'app' && S && S.user.client && top && top !== 'portal' && top !== 'record' && top !== 'sheet' && !['performance', 'funds'].includes(top)) router.replace('/portal');
    if (phase === 'app' && S && !S.user.client && top === 'portal') router.replace('/home');
  }, [phase, S, segments]);
  return null;
}

export default function RootLayout() {
  const [fonts] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  if (!fonts) return <Loading text="" />;
  return (
    <SafeAreaProvider>
      <OSProvider>
        <StatusBar style="dark" />
        <Guard />
        <Stack screenOptions={({ route }) => ({
          headerShown: false,
          contentStyle: { backgroundColor: C.bg },
          presentation: route.name.startsWith('sheet/') ? (Platform.OS === 'ios' ? 'modal' : 'modal') : 'card',
          animation: route.name.startsWith('sheet/') && Platform.OS === 'android' ? 'slide_from_bottom' : 'default',
        })}>
          <Stack.Screen name="index" options={{ animation: 'none' }} />
          <Stack.Screen name="sign-in" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="(tabs)" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="portal" options={{ animation: 'fade', gestureEnabled: false }} />
        </Stack>
      </OSProvider>
    </SafeAreaProvider>
  );
}
