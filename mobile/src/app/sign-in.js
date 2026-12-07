// Email one-time-code sign-in (same flow as the web login page), plus the server address.
import { useEffect, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { auth, getServer, health, normaliseServer, setServer } from '../lib/api';
import { useOS } from '../lib/os';
import { Btn, Card, Eyebrow, H1, H2, IconBtn, Row, Small, Sub, T } from '../ui/kit';
import { Field, FormError } from '../ui/form';
import { Icon } from '../ui/Icon';
import { C, F } from '../ui/theme';

const logo = require('../../assets/mindstory-logo.png');
const devLogo = require('../../assets/mindpixel-logo.png');

export default function SignIn() {
  const os = useOS();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [server, setServerText] = useState(getServer());
  const [editServer, setEditServer] = useState(false);
  const [serverNote, setServerNote] = useState('');
  const [demo, setDemo] = useState(false);
  const [demoCode, setDemoCode] = useState('');
  const codeRef = useRef(null);

  // Demo mode (server setting ONESPACE_DEMO_OTP=1): codes are shown on screen instead of emailed.
  useEffect(() => {
    let live = true;
    if (editServer) return () => { live = false; };
    health(getServer()).then(d => { if (live) setDemo(!!d.demo_otp); }).catch(() => { if (live) setDemo(false); });
    return () => { live = false; };
  }, [editServer]);

  async function send() {
    setBusy(true); setError(''); setMessage('');
    try {
      const out = await auth.request(email.trim());
      setChallenge(out.challenge);
      setMessage(out.message);
      setDemoCode(out.demo_code || '');
      setCode(out.demo_code || '');
      setTimeout(() => codeRef.current?.focus(), 250);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function verify(value = code) {
    if (value.length !== 6) { setError('Enter the 6-digit code from your email.'); return; }
    setBusy(true); setError('');
    try {
      const out = await auth.verify(challenge, value);
      await os.signedIn(out.token);
    } catch (e) { setError(e.message); setBusy(false); }
  }

  function reset() {
    setChallenge(''); setCode(''); setError(''); setDemoCode('');
    setMessage('Wait one minute before requesting another code.');
  }

  async function saveServer() {
    const v = normaliseServer(server);
    setServerNote('Checking…');
    try {
      await health(v);
      await setServer(v);
      setServerText(v);
      setServerNote('Connected to ' + v);
      setEditServer(false);
    } catch {
      setServerNote(`Could not reach ${v}/api/health. Check the address and that the server is running.`);
    }
  }

  const serverBlock = editServer ? (
    <Card style={{ padding: 16, gap: 10 }}>
      <Field label="Onespace server address" type="url" value={server} onChange={setServerText} hint="Example: https://onespace.yourcompany.com or http://192.168.1.20:8000" />
      {!!serverNote && <Small>{serverNote}</Small>}
      <Row><Btn variant="primary" label="Save" onPress={saveServer} style={{ flex: 1 }} /><Btn label="Cancel" onPress={() => { setEditServer(false); setServerText(getServer()); setServerNote(''); }} style={{ flex: 1 }} /></Row>
    </Card>
  ) : (
    <Pressable onPress={() => setEditServer(true)} accessibilityRole="button" accessibilityLabel="Change server address" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 8 }}>
      <Icon name="server" size={16} color={C.muted} />
      <Small numberOfLines={1} style={{ flexShrink: 1 }}>Server · {getServer()} · </Small><T w={600} size={12.5} color={C.activeText}>Change</T>
    </Pressable>
  );

  // Step 1: peach welcome area with the logo, and a white panel with the email form.
  if (!challenge) return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.peach }} edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', paddingHorizontal: 28, paddingTop: 40, paddingBottom: 32 }}>
            <View style={{ backgroundColor: C.paper, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 16, borderWidth: 1, borderColor: C.highlightLine }}>
              <Image source={logo} accessibilityLabel="Mindstory Digital Partner" style={{ height: 34, width: 60 }} resizeMode="contain" />
            </View>
            <T w={700} size={40} ls={-2} lh={44} style={{ marginTop: 24 }}>onespace<T w={700} size={40} color={C.brand}>.</T></T>
            <T w={600} size={20} ls={-0.4} color={C.body} center style={{ marginTop: 10 }}>Your work. One clear place.</T>
            <T size={14} color={C.peachText} center style={{ marginTop: 4 }}>For your team and your clients.</T>
          </View>
          <View style={{ flex: 1, backgroundColor: C.paper, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 28, paddingBottom: 28 }}>
            <View style={{ width: '100%', maxWidth: 480, alignSelf: 'center', gap: 16, flex: 1 }}>
              <View>
                <H2 size={22}>Sign in</H2>
                <Sub style={{ marginTop: 4 }}>Use your registered email. We’ll send a 6-digit code.</Sub>
              </View>
              {demo && (
                <View style={{ padding: 12, borderRadius: 12, backgroundColor: C.peach, flexDirection: 'row', gap: 8 }}>
                  <T w={700} size={12.5} color={C.activeText}>Demo mode</T>
                  <T size={12.5} color={C.peachText} style={{ flex: 1 }}>Your sign-in code appears on screen instead of by email. Use a registered email.</T>
                </View>
              )}
              <Field label="Email address" type="email" value={email} onChange={setEmail} placeholder="you@company.com" />
              <FormError error={error} />
              {!!message && <T size={13} color={C.peachText}>{message}</T>}
              <Btn variant="primary" full label="Send sign-in code" busy={busy} disabled={!email.includes('@')} onPress={send} style={{ minHeight: 52 }} />
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', backgroundColor: C.bg, borderRadius: 12, padding: 12 }}>
                <Icon name="shield" size={18} color={C.muted} />
                <Small style={{ flex: 1 }}>Client access is enabled by your account manager. Your first successful code verifies your email.</Small>
              </View>
              {serverBlock}
              {!editServer && !!serverNote && <Small style={{ textAlign: 'center' }}>{serverNote}</Small>}
              <View style={{ flex: 1, minHeight: 8 }} />
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }} accessible accessibilityLabel="Developed by Mind Pixel">
                <Small>Developed by</Small>
                <Image source={devLogo} style={{ width: 96, height: 17 }} resizeMode="contain" />
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );

  // Step 2: the 6-digit code.
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingTop: 8, paddingBottom: 28, width: '100%', maxWidth: 520, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
          <Row style={{ marginHorizontal: -8 }}>
            <IconBtn name="back" label="Back" size={20} color={C.ink} onPress={reset} />
            <Small w={600} style={{ flex: 1, textAlign: 'center' }}>Step 2 of 2</Small>
            <View style={{ width: 44 }} />
          </Row>
          <View style={{ height: 4, borderRadius: 4, backgroundColor: C.primary, marginTop: 10 }} />
          <Eyebrow style={{ marginTop: 28 }}>{demoCode ? 'Demo sign-in' : 'Check your inbox'}</Eyebrow>
          <H1>Enter your 6-digit code</H1>
          {demoCode
            ? <Sub>Your code for <T w={700} size={14}>{email.trim()}</T> is shown below. It expires in 10 minutes and works once.</Sub>
            : <Sub>We sent it to <T w={700} size={14}>{email.trim()}</T>. It expires in 10 minutes and works once.</Sub>}
          {!!demoCode && (
            <View style={{ marginTop: 22, padding: 16, alignItems: 'center', borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: C.activeLine, backgroundColor: C.peach }}>
              <Small color={C.peachText}>Your demo sign-in code</Small>
              <T w={700} size={30} ls={8} style={{ marginTop: 4 }} selectable accessibilityLabel={'Demo code ' + demoCode.split('').join(' ')}>{demoCode}</T>
              <Small color={C.peachText} style={{ marginTop: 2 }}>Already filled in below. Tap Verify & sign in.</Small>
            </View>
          )}
          <Pressable onPress={() => codeRef.current?.focus()} accessibilityLabel="6-digit code" style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 28 }}>
            {Array.from({ length: 6 }, (_, i) => {
              const current = i === Math.min(code.length, 5);
              return (
                <View key={i} style={{ flex: 1, maxWidth: 56, height: 60, borderRadius: 12, borderWidth: current ? 2 : 1, borderColor: current ? C.primary : C.input, backgroundColor: code[i] || current ? C.paper : C.bg, alignItems: 'center', justifyContent: 'center' }}>
                  <T w={700} size={26}>{code[i] || ''}</T>
                </View>
              );
            })}
          </Pressable>
          <TextInput ref={codeRef} value={code} autoFocus maxLength={6} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code"
            accessibilityLabel="6-digit code" onChangeText={t => { const v = t.replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6) verify(v); }}
            style={{ position: 'absolute', opacity: 0, width: 1, height: 1, fontFamily: F[400] }} />
          {!!message && <View style={{ marginTop: 18, padding: 12, borderRadius: 12, backgroundColor: C.peach }}><T size={12.5} color={C.peachText}>{message}</T></View>}
          <View style={{ marginTop: 12 }}><FormError error={error} /></View>
          <Btn variant="primary" full label="Verify & sign in" busy={busy} style={{ marginTop: 12, minHeight: 52 }} onPress={() => verify()} />
          <Btn full label="Use another email / request a new code" style={{ marginTop: 10 }} onPress={reset} />
          <View style={{ flex: 1, minHeight: 24 }} />
          {!demoCode && <Small style={{ textAlign: 'center' }}>Keep this screen open. The code can fill in automatically from your email on iOS and Android.</Small>}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
