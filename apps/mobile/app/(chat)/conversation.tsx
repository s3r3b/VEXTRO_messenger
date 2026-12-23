import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MAX_MESSAGE_TEXT_LENGTH } from '@vextro/crypto';
import { useVextroStore } from '../../src/core/store';
import { clientEngine } from '../../src/core/VextroClient';
import { Avatar } from '../../src/ui/Avatar';
import { MessageBubble } from '../../src/ui/MessageBubble';
import { colors } from '../../src/ui/theme';

function createMessageId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return `msg_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

export default function ConversationScreen() {
  const router = useRouter();
  const { peerId = '', peerName = '' } = useLocalSearchParams<{
    peerId: string;
    peerName?: string;
  }>();
  const displayName = peerName.trim() || peerId;
  const { userId, isEnclaveReady, messages, addMessage, updateMessageStatus, markConversationRead } =
    useVextroStore();
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const listRef = useRef<FlatList>(null);

  const conversationMessages = useMemo(
    () =>
      messages
        .filter((message) => message.conversationId === peerId)
        .sort((a, b) => a.timestamp - b.timestamp),
    [messages, peerId],
  );

  useEffect(() => {
    markConversationRead(peerId);
  }, [markConversationRead, peerId, conversationMessages.length]);

  const trimmedDraft = draft.trim();
  const canSend = trimmedDraft.length > 0;
  const showCounter = draft.length > MAX_MESSAGE_TEXT_LENGTH - 500;

  const send = async () => {
    if (!canSend || !userId) return;
    const messageId = createMessageId();
    addMessage({
      id: messageId,
      conversationId: peerId,
      senderId: userId,
      text: trimmedDraft,
      timestamp: Date.now(),
      status: 'queued',
    });
    setDraft('');
    setSendError(null);
    try {
      await clientEngine.sendText(peerId, trimmedDraft, messageId);
      updateMessageStatus(messageId, 'sent');
    } catch {
      updateMessageStatus(messageId, 'failed');
      setSendError(
        'Wiadomość nie została wysłana. Sprawdź połączenie z relayem i czy rozmówca ma zarejestrowane klucze. Tekst nie opuścił urządzenia w jawnej formie.',
      );
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.screen}
      >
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
          <Avatar label={displayName} seed={peerId} size={40} />
          <View style={styles.headerCopy}>
            <Text numberOfLines={1} style={styles.peerName}>
              {displayName}
            </Text>
            <Text numberOfLines={1} style={styles.peerStatus}>
              {isEnclaveReady ? 'Relay online · klucz niezweryfikowany' : 'Offline'}
            </Text>
          </View>
          <View style={styles.menuButton}>
            <Text style={styles.menuText}>•••</Text>
          </View>
        </View>

        <View style={styles.securityBanner}>
          <Text style={styles.securityIcon}>⌑</Text>
          <Text style={styles.securityText}>
            Wiadomości są szyfrowane end-to-end. Klucz rozmówcy jest przypinany przy pierwszym
            kontakcie (TOFU) — potwierdź go osobiście, zanim wyślesz wrażliwe informacje.
          </Text>
        </View>

        <FlatList
          ref={listRef}
          contentContainerStyle={styles.threadContent}
          data={conversationMessages}
          keyExtractor={(message) => message.id}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          renderItem={({ item }) => (
            <MessageBubble isOwn={item.senderId === userId} message={item} />
          )}
          ListEmptyComponent={
            <View style={styles.emptyThread}>
              <View style={styles.threadGlyph}>
                <Text style={styles.threadLock}>⌑</Text>
              </View>
              <Text style={styles.emptyTitle}>Początek czegoś prywatnego.</Text>
              <Text style={styles.emptyDescription}>
                Pierwsza wiadomość założy zaszyfrowaną sesję z rozmówcą.
              </Text>
              <View style={styles.protocolTag}>
                <View style={styles.protocolDot} />
                <Text style={styles.protocolText}>E2EE · TOFU</Text>
              </View>
            </View>
          }
        />

        {sendError ? (
          <View accessibilityLiveRegion="polite" style={styles.errorBox}>
            <Text style={styles.errorText}>{sendError}</Text>
          </View>
        ) : null}

        <View style={styles.composerArea}>
          <View style={styles.composer}>
            <TextInput
              accessibilityLabel="Treść wiadomości"
              maxLength={MAX_MESSAGE_TEXT_LENGTH}
              multiline
              onChangeText={setDraft}
              placeholder="Wiadomość"
              placeholderTextColor={colors.muted}
              style={styles.composerInput}
              value={draft}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Wyślij wiadomość"
              disabled={!canSend}
              onPress={() => void send()}
              style={({ pressed }) => [
                styles.sendButton,
                !canSend && styles.sendButtonDisabled,
                pressed && canSend && styles.pressed,
              ]}
            >
              <Text style={styles.sendIcon}>↑</Text>
            </Pressable>
          </View>
          <View style={styles.composerFooter}>
            <Text style={styles.composerCaption}>Limit {MAX_MESSAGE_TEXT_LENGTH} znaków</Text>
            {showCounter ? (
              <Text style={styles.counter}>
                {draft.length}/{MAX_MESSAGE_TEXT_LENGTH}
              </Text>
            ) : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { backgroundColor: colors.background, flex: 1 },
  screen: { flex: 1 },
  pressed: { opacity: 0.65 },
  header: {
    alignItems: 'center',
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  backButton: { alignItems: 'center', height: 38, justifyContent: 'center', width: 24 },
  backIcon: { color: colors.white, fontSize: 35, fontWeight: '300', lineHeight: 38 },
  headerCopy: { flex: 1 },
  peerName: { color: colors.white, fontSize: 14, fontWeight: '700' },
  peerStatus: { color: colors.muted, fontSize: 10, marginTop: 3 },
  menuButton: { alignItems: 'center', height: 36, justifyContent: 'center', width: 36 },
  menuText: { color: colors.secondaryText, fontSize: 15, letterSpacing: 1 },
  securityBanner: {
    alignItems: 'flex-start',
    backgroundColor: colors.warningSurface,
    borderBottomColor: colors.warningBorder,
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: 9,
    paddingHorizontal: 17,
    paddingVertical: 10,
  },
  securityIcon: { color: colors.warning, fontSize: 17, fontWeight: '700' },
  securityText: { color: colors.secondaryText, flex: 1, fontSize: 11, lineHeight: 16 },
  threadContent: { flexGrow: 1, justifyContent: 'flex-end', paddingVertical: 14 },
  emptyThread: { alignItems: 'center', paddingHorizontal: 28, paddingVertical: 28 },
  threadGlyph: {
    alignItems: 'center',
    backgroundColor: colors.infoIconSurface,
    borderColor: colors.infoBorder,
    borderRadius: 22,
    borderWidth: 1,
    height: 70,
    justifyContent: 'center',
    width: 70,
  },
  threadLock: { color: colors.accentBright, fontSize: 32, fontWeight: '700' },
  emptyTitle: { color: colors.white, fontSize: 17, fontWeight: '700', marginTop: 19, textAlign: 'center' },
  emptyDescription: {
    color: colors.secondaryText,
    fontSize: 13,
    lineHeight: 20,
    marginTop: 8,
    textAlign: 'center',
  },
  protocolTag: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 7,
    marginTop: 18,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  protocolDot: { backgroundColor: colors.warning, borderRadius: 3, height: 6, width: 6 },
  protocolText: { color: colors.secondaryText, fontSize: 8, fontWeight: '700', letterSpacing: 0.8 },
  errorBox: {
    backgroundColor: colors.dangerSurface,
    borderColor: colors.dangerBorder,
    borderRadius: 12,
    borderWidth: 1,
    marginHorizontal: 16,
    marginTop: 8,
    padding: 11,
  },
  errorText: { color: colors.danger, fontSize: 12, lineHeight: 17 },
  composerArea: {
    borderTopColor: colors.border,
    borderTopWidth: 1,
    paddingBottom: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  composer: {
    alignItems: 'flex-end',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
  },
  composerInput: {
    color: colors.white,
    flex: 1,
    fontSize: 15,
    maxHeight: 120,
    minHeight: 38,
    paddingVertical: 8,
  },
  sendButton: {
    alignItems: 'center',
    backgroundColor: colors.accent,
    borderRadius: 13,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  sendButtonDisabled: { backgroundColor: colors.surfaceRaised },
  sendIcon: { color: colors.white, fontSize: 20, fontWeight: '700' },
  composerFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 7,
    paddingHorizontal: 4,
  },
  composerCaption: { color: colors.muted, fontSize: 10 },
  counter: { color: colors.warning, fontSize: 10, fontWeight: '700' },
});
