import 'react-native-get-random-values';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { vault } from '@vextro/crypto';
import { clientEngine } from '../../src/core/VextroClient';
import { useVextroStore } from '../../src/core/store';
import { colors } from '../../src/ui/theme';

/**
 * Registration / login panel.
 *
 * There is no password on the server: an account is a keypair generated on
 * this device, registration publishes the public prekey bundle to the relay,
 * and login proves possession of the identity key by signing a challenge.
 */

type Step = 'welcome' | 'create' | 'identity' | 'login';

const CREATE_PHASES = [
  'Generowanie tożsamości Ed25519',
  'Tworzenie signed prekey i one-time prekeys',
  'Rejestracja paczki kluczy na relayu',
  'Potwierdzenie rejestracji',
] as const;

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

/** Deterministic safety number from the identity public key (12 groups of 5). */
function safetyNumber(identityKeyBase64: string): string {
  const groups: string[] = [];
  let state = 0x811c9dc5;
  for (let group = 0; group < 12; group += 1) {
    let value = 0;
    for (let index = 0; index < 5; index += 1) {
      const char = identityKeyBase64.charCodeAt((group * 5 + index) % identityKeyBase64.length);
      state = ((state ^ char) * 0x01000193) >>> 0;
      value = (value * 10 + (state % 10)) % 100000;
    }
    groups.push(String(value).padStart(5, '0'));
  }
  return groups.join(' ');
}

export default function SetupScreen() {
  const [step, setStep] = useState<Step>('welcome');
  const [accountId, setAccountId] = useState(createAccountId);
  const [loginAccountId, setLoginAccountId] = useState('');
  const [serverAddress, setServerAddress] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [phase, setPhase] = useState(0);
  const [identityKey, setIdentityKey] = useState<string | null>(null);
  const phaseTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const { setCredentials, setEnclaveReady } = useVextroStore();

  useEffect(
    () => () => {
      if (phaseTimer.current) clearInterval(phaseTimer.current);
    },
    [],
  );

  const startPhaseTicker = () => {
    setPhase(0);
    phaseTimer.current = setInterval(() => {
      setPhase((current) => Math.min(current + 1, CREATE_PHASES.length - 1));
    }, 900);
  };

  const stopPhaseTicker = (complete: boolean) => {
    if (phaseTimer.current) clearInterval(phaseTimer.current);
    phaseTimer.current = null;
    if (complete) setPhase(CREATE_PHASES.length);
  };

  const createAccount = async () => {
    const address = serverAddress.trim();
    if (!isValidServerAddress(address)) {
      setErrorMessage('Wpisz poprawny adres relay, np. wss://relay.example.com.');
      setShowAdvanced(true);
      return;
    }
    setErrorMessage(null);
    setIsConnecting(true);
    startPhaseTicker();
    try {
      await clientEngine.init(accountId, address);
      stopPhaseTicker(true);
      setEnclaveReady(true);
      setIdentityKey(await vault.getIdentityPublicKey().catch(() => null));
      setStep('identity');
    } catch (error) {
      stopPhaseTicker(false);
      clientEngine.disconnect();
      setErrorMessage(error instanceof Error ? error.message : 'Nie udało się utworzyć konta.');
    } finally {
      setIsConnecting(false);
    }
  };

  const finishIdentity = () => {
    setCredentials(accountId, serverAddress.trim());
  };

  const login = async () => {
    const address = serverAddress.trim();
    const id = loginAccountId.trim();
    if (!id) {
      setErrorMessage('Wpisz ID konta.');
      return;
    }
    if (!isValidServerAddress(address)) {
      setErrorMessage('Wpisz poprawny adres relay, np. wss://relay.example.com.');
      setShowAdvanced(true);
      return;
    }
    setErrorMessage(null);
    setIsConnecting(true);
    try {
      await clientEngine.init(id, address);
      setEnclaveReady(true);
      setCredentials(id, address);
    } catch (error) {
      clientEngine.disconnect();
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Logowanie nie powiodło się. Klucze tego konta muszą istnieć na tym urządzeniu.',
      );
    } finally {
      setIsConnecting(false);
    }
  };

  const shareIdentity = async () => {
    await Share.share({
      message: `Moje ID konta VEXTRO: ${accountId}${
        identityKey ? `\nNumer bezpieczeństwa: ${safetyNumber(identityKey)}` : ''
      }`,
    });
  };

  const relayField = (
    <>
      <Pressable
        accessibilityRole="button"
        onPress={() => setShowAdvanced((value) => !value)}
        style={styles.advancedToggle}
      >
        <Text style={styles.advancedToggleText}>
          {showAdvanced ? 'Ukryj ustawienia zaawansowane' : 'Własny serwer relay'}
        </Text>
        <Text style={styles.advancedChevron}>{showAdvanced ? '⌃' : '⌄'}</Text>
      </Pressable>
      {showAdvanced ? (
        <>
          <Text style={[styles.fieldLabel, styles.fieldSpacing]}>ADRES SERWERA RELAY</Text>
          <TextInput
            accessibilityLabel="Adres serwera relay"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            onChangeText={setServerAddress}
            placeholder="wss://relay.example.com"
            placeholderTextColor={colors.muted}
            style={styles.input}
            value={serverAddress}
          />
          <Text style={styles.helperText}>
            Możesz też podać adres lokalny, np. 192.168.1.10:3000. Poza siecią lokalną używaj
            wss://.
          </Text>
        </>
      ) : null}
    </>
  );

  const errorBox = errorMessage ? (
    <View accessibilityLiveRegion="polite" style={styles.errorBox}>
      <Text style={styles.errorTitle}>Nie udało się</Text>
      <Text style={styles.errorText}>{errorMessage}</Text>
    </View>
  ) : null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brandRow}>
            <View style={styles.brandMark}>
              <Text style={styles.brandMarkText}>V</Text>
            </View>
            <Text style={styles.brandName}>VEXTRO</Text>
          </View>

          {step === 'welcome' ? (
            <>
              <View style={styles.hero}>
                <View style={styles.eyebrow}>
                  <View style={styles.eyebrowDot} />
                  <Text style={styles.eyebrowText}>PRYWATNA KOMUNIKACJA</Text>
                </View>
                <Text style={styles.title}>Konto to klucze,{'\n'}nie hasło.</Text>
                <Text style={styles.subtitle}>
                  Twoja tożsamość powstaje na tym urządzeniu. Serwer nigdy nie widzi klucza
                  prywatnego ani treści wiadomości.
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setStep('create')}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.primaryPressed]}
              >
                <Text style={styles.primaryButtonText}>Utwórz konto</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setStep('login')}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.primaryPressed]}
              >
                <Text style={styles.secondaryButtonText}>Mam już konto na tym urządzeniu</Text>
              </Pressable>
              <View style={styles.notice}>
                <View style={styles.noticeIcon}>
                  <Text style={styles.lockIcon}>⌑</Text>
                </View>
                <View style={styles.noticeCopy}>
                  <Text style={styles.noticeTitle}>Szyfrowanie end-to-end</Text>
                  <Text style={styles.noticeText}>
                    X3DH i Double Ratchet w natywnym module Rust. Bez modułu aplikacja odmawia
                    wysyłki zamiast używać słabszego szyfrowania.
                  </Text>
                </View>
              </View>
            </>
          ) : null}

          {step === 'create' ? (
            <>
              <View style={styles.hero}>
                <Text style={styles.title}>Tworzenie konta</Text>
                <Text style={styles.subtitle}>
                  Wygenerujemy tożsamość i paczkę kluczy prekey, a potem zarejestrujemy ją na
                  relayu.
                </Text>
              </View>
              <View style={styles.formCard}>
                <View style={styles.identityHeading}>
                  <Text style={styles.fieldLabel}>TWOJE LOSOWE ID KONTA</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Wygeneruj nowe ID konta"
                    disabled={isConnecting}
                    hitSlop={8}
                    onPress={() => setAccountId(createAccountId())}
                    style={[styles.regenerateButton, isConnecting && styles.disabled]}
                  >
                    <Text style={styles.regenerateText}>↻</Text>
                  </Pressable>
                </View>
                <Text selectable style={styles.accountId}>
                  {accountId}
                </Text>
                <Text style={styles.helperText}>
                  To ID podajesz znajomym. Nie jest hasłem ani dowodem tożsamości.
                </Text>
                {relayField}
                {errorBox}
                {isConnecting || phase > 0 ? (
                  <View style={styles.phaseList}>
                    {CREATE_PHASES.map((label, index) => (
                      <View key={label} style={styles.phaseRow}>
                        <Text
                          style={[
                            styles.phaseIcon,
                            index < phase && styles.phaseIconDone,
                            index === phase && styles.phaseIconActive,
                          ]}
                        >
                          {index < phase ? '✓' : index === phase ? '◷' : '○'}
                        </Text>
                        <Text style={[styles.phaseText, index < phase && styles.phaseTextDone]}>
                          {label}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  disabled={isConnecting}
                  onPress={() => void createAccount()}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    pressed && !isConnecting && styles.primaryPressed,
                    isConnecting && styles.disabled,
                  ]}
                >
                  {isConnecting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.primaryButtonText}>Generuj klucze i zarejestruj</Text>
                  )}
                </Pressable>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={isConnecting}
                onPress={() => setStep('welcome')}
                style={styles.backLink}
              >
                <Text style={styles.backLinkText}>← Wróć</Text>
              </Pressable>
            </>
          ) : null}

          {step === 'identity' ? (
            <>
              <View style={styles.hero}>
                <Text style={styles.title}>Twoja tożsamość</Text>
                <Text style={styles.subtitle}>
                  Konto jest zarejestrowane. Udostępnij ID znajomym, a numer bezpieczeństwa
                  porównajcie osobiście przy wrażliwych rozmowach.
                </Text>
              </View>
              <View style={styles.formCard}>
                <Text style={styles.fieldLabel}>ID KONTA</Text>
                <Text selectable style={styles.accountId}>
                  {accountId}
                </Text>
                {identityKey ? (
                  <>
                    <View style={styles.divider} />
                    <Text style={styles.fieldLabel}>NUMER BEZPIECZEŃSTWA</Text>
                    <Text selectable style={styles.safetyNumber}>
                      {safetyNumber(identityKey)}
                    </Text>
                  </>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void shareIdentity()}
                  style={({ pressed }) => [styles.secondaryButton, pressed && styles.primaryPressed]}
                >
                  <Text style={styles.secondaryButtonText}>Udostępnij ID konta</Text>
                </Pressable>
              </View>
              <View style={styles.warning}>
                <Text style={styles.warningIcon}>!</Text>
                <Text style={styles.warningText}>
                  Klucze istnieją tylko na tym urządzeniu. Bez kopii zapasowej utrata telefonu
                  oznacza utratę konta i historii.
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={finishIdentity}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.primaryPressed]}
              >
                <Text style={styles.primaryButtonText}>Przejdź do rozmów</Text>
              </Pressable>
            </>
          ) : null}

          {step === 'login' ? (
            <>
              <View style={styles.hero}>
                <Text style={styles.title}>Logowanie</Text>
                <Text style={styles.subtitle}>
                  Logowanie to podpisanie wyzwania relaya kluczem tożsamości z tego urządzenia.
                  Nie ma hasła do wpisania.
                </Text>
              </View>
              <View style={styles.formCard}>
                <Text style={styles.fieldLabel}>ID KONTA</Text>
                <TextInput
                  accessibilityLabel="ID konta"
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={setLoginAccountId}
                  placeholder="vxt_..."
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  value={loginAccountId}
                />
                {relayField}
                {errorBox}
                <Pressable
                  accessibilityRole="button"
                  disabled={isConnecting}
                  onPress={() => void login()}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    pressed && !isConnecting && styles.primaryPressed,
                    isConnecting && styles.disabled,
                  ]}
                >
                  {isConnecting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.primaryButtonText}>Zaloguj kluczem urządzenia</Text>
                  )}
                </Pressable>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={isConnecting}
                onPress={() => setStep('welcome')}
                style={styles.backLink}
              >
                <Text style={styles.backLinkText}>← Wróć</Text>
              </Pressable>
            </>
          ) : null}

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
  fieldSpacing: { marginTop: 16 },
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
  regenerateText: { color: colors.accentBright, fontSize: 20, lineHeight: 23 },
  accountId: { color: colors.white, fontSize: 13, fontWeight: '600', letterSpacing: 0.3, marginTop: 8 },
  safetyNumber: {
    color: colors.accentBright,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 1,
    lineHeight: 24,
    marginTop: 10,
  },
  advancedToggle: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 20,
    paddingVertical: 6,
  },
  advancedToggleText: { color: colors.accentBright, fontSize: 13, fontWeight: '600' },
  advancedChevron: { color: colors.accentBright, fontSize: 16 },
  phaseList: { marginTop: 20, gap: 10 },
  phaseRow: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  phaseIcon: { color: colors.muted, fontSize: 15, width: 18, textAlign: 'center' },
  phaseIconDone: { color: colors.online },
  phaseIconActive: { color: colors.accentBright },
  phaseText: { color: colors.secondaryText, fontSize: 13 },
  phaseTextDone: { color: colors.white },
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
  primaryPressed: { opacity: 0.8 },
  primaryButtonText: { color: colors.white, fontSize: 14, fontWeight: '700' },
  secondaryButton: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 13,
    borderWidth: 1,
    height: 52,
    justifyContent: 'center',
    marginTop: 12,
  },
  secondaryButtonText: { color: colors.white, fontSize: 14, fontWeight: '600' },
  disabled: { opacity: 0.55 },
  backLink: { alignItems: 'center', marginTop: 18, paddingVertical: 8 },
  backLinkText: { color: colors.secondaryText, fontSize: 13, fontWeight: '600' },
  notice: {
    flexDirection: 'row',
    gap: 13,
    backgroundColor: colors.infoSurface,
    borderColor: colors.infoBorder,
    borderWidth: 1,
    borderRadius: 16,
    marginTop: 22,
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
  warning: {
    alignItems: 'flex-start',
    backgroundColor: colors.warningSurface,
    borderColor: colors.warningBorder,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 11,
    marginTop: 18,
    padding: 15,
  },
  warningIcon: {
    backgroundColor: colors.warningIconSurface,
    borderRadius: 10,
    color: colors.warning,
    fontSize: 14,
    fontWeight: '800',
    height: 26,
    lineHeight: 26,
    overflow: 'hidden',
    textAlign: 'center',
    width: 26,
  },
  warningText: { color: colors.secondaryText, flex: 1, fontSize: 12, lineHeight: 18 },
  footer: { color: colors.muted, fontSize: 11, textAlign: 'center', marginTop: 22 },
});
