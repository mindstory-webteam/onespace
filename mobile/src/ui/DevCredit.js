// "Developed by Mind Pixel" credit shown at the bottom of every sign-in screen.
import { Image, View } from 'react-native';
import { Small } from './kit';

const devLogo = require('../../assets/mindpixel-logo.png');

export function DevCredit({ style }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, style]} accessible accessibilityLabel="Developed by Mind Pixel">
      <Small>Developed by</Small>
      <Image source={devLogo} style={{ width: 96, height: 17 }} resizeMode="contain" />
    </View>
  );
}
