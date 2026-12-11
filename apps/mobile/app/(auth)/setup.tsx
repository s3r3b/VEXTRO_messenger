import 'react-native-get-random-values';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { clientEngine } from '../../src/core/VextroClient';
import { useVextroStore } from '../../src/core/store';
import { colors } from '../../src/ui/theme';

function createAccountId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return `vxt_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

function isValidServerAddress(value: string): boolean {
  const match = /^(?:(?:wss?):\/\/)?(?:[a-zA-Z0-9.-]+|\[[\da-fA-F:]+\])(?::(\d{1,5}))?$/.exec(value);
  if (!match) return false;
  if (!match[1]) return true;

  const port = Number(match[1]);
  return port > 0 && port <= 65_535;
}

export default function SetupScreen() {
  const [accountId, setAccountId] = useState(createAccountId);
  const [serverAddress, setServerAddress] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const { setCredentials, setEnclaveReady } = useVextroStore();

  const connect = async () => {
    const address = serverAddress.trim();
    if (!isValidServerAddress(address)) {
      setErrorMessage('Wpisz poprawny adres relay, np. wss://relay.example.com.');
      return;
    }

    setErrorMessage(null);
    setIsConnecting(true);
    try {
      await clientEngine.init(accountId, address);
      setEnclaveReady(true);
      setCredentials(accountId, address);
    } catch (error) {
      clientEngine.disconnect();
      setErrorMessage(error instanceof Error ? error.message : 'Nie udało się połączyć z relayem.');
    } finally {
      setIsConnecting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandRow}>
            <View style={styles.brandMark}>
              <Text style={styles.brandMarkText}>V</Text>
            </View>
            <Text style={styles.brandName}>VEXTRO</Text>
          </View>

          <View style={styles.hero}>
            <View style={styles.eyebrow}>
              <View style={styles.eyebrowDot} />
              <Text style={styles.eyebrowText}>PRYWATNA KOMUNIKACJA</Text>
            </View>
            <Text style={styles.title}>Zacznij od{'\n'}bezpiecznej konfiguracji.</Text>
            <Text style={styles.subtitle}>
              Utworzymy lokalną tożsamość i połączymy aplikację z Twoim serwerem relay.
            </Text>
          </View>

          <View style={styles.formCard}>
            <Text style={styles.fieldLabel}>ADRES SERWERA RELAY</Text>
            <TextInput
              accessibilityLabel="Adres serwera relay"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              onChangeText={setServerAddress}
              placeholder="wss://relay.example.com"
              placeholderTextColor={colors.muted}
              returnKeyType="go"
              onSubmitEditing={() => void connect()}
              style={styles.input}
              value={serverAddress}
            />
            <Text style={styles.helperText}>Możesz też podać adres lokalny, np. 192.168.1.10:3000.</Text>

            <View style={styles.divider} />

            <View style={styles.identityHeading}>
              <Text style={styles.fieldLabel}>TWOJE LOSOWE ID KONTA</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Wygeneruj nowe ID konta"
                disabled={isConnecting}
                hitSlop={8}
                onPress={() => setAccountId(createAccountId())}
                style={[styles.regenerateButton, isConnecting && styles.regenerateButtonDisabled]}
              >
                <Text style={styles.regenerateText}>↻</Text>
              </Pressable>
            </View>
            <Text selectable style={styles.accountId}>{accountId}</Text>
            <Text style={styles.helperText}>To ID nie jest hasłem ani dowodem tożsamości.</Text>

            {errorMessage ? (
              <View accessibilityLiveRegion="polite" style={styles.errorBox}>
                <Text style={styles.errorTitle}>Nie udało się uruchomić</Text>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              disabled={isConnecting}
              onPress={() => void connect()}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && !isConnecting && styles.primaryButtonPressed,
                isConnecting && styles.primaryButtonDisabled,
              ]}
            >
              {isConnecting ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.primaryButtonText}>Połącz i utwórz konto</Text>
              )}
            </Pressable>
          </View>

          <View style={styles.notice}>
            <View style={styles.noticeIcon}>
              <Text style={styles.lockIcon}>⌑</Text>
            </View>
            <View style={styles.noticeCopy}>
              <Text style={styles.noticeTitle}>Szyfrowanie bez kompromisów</Text>
              <Text style={styles.noticeText}>
                Wiadomości pozostaną zablokowane do wysyłania, dopóki natywne E2EE nie będzie gotowe.
                Aplikacja nie użyje awaryjnego szyfrowania JavaScript.
              </Text>
            </View>
          </View>

          <Text style={styles.footer}>Twoje klucze powstają na urządzeniu.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 16, paddingBottom: 28 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMarkText: { color: colors.white, fontSize: 20, fontWeight: '800' },
  brandName: { color: colors.white, fontSize: 14, fontWeight: '800', letterSpacing: 2.4 },
  hero: { marginTop: 42, marginBottom: 28 },
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 },
  eyebrowDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accentBright },
  eyebrowText: { color: colors.accentBright, fontSize: 10, fontWeight: '700', letterSpacing: 1.6 },
  title: { color: colors.white, fontSize: 34, fontWeight: '700', letterSpacing: -1.2, lineHeight: 40 },
  subtitle: { color: colors.secondaryText, fontSize: 15, lineHeight: 23, marginTop: 13, maxWidth: 350 },
  formCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 22,
    padding: 20,
  },
  fieldLabel: { color: colors.secondaryText, fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  input: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    color: colors.white,
    fontSize: 15,
    height: 52,
    marginTop: 10,
    paddingHorizontal: 14,
  },
  helperText: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 8 },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 20 },
  identityHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  regenerateButton: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  regenerateButtonDisabled: { opacity: 0.45 },
  regenerateText: { color: colors.accentBright, fontSize: 20, lineHeight: 23 },
  accountId: { color: colors.white, fontSize: 13, fontWeight: '600', letterSpacing: 0.3, marginTop: 4 },
  errorBox: {
    backgroundColor: colors.dangerSurface,
    borderColor: colors.dangerBorder,
    borderWidth: 1,
    borderRadius: 12,
    marginTop: 16,
    padding: 12,
  },
  errorTitle: { color: colors.danger, fontSize: 13, fontWeight: '700' },
  errorText: { color: colors.secondaryText, fontSize: 12, lineHeight: 18, marginTop: 4 },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: colors.accent,
    borderRadius: 13,
    height: 52,
    justifyContent: 'center',
    marginTop: 20,
  },
  primaryButtonPressed: { backgroundColor: colors.accentPressed },
  primaryButtonDisabled: { opacity: 0.7 },
  primaryButtonText: { color: colors.white, fontSize: 14, fontWeight: '700' },
  notice: {
    flexDirection: 'row',
    gap: 13,
    backgroundColor: colors.infoSurface,
    borderColor: colors.infoBorder,
    borderWidth: 1,
    borderRadius: 16,
    marginTop: 18,
    padding: 15,
  },
  noticeIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: colors.infoIconSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockIcon: { color: colors.accentBright, fontSize: 20, fontWeight: '700' },
  noticeCopy: { flex: 1 },
  noticeTitle: { color: colors.white, fontSize: 13, fontWeight: '700' },
  noticeText: { color: colors.secondaryText, fontSize: 12, lineHeight: 18, marginTop: 5 },
  footer: { color: colors.muted, fontSize: 11, textAlign: 'center', marginTop: 22 },
});
