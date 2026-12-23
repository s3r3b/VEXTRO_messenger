import { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useVextroStore } from '../../src/core/store';
import type { ChatConversation } from '../../src/core/store';
import { colors } from '../../src/ui/theme';
import { Avatar } from '../../src/ui/Avatar';

function formatListTime(timestamp: number): string {
  const date = new Date(timestamp);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
}

export default function ChatScreen() {
  const router = useRouter();
  const { userId, isEnclaveReady, conversations, messages, addConversation } = useVextroStore();
  const [search, setSearch] = useState('');
  const [isNewChatVisible, setNewChatVisible] = useState(false);
  const [peerAccountId, setPeerAccountId] = useState('');
  const [peerName, setPeerName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const conversationSummaries = useMemo(() => {
    return conversations
      .map((conversation) => {
        const own = messages.filter((message) => message.conversationId === conversation.id);
        const lastMessage = own.length > 0 ? own[own.length - 1] : null;
        const unreadCount = own.filter(
          (message) =>
            message.senderId !== userId && message.timestamp > (conversation.lastReadAt ?? 0),
        ).length;
        return { conversation, lastMessage, unreadCount };
      })
      .sort(
        (a, b) =>
          (b.lastMessage?.timestamp ?? b.conversation.createdAt) -
          (a.lastMessage?.timestamp ?? a.conversation.createdAt),
      );
  }, [conversations, messages, userId]);

  const filteredConversations = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return conversationSummaries;
    return conversationSummaries.filter(({ conversation }) =>
      `${conversation.displayName} ${conversation.peerAccountId}`.toLowerCase().includes(query),
    );
  }, [conversationSummaries, search]);

  const openConversation = (conversation: ChatConversation) => {
    router.push({
      pathname: '/(chat)/conversation',
      params: {
        peerId: conversation.peerAccountId,
        peerName: conversation.displayName,
      },
    });
  };

  const createConversation = () => {
    const id = peerAccountId.trim();
    const name = peerName.trim();
    if (!id) {
      setFormError('Wpisz ID konta rozmówcy.');
      return;
    }
    if (id === userId) {
      setFormError('Nie możesz rozpocząć rozmowy z własnym kontem.');
      return;
    }

    const conversation: ChatConversation = {
      id,
      peerAccountId: id,
      displayName: name || id,
      createdAt: Date.now(),
    };
    addConversation(conversation);
    setNewChatVisible(false);
    setPeerAccountId('');
    setPeerName('');
    setFormError(null);
    openConversation(conversation);
  };

  const closeNewChat = () => {
    setNewChatVisible(false);
    setPeerAccountId('');
    setPeerName('');
    setFormError(null);
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.topBar}>
          <View style={styles.brandRow}>
            <View style={styles.brandMark}><Text style={styles.brandMarkText}>V</Text></View>
            <Text style={styles.brandName}>VEXTRO</Text>
          </View>
          <View style={[styles.connectionPill, !isEnclaveReady && styles.connectionPillOffline]}>
            <View style={[styles.connectionDot, !isEnclaveReady && styles.connectionDotOffline]} />
            <Text style={styles.connectionText}>{isEnclaveReady ? 'RELAY ONLINE' : 'OFFLINE'}</Text>
          </View>
        </View>

        <View style={styles.greeting}>
          <Text style={styles.overline}>TWOJA PRZESTRZEŃ</Text>
          <Text style={styles.title}>Rozmowy</Text>
          <Text style={styles.subtitle}>Prywatne, bez zbędnych śladów.</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Otwórz ustawienia"
          onPress={() => router.push('/(chat)/settings')}
          style={({ pressed }) => [styles.identityCard, pressed && styles.rowPressed]}
        >
          <View style={styles.identityIcon}><Text style={styles.identityIconText}>⌑</Text></View>
          <View style={styles.identityCopy}>
            <Text style={styles.identityTitle}>To urządzenie</Text>
            <Text numberOfLines={1} style={styles.identityId}>{userId ?? 'Brak aktywnego ID konta'}</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>

        <View style={styles.sectionHeading}>
          <View>
            <Text style={styles.sectionTitle}>Wiadomości</Text>
            <Text style={styles.sectionCaption}>
              {conversations.length === 1 ? '1 rozmowa' : `${conversations.length} rozmów`}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Rozpocznij nową rozmowę"
            onPress={() => setNewChatVisible(true)}
            style={({ pressed }) => [styles.newChatButton, pressed && styles.buttonPressed]}
          >
            <Text style={styles.plus}>＋</Text>
            <Text style={styles.newChatText}>Nowa</Text>
          </Pressable>
        </View>

        {conversations.length > 0 ? (
          <>
            <View style={styles.searchBox}>
              <Text style={styles.searchIcon}>⌕</Text>
              <TextInput
                accessibilityLabel="Szukaj rozmowy"
                onChangeText={setSearch}
                placeholder="Szukaj po nazwie lub ID"
                placeholderTextColor={colors.muted}
                style={styles.searchInput}
                value={search}
              />
              {search ? (
                <Pressable accessibilityRole="button" onPress={() => setSearch('')} hitSlop={8}>
                  <Text style={styles.clearSearch}>×</Text>
                </Pressable>
              ) : null}
            </View>
            <View style={styles.conversationList}>
              {filteredConversations.map(({ conversation, lastMessage, unreadCount }, index) => (
                <Pressable
                  accessibilityRole="button"
                  key={conversation.id}
                  onPress={() => openConversation(conversation)}
                  style={({ pressed }) => [
                    styles.conversationRow,
                    index < filteredConversations.length - 1 && styles.conversationBorder,
                    pressed && styles.rowPressed,
                  ]}
                >
                  <Avatar label={conversation.displayName} seed={conversation.peerAccountId} />
                  <View style={styles.conversationCopy}>
                    <Text numberOfLines={1} style={styles.conversationName}>
                      {conversation.displayName}
                    </Text>
                    <Text numberOfLines={1} style={styles.conversationPreview}>
                      {lastMessage
                        ? `${lastMessage.senderId === userId ? 'Ty: ' : ''}${lastMessage.text}`
                        : conversation.peerAccountId}
                    </Text>
                  </View>
                  <View style={styles.conversationMeta}>
                    {lastMessage ? (
                      <Text style={styles.conversationTime}>
                        {formatListTime(lastMessage.timestamp)}
                      </Text>
                    ) : null}
                    {unreadCount > 0 ? (
                      <View style={styles.unreadBadge}>
                        <Text style={styles.unreadText}>{unreadCount}</Text>
                      </View>
                    ) : null}
                  </View>
                </Pressable>
              ))}
              {filteredConversations.length === 0 ? (
                <View style={styles.noResults}>
                  <Text style={styles.noResultsText}>Nie znaleziono rozmów dla „{search}”.</Text>
                </View>
              ) : null}
            </View>
          </>
        ) : (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIllustration}>
              <View style={styles.emptyBubbleOne}><Text style={styles.emptyBubbleGlyph}>•••</Text></View>
              <View style={styles.emptyBubbleTwo}><Text style={styles.emptyLock}>⌑</Text></View>
            </View>
            <Text style={styles.emptyTitle}>Tu zacznie się rozmowa</Text>
            <Text style={styles.emptyText}>
              Dodaj osobę za pomocą jej ID konta. Nie używamy numerów telefonu ani adresów e-mail.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setNewChatVisible(true)}
              style={({ pressed }) => [styles.emptyButton, pressed && styles.buttonPressed]}
            >
              <Text style={styles.emptyButtonText}>＋  Rozpocznij rozmowę</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.bottomNote}>
          <View style={styles.noteDivider} />
          <Text style={styles.bottomNoteText}>Wiadomości są szyfrowane end-to-end na tym urządzeniu.</Text>
        </View>
      </ScrollView>

      <Modal
        animationType="fade"
        onRequestClose={closeNewChat}
        transparent
        visible={isNewChatVisible}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable accessibilityRole="button" accessibilityLabel="Zamknij" onPress={closeNewChat} style={styles.modalDismissArea} />
          <View style={styles.modalCard}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalEyebrow}>NOWA ROZMOWA</Text>
                <Text style={styles.modalTitle}>Dodaj rozmówcę</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Zamknij" onPress={closeNewChat} style={styles.closeButton}>
                <Text style={styles.closeButtonText}>×</Text>
              </Pressable>
            </View>
            <Text style={styles.modalDescription}>Wpisz niepubliczne ID konta osoby, z którą chcesz rozmawiać.</Text>

            <Text style={styles.modalLabel}>ID KONTA</Text>
            <TextInput
              accessibilityLabel="ID konta rozmówcy"
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={(value) => {
                setPeerAccountId(value);
                setFormError(null);
              }}
              placeholder="vxt_..."
              placeholderTextColor={colors.muted}
              style={styles.modalInput}
              value={peerAccountId}
            />

            <Text style={[styles.modalLabel, styles.optionalLabel]}>NAZWA (OPCJONALNIE)</Text>
            <TextInput
              accessibilityLabel="Nazwa rozmówcy"
              autoCapitalize="words"
              onChangeText={setPeerName}
              placeholder="Jak zapisać tę osobę?"
              placeholderTextColor={colors.muted}
              style={styles.modalInput}
              value={peerName}
            />
            {formError ? <Text accessibilityLiveRegion="polite" style={styles.formError}>{formError}</Text> : null}

            <View style={styles.modalSecurityNote}>
              <Text style={styles.modalSecurityIcon}>⌑</Text>
              <Text style={styles.modalSecurityText}>
                Klucz rozmówcy zostanie przypięty przy pierwszej wiadomości (TOFU). Potwierdź go osobiście dla wrażliwych rozmów.
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={createConversation}
              style={({ pressed }) => [styles.modalPrimaryButton, pressed && styles.buttonPressed]}
            >
              <Text style={styles.modalPrimaryText}>Otwórz rozmowę</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 32, flexGrow: 1 },
  topBar: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  brandRow: { alignItems: 'center', flexDirection: 'row', gap: 9 },
  brandMark: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  brandMarkText: { color: colors.white, fontSize: 19, fontWeight: '800' },
  brandName: { color: colors.white, fontSize: 13, fontWeight: '800', letterSpacing: 2.1 },
  connectionPill: {
    alignItems: 'center',
    backgroundColor: colors.onlineSurface,
    borderColor: colors.onlineBorder,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  connectionPillOffline: { backgroundColor: colors.surface, borderColor: colors.border },
  connectionDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.online },
  connectionDotOffline: { backgroundColor: colors.muted },
  connectionText: { color: colors.secondaryText, fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  greeting: { marginTop: 34, marginBottom: 22 },
  overline: { color: colors.accentBright, fontSize: 10, fontWeight: '700', letterSpacing: 1.6 },
  title: { color: colors.white, fontSize: 31, fontWeight: '700', letterSpacing: -0.8, marginTop: 5 },
  subtitle: { color: colors.secondaryText, fontSize: 14, marginTop: 5 },
  identityCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 11,
    padding: 12,
  },
  identityIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.infoIconSurface, alignItems: 'center', justifyContent: 'center' },
  identityIconText: { color: colors.accentBright, fontSize: 22, fontWeight: '700' },
  identityCopy: { flex: 1 },
  identityTitle: { color: colors.white, fontSize: 12, fontWeight: '700' },
  identityId: { color: colors.muted, fontSize: 11, marginTop: 3 },
  sectionHeading: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginTop: 30, marginBottom: 14 },
  sectionTitle: { color: colors.white, fontSize: 17, fontWeight: '700' },
  sectionCaption: { color: colors.muted, fontSize: 11, marginTop: 4 },
  newChatButton: { alignItems: 'center', backgroundColor: colors.accent, borderRadius: 11, flexDirection: 'row', gap: 4, paddingHorizontal: 12, paddingVertical: 9 },
  buttonPressed: { opacity: 0.78 },
  plus: { color: colors.white, fontSize: 18, fontWeight: '400', lineHeight: 19 },
  newChatText: { color: colors.white, fontSize: 12, fontWeight: '700' },
  searchBox: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    height: 45,
    paddingHorizontal: 12,
  },
  searchIcon: { color: colors.muted, fontSize: 23, marginRight: 8 },
  searchInput: { flex: 1, color: colors.white, fontSize: 13, height: '100%' },
  clearSearch: { color: colors.secondaryText, fontSize: 22, paddingHorizontal: 4 },
  conversationList: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 16, borderWidth: 1, marginTop: 12, overflow: 'hidden' },
  conversationRow: { alignItems: 'center', flexDirection: 'row', minHeight: 76, paddingHorizontal: 14, paddingVertical: 12 },
  conversationBorder: { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  rowPressed: { backgroundColor: colors.surfaceRaised },
  avatar: { alignItems: 'center', backgroundColor: colors.avatarSurface, borderRadius: 18, height: 44, justifyContent: 'center', width: 44 },
  avatarText: { color: colors.accentBright, fontSize: 17, fontWeight: '700' },
  conversationCopy: { flex: 1, marginLeft: 12 },
  conversationName: { color: colors.white, fontSize: 14, fontWeight: '600' },
  conversationPreview: { color: colors.muted, fontSize: 11, marginTop: 5 },
  chevron: { color: colors.muted, fontSize: 21, lineHeight: 22 },
  conversationMeta: { alignItems: 'flex-end', gap: 6, marginLeft: 10 },
  conversationTime: { color: colors.muted, fontSize: 10 },
  unreadBadge: {
    alignItems: 'center',
    backgroundColor: colors.accent,
    borderRadius: 10,
    minWidth: 20,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  unreadText: { color: colors.white, fontSize: 10, fontWeight: '700' },
  noResults: { padding: 20 },
  noResultsText: { color: colors.secondaryText, fontSize: 13, textAlign: 'center' },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 12,
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  emptyIllustration: { height: 92, position: 'relative', width: 120 },
  emptyBubbleOne: {
    alignItems: 'center',
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderRadius: 15,
    borderWidth: 1,
    height: 53,
    justifyContent: 'center',
    left: 3,
    position: 'absolute',
    top: 5,
    width: 75,
  },
  emptyBubbleGlyph: { color: colors.muted, fontSize: 17, letterSpacing: 3 },
  emptyBubbleTwo: {
    alignItems: 'center',
    backgroundColor: colors.infoIconSurface,
    borderColor: colors.background,
    borderRadius: 14,
    borderWidth: 4,
    height: 52,
    justifyContent: 'center',
    position: 'absolute',
    right: 2,
    top: 34,
    width: 52,
  },
  emptyLock: { color: colors.accentBright, fontSize: 23, fontWeight: '700' },
  emptyTitle: { color: colors.white, fontSize: 16, fontWeight: '700', marginTop: 12 },
  emptyText: { color: colors.secondaryText, fontSize: 13, lineHeight: 20, marginTop: 8, maxWidth: 280, textAlign: 'center' },
  emptyButton: { alignItems: 'center', backgroundColor: colors.accent, borderRadius: 12, marginTop: 20, paddingHorizontal: 18, paddingVertical: 13 },
  emptyButtonText: { color: colors.white, fontSize: 13, fontWeight: '700' },
  bottomNote: { alignItems: 'center', marginTop: 'auto', paddingTop: 28 },
  noteDivider: { backgroundColor: colors.border, height: 1, marginBottom: 15, width: 42 },
  bottomNoteText: { color: colors.muted, fontSize: 10, textAlign: 'center' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.modalBackdrop },
  modalDismissArea: { flex: 1 },
  modalCard: { backgroundColor: colors.surface, borderColor: colors.border, borderTopLeftRadius: 25, borderTopRightRadius: 25, borderWidth: 1, paddingHorizontal: 23, paddingTop: 11, paddingBottom: 32 },
  modalHandle: { alignSelf: 'center', backgroundColor: colors.borderStrong, borderRadius: 2, height: 4, marginBottom: 20, width: 38 },
  modalHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  modalEyebrow: { color: colors.accentBright, fontSize: 9, fontWeight: '700', letterSpacing: 1.5 },
  modalTitle: { color: colors.white, fontSize: 22, fontWeight: '700', marginTop: 5 },
  closeButton: { alignItems: 'center', backgroundColor: colors.surfaceRaised, borderRadius: 11, height: 34, justifyContent: 'center', width: 34 },
  closeButtonText: { color: colors.secondaryText, fontSize: 24, lineHeight: 27 },
  modalDescription: { color: colors.secondaryText, fontSize: 13, lineHeight: 19, marginTop: 9, marginBottom: 22 },
  modalLabel: { color: colors.secondaryText, fontSize: 9, fontWeight: '700', letterSpacing: 1.1 },
  optionalLabel: { marginTop: 17 },
  modalInput: { backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderRadius: 11, borderWidth: 1, color: colors.white, fontSize: 14, height: 48, marginTop: 8, paddingHorizontal: 13 },
  formError: { color: colors.danger, fontSize: 12, marginTop: 9 },
  modalSecurityNote: { alignItems: 'flex-start', backgroundColor: colors.warningSurface, borderColor: colors.warningBorder, borderRadius: 12, borderWidth: 1, flexDirection: 'row', gap: 9, marginTop: 18, padding: 12 },
  modalSecurityIcon: { color: colors.warning, fontSize: 18, fontWeight: '700' },
  modalSecurityText: { color: colors.secondaryText, flex: 1, fontSize: 11, lineHeight: 17 },
  modalPrimaryButton: { alignItems: 'center', backgroundColor: colors.accent, borderRadius: 12, height: 50, justifyContent: 'center', marginTop: 18 },
  modalPrimaryText: { color: colors.white, fontSize: 13, fontWeight: '700' },
});
