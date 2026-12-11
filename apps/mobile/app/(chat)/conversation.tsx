import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../../src/ui/theme';

export default function ConversationScreen() {
  const router = useRouter();
  const { peerId = '', peerName = '' } = useLocalSearchParams<{ peerId: string; peerName?: string }>();
  const displayName = peerName.trim() || peerId;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.screen}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Wróć do rozmów"
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          >
            <Text style={styles.backIcon}>‹</Text>
          </Pressable>
          <View style={styles.avatar}><Text style={styles.avatarText}>{displayName.slice(0, 1).toUpperCase()}</Text></View>
          <View style={styles.headerCopy}>
            <Text numberOfLines={1} style={styles.peerName}>{displayName}</Text>
            <Text numberOfLines={1} style={styles.peerId}>{peerId}</Text>
          </View>
          <View style={styles.menuButton}><Text style={styles.menuText}>•••</Text></View>
        </View>

        <View style={styles.securityBanner}>
          <View style={styles.securityIcon}><Text style={styles.lockIcon}>⌑</Text></View>
          <View style={styles.securityCopy}>
            <Text style={styles.securityTitle}>Weryfikacja klucza wymagana</Text>
            <Text style={styles.securityText}>Nie wysyłaj wrażliwych informacji, dopóki nie potwierdzisz tożsamości rozmówcy.</Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.threadContent}>
          <View style={styles.datePill}><Text style={styles.dateText}>NOWA ROZMOWA</Text></View>
          <View style={styles.emptyThread}>
            <View style={styles.threadGlyph}><Text style={styles.threadLock}>⌑</Text></View>
            <Text style={styles.emptyTitle}>Początek czegoś prywatnego.</Text>
            <Text style={styles.emptyDescription}>
              Wiadomości pojawią się tutaj po uruchomieniu weryfikacji klucza i szyfrowania end-to-end.
            </Text>
            <View style={styles.protocolTag}>
              <View style={styles.protocolDot} />
              <Text style={styles.protocolText}>SZYFROWANIE NIEAKTYWNE</Text>
            </View>
          </View>
        </ScrollView>

        <View style={styles.composerArea}>
          <View style={styles.composer}>
            <TextInput
              accessibilityLabel="Treść wiadomości"
              editable={false}
              placeholder="Wysyłanie jest tymczasowo wyłączone"
              placeholderTextColor={colors.muted}
              style={styles.composerInput}
            />
            <View style={styles.sendButtonDisabled}><Text style={styles.sendIcon}>↑</Text></View>
          </View>
          <Text style={styles.composerCaption}>Wiadomości odblokujemy po aktywacji natywnego E2EE.</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { backgroundColor: colors.background, flex: 1 },
  screen: { flex: 1 },
  header: { alignItems: 'center', borderBottomColor: colors.border, borderBottomWidth: 1, flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingVertical: 11 },
  backButton: { alignItems: 'center', height: 38, justifyContent: 'center', width: 24 },
  pressed: { opacity: 0.65 },
  backIcon: { color: colors.white, fontSize: 35, fontWeight: '300', lineHeight: 38 },
  avatar: { alignItems: 'center', backgroundColor: colors.avatarSurface, borderRadius: 17, height: 40, justifyContent: 'center', width: 40 },
  avatarText: { color: colors.accentBright, fontSize: 16, fontWeight: '700' },
  headerCopy: { flex: 1 },
  peerName: { color: colors.white, fontSize: 14, fontWeight: '700' },
  peerId: { color: colors.muted, fontSize: 10, marginTop: 3 },
  menuButton: { alignItems: 'center', borderRadius: 10, height: 36, justifyContent: 'center', width: 36 },
  menuText: { color: colors.secondaryText, fontSize: 15, letterSpacing: 1 },
  securityBanner: { alignItems: 'flex-start', backgroundColor: colors.warningSurface, borderBottomColor: colors.warningBorder, borderBottomWidth: 1, borderTopColor: colors.warningBorder, borderTopWidth: 1, flexDirection: 'row', gap: 10, paddingHorizontal: 17, paddingVertical: 12 },
  securityIcon: { alignItems: 'center', backgroundColor: colors.warningIconSurface, borderRadius: 9, height: 28, justifyContent: 'center', width: 28 },
  lockIcon: { color: colors.warning, fontSize: 18, fontWeight: '700' },
  securityCopy: { flex: 1 },
  securityTitle: { color: colors.warning, fontSize: 11, fontWeight: '700' },
  securityText: { color: colors.secondaryText, fontSize: 10, lineHeight: 15, marginTop: 3 },
  threadContent: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 28, paddingVertical: 28 },
  datePill: { alignSelf: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 20, borderWidth: 1, marginBottom: 35, paddingHorizontal: 11, paddingVertical: 6 },
  dateText: { color: colors.muted, fontSize: 8, fontWeight: '700', letterSpacing: 1.2 },
  emptyThread: { alignItems: 'center', alignSelf: 'center', maxWidth: 300 },
  threadGlyph: { alignItems: 'center', backgroundColor: colors.infoIconSurface, borderColor: colors.infoBorder, borderRadius: 22, borderWidth: 1, height: 70, justifyContent: 'center', width: 70 },
  threadLock: { color: colors.accentBright, fontSize: 32, fontWeight: '700' },
  emptyTitle: { color: colors.white, fontSize: 17, fontWeight: '700', marginTop: 19, textAlign: 'center' },
  emptyDescription: { color: colors.secondaryText, fontSize: 13, lineHeight: 20, marginTop: 8, textAlign: 'center' },
  protocolTag: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 20, borderWidth: 1, flexDirection: 'row', gap: 7, marginTop: 18, paddingHorizontal: 10, paddingVertical: 7 },
  protocolDot: { backgroundColor: colors.warning, borderRadius: 3, height: 6, width: 6 },
  protocolText: { color: colors.secondaryText, fontSize: 8, fontWeight: '700', letterSpacing: 0.8 },
  composerArea: { borderTopColor: colors.border, borderTopWidth: 1, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 },
  composer: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 14, borderWidth: 1, flexDirection: 'row', minHeight: 50, paddingLeft: 14, paddingRight: 6 },
  composerInput: { color: colors.secondaryText, flex: 1, fontSize: 12, height: 48 },
  sendButtonDisabled: { alignItems: 'center', backgroundColor: colors.surfaceRaised, borderRadius: 11, height: 36, justifyContent: 'center', width: 36 },
  sendIcon: { color: colors.muted, fontSize: 20, fontWeight: '700' },
  composerCaption: { color: colors.muted, fontSize: 9, textAlign: 'center', marginTop: 9 },
});
