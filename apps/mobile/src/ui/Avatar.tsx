import { StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

const PALETTE = ['#28213E', '#12332B', '#33231F', '#1D2A44', '#332B12', '#2B1836'];

function colorFor(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return PALETTE[hash % PALETTE.length];
}

export function Avatar({
  label,
  seed,
  size = 44,
}: {
  label: string;
  seed: string;
  size?: number;
}) {
  const initial = (label.trim() || '?').slice(0, 1).toUpperCase();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.avatar,
        {
          backgroundColor: colorFor(seed),
          borderRadius: size * 0.4,
          height: size,
          width: size,
        },
      ]}
    >
      <Text style={[styles.initial, { fontSize: size * 0.4 }]}>{initial}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: 'center', justifyContent: 'center' },
  initial: { color: colors.accentBright, fontWeight: '700' },
});
