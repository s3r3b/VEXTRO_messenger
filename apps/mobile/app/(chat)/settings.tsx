import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useVextroStore } from '../../src/core/store';
import { clientEngine } from '../../src/core/VextroClient';
import { Avatar } from '../../src/ui/Avatar';
import { colors } from '../../src/ui/theme';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text selectable style={styles.rowValue}>
        {value}
      </Text>
    </View>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const { userId, serverIp, isEnclaveReady, conversations, messages, clearSession } =
    useVextroStore();
  const [isClearing, setIsClearing] = useState(false);

  const confirmClearSession = () => {
    Alert.alert(
      'Wyczyścić sesję?',
      'Usuniesz lokalną historię, rozmowy i dane połączenia z tego urządzenia. Klucze tożsamości w SecureStore pozostaną — pełny reset tożsamości to osobna operacja.',
      [
        { text: 'Anuluj', style: 'cancel' },
        {
          text: 'Wyczyść',
          style: 'destructive',
          onPress: () => {
            setIsClearing(true);
            clientEngine.disconnect();
            clearSession();
            router.replace('/(auth)/setup');
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Wróć do rozmów"
            hitSlop={8}
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          >
            <Text style={styles.backIcon}>‹</Text>
          </Pressable>
          <Text style={styles.title}>Ustawienia</Text>
        </View>

        <View style={styles.profileCard}>
          <Avatar label={userId ?? '?'} seed={userId ?? 'vextro'} size={56} />
          <View style={styles.profileCopy}>
            <Text style={styles.profileTitle}>To urządzenie</Text>
            <Text selectable numberOfLines={1} style={styles.profileId}>
              {userId ?? 'Brak aktywnego ID konta'}
            </Text>
            <View style={styles.statusRow}>
              <View
                style={[styles.statusDot, !isEnclaveReady && styles.statusDotOffline]}
              />
              <Text style={styles.statusText}>
                {isEnclaveReady ? 'Połączono z relayem' : 'Brak połączenia z relayem'}
              </Text>
            </View>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Połączenie</Text>
        <View style={styles.card}>
          <Row label="Serwer relay" value={serverIp ?? '—'} />
          <View style={styles.divider} />
          <Row label="Limit wiadomości" value="5 000 znaków" />
        </View>

        <Text style={styles.sectionTitle}>Dane lokalne</Text>
        <View style={styles.card}>
          <Row label="Rozmowy" value={String(conversations.length)} />
          <View style={styles.divider} />
          <Row label="Wiadomości w historii" value={String(messages.length)} />
          <View style={styles.divider} />
          <Row label="Magazyn historii" value="SecureStore (szyfrowany sprzętowo)" />
        </View>

        <Text style={styles.sectionTitle}>Bezpieczeństwo</Text>
        <View style={styles.card}>
          <Text style={styles.noteText}>
            Wiadomości są szyfrowane end-to-end przez natywny moduł Rust (X3DH + Double
            Ratchet). Klucze rozmówców są przypinane przy pierwszym kontakcie (TOFU); zmiana
            klucza blokuje wysyłkę.
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={isClearing}
          onPress={confirmClearSession}
          style={({ pressed }) => [
            styles.dangerButton,
            pressed && styles.pressed,
            isClearing && styles.dangerButtonDisabled,
          ]}
        >
          <Text style={styles.dangerText}>Wyczyść sesję na tym urządzeniu</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { backgroundColor: colors.background, flex: 1 },
  content: { paddingBottom: 36, paddingHorizontal: 22, paddingTop: 10 },
  pressed: { opacity: 0.65 },
  header: { alignItems: 'center', flexDirection: 'row', gap: 8, marginBottom: 22 },
  backButton: { alignItems: 'center', height: 38, justifyContent: 'center', width: 24 },
  backIcon: { color: colors.white, fontSize: 35, fontWeight: '300', lineHeight: 38 },
  title: { color: colors.white, fontSize: 24, fontWeight: '700' },
  profileCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 14,
    padding: 16,
  },
  profileCopy: { flex: 1 },
  profileTitle: { color: colors.white, fontSize: 15, fontWeight: '700' },
  profileId: { color: colors.muted, fontSize: 11, marginTop: 4 },
  statusRow: { alignItems: 'center', flexDirection: 'row', gap: 6, marginTop: 8 },
  statusDot: { backgroundColor: colors.online, borderRadius: 3, height: 6, width: 6 },
  statusDotOffline: { backgroundColor: colors.muted },
  statusText: { color: colors.secondaryText, fontSize: 11 },
  sectionTitle: {
    color: colors.secondaryText,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginBottom: 10,
    marginTop: 26,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  row: { paddingVertical: 12 },
  rowLabel: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  rowValue: { color: colors.white, fontSize: 13, marginTop: 5 },
  divider: { backgroundColor: colors.border, height: StyleSheet.hairlineWidth },
  noteText: { color: colors.secondaryText, fontSize: 12, lineHeight: 18, paddingVertical: 12 },
  dangerButton: {
    alignItems: 'center',
    backgroundColor: colors.dangerSurface,
    borderColor: colors.dangerBorder,
    borderRadius: 13,
    borderWidth: 1,
    marginTop: 30,
    paddingVertical: 15,
  },
  dangerButtonDisabled: { opacity: 0.5 },
  dangerText: { color: colors.danger, fontSize: 13, fontWeight: '700' },
});
