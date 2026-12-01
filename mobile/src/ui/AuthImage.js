// Images served by the API (profile photos, delivery screenshots) need the bearer token.
// Native platforms send headers with the image request; browsers cannot, so on web the
// image is fetched with the token and shown from a temporary blob URL.
import { useEffect, useState } from 'react';
import { Image, Platform, View } from 'react-native';
import { authHeaders, url } from '../lib/api';
import { C } from './theme';

export function AuthImage({ path, style, alt, resizeMode = 'cover' }) {
  const [webSrc, setSrc] = useState(null);
  const src = Platform.OS === 'web' ? webSrc : path ? { uri: url(path), headers: authHeaders() } : null;
  useEffect(() => {
    if (!path || Platform.OS !== 'web') return undefined;
    let live = true, objectUrl = '';
    fetch(url(path), { headers: authHeaders() })
      .then(r => (r.ok ? r.blob() : null))
      .then(b => { if (b && live) { objectUrl = URL.createObjectURL(b); setSrc({ uri: objectUrl }); } })
      .catch(() => {});
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [path]);
  if (!src) return <View style={[style, { backgroundColor: C.mono }]} accessibilityLabel={alt} />;
  return <Image source={src} style={style} accessibilityLabel={alt} resizeMode={resizeMode} />;
}
