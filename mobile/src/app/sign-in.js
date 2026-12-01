// Email one-time-code sign-in (same flow as the web login page), plus the server address.
import { useEffect, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { auth, getServer, health, normaliseServer, setServer } from '../lib/api';
import { useOS } from '../lib/os';
import { Btn, Card, Eyebrow, H1, IconBtn, Row, Small, Sub, T } from '../ui/kit';
import { Field, FormError } from '../ui/form';
import { Icon } from '../ui/Icon';
import { C, F } from '../ui/theme';

const logo = require('../../assets/mindstory-logo.png');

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

  const header = (
    <Row style={{ justifyContent: 'space-between' }}>
      <T w={700} size={28} ls={-1.6}>onespace<T w={700} size={28} color={C.brand}>.</T></T>
      <Image source={logo} accessibilityLabel="Mindstory Digital Partner" style={{ height: 36, width: 64 }} resizeMode="contain" />
    </Row>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.signin }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: challenge ? 12 : 40, width: '100%', maxWidth: 520, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
          {!challenge ? (
            <>
              {header}
              <Card style={{ marginTop: 48, padding: 22, paddingVertical: 28, gap: 18, borderRadius: 18 }}>
                <Eyebrow>Mindstory / Onespace</Eyebrow>
                <H1 size={30} style={{ marginTop: -8 }}>Your work.{'\n'}One clear place.</H1>
                <Sub style={{ marginTop: -6 }}>Sign in with your registered email. For your team and your clients.</Sub>
                {demo && (
                  <Card highlight style={{ padding: 12, flexDirection: 'row', gap: 8 }}>
                    <T w={600} size={12} color={C.activeText}>Demo mode</T>
                    <T size={12} color={C.highlightText} style={{ flex: 1 }}>Your sign-in code appears on screen instead of by email. Use a registered email.</T>
                  </Card>
                )}
                <Field label="Email address" type="email" value={email} onChange={setEmail} placeholder="you@company.com" />
                <FormError error={error} />
                {!!message && <T size={13} color="#75593f">{message}</T>}
                <Btn variant="primary" full label="Send sign-in code" busy={busy} disabled={!email.includes('@')} onPress={send} />
                <Small style={{ textAlign: 'center' }}>Client access is enabled by your account manager. Your first successful code verifies your email.</Small>
              </Card>
              <View style={{ marginTop: 18 }}>
                {editServer ? (
                  <Card style={{ padding: 16, gap: 10 }}>
                    <Field label="Onespace server address" type="url" value={server} onChange={setServerText} hint="Example: https://onespace.yourcompany.com or http://192.168.1.20:8000" />
                    {!!serverNote && <Small>{serverNote}</Small>}
                    <Row><Btn variant="primary" label="Save" onPress={saveServer} style={{ flex: 1 }} /><Btn label="Cancel" onPress={() => { setEditServer(false); setServerText(getServer()); setServerNote(''); }} style={{ flex: 1 }} /></Row>
                  </Card>
                ) : (
                  <Pressable onPress={() => setEditServer(true)} accessibilityRole="button" accessibilityLabel="Change server address" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 8 }}>
                    <Icon name="server" size={16} color={C.muted} />
                    <Small numberOfLines={1}>Server · {getServer()} · </Small><T w={600} size={12} color={C.activeText}>Change</T>
                  </Pressable>
                )}
                {!editServer && !!serverNote && <Small style={{ textAlign: 'center' }}>{serverNote}</Small>}
              </View>
              <View style={{ flex: 1, minHeight: 24 }} />
              <Small style={{ textAlign: 'center' }}>Less chasing. More meaningful work.</Small>
            </>
          ) : (
            <>
              <View style={{ marginLeft: -12 }}><IconBtn name="back" label="Back" plain size={22} onPress={reset} /></View>
              <Eyebrow style={{ marginTop: 24 }}>{demoCode ? 'Demo sign-in' : 'Check your inbox'}</Eyebrow>
              <H1>Enter your{'\n'}6-digit code</H1>
              {demoCode
                ? <Sub>Your code for <T w={600} size={13}>{email.trim()}</T> is shown below. It expires in 10 minutes and works once.</Sub>
                : <Sub>We sent it to <T w={600} size={13}>{email.trim()}</T>. It expires in 10 minutes and works once.</Sub>}
              {!!demoCode && (
                <Card style={{ marginTop: 22, padding: 16, alignItems: 'center', borderStyle: 'dashed', borderColor: '#e8b98f', backgroundColor: '#fffaf5' }}>
                  <Small color="#8a6a4c">Your demo sign-in code</Small>
                  <T w={700} size={30} ls={8} style={{ marginTop: 4 }} selectable accessibilityLabel={'Demo code ' + demoCode.split('').join(' ')}>{demoCode}</T>
                  <Small color="#8a6a4c" style={{ marginTop: 2 }}>Already filled in below. Tap Verify & sign in.</Small>
                </Card>
              )}
              <Pressable onPress={() => codeRef.current?.focus()} accessibilityLabel="6-digit code" style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 28 }}>
                {Array.from({ length: 6 }, (_, i) => (
                  <View key={i} style={{ flex: 1, maxWidth: 52, height: 56, borderRadius: 12, borderWidth: 1, borderColor: i === Math.min(code.length, 5) ? C.primary : C.input, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                    <T w={600} size={24}>{code[i] || ''}</T>
                  </View>
                ))}
              </Pressable>
              <TextInput ref={codeRef} value={code} autoFocus maxLength={6} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code"
                accessibilityLabel="6-digit code" onChangeText={t => { const v = t.replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6) verify(v); }}
                style={{ position: 'absolute', opacity: 0, width: 1, height: 1, fontFamily: F[400] }} />
              {!!message && <Card highlight style={{ marginTop: 20, padding: 12 }}><T size={12} color={C.highlightText}>{message}</T></Card>}
              <View style={{ marginTop: 12 }}><FormError error={error} /></View>
              <Btn variant="primary" full label="Verify & sign in" busy={busy} style={{ marginTop: 12 }} onPress={() => verify()} />
              <Btn variant="text" full label="Use another email / request a new code" style={{ marginTop: 10 }} onPress={reset} />
              <View style={{ flex: 1, minHeight: 24 }} />
              {!demoCode && <Small style={{ textAlign: 'center' }}>Keep this screen open. The code can fill in automatically from your email on iOS and Android.</Small>}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
