import 'react-native-get-random-values';
import { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useVextroStore } from '../src/core/store';
import { clientEngine } from '../src/core/VextroClient';
import { colors } from '../src/ui/theme';

export default function RootLayout() {
  const {
    userId,
    serverIp,
    isEnclaveReady,
    setEnclaveReady,
    addMessage,
    addConversation,
    updateMessageStatus,
  } = useVextroStore();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    clientEngine.setOnMessageListener(({ envelope, plaintext }) => {
      addConversation({
        id: envelope.sender.accountId,
        peerAccountId: envelope.sender.accountId,
        displayName: envelope.sender.accountId,
        createdAt: envelope.createdAt,
      });
      addMessage({
        id: envelope.messageId,
        conversationId: envelope.sender.accountId,
        senderId: envelope.sender.accountId,
        text: plaintext,
        timestamp: envelope.createdAt,
        status: 'delivered',
      });
    });
    clientEngine.setOnAckListener((messageId, status) => {
      updateMessageStatus(messageId, status === 'delivered' ? 'delivered' : 'sent');
    });
  }, [addConversation, addMessage, updateMessageStatus]);

  useEffect(() => {
    const isAuthGroup = segments[0] === '(auth)';
    
    if (!userId || !serverIp) {
      if (!isAuthGroup) router.replace('/(auth)/setup');
    } else if (!isEnclaveReady) {
      clientEngine.init(userId, serverIp)
        .then(() => setEnclaveReady(true))
        // Dodane jawne typowanie: err: unknown
        .catch((err: unknown) => console.error("KRYTYCZNY BŁĄD ENKLAWY:", err));
    } else {
      if (isAuthGroup) router.replace('/(chat)');
    }
  }, [userId, serverIp, isEnclaveReady, segments]);

  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.accentBright,
        headerTitleStyle: { fontWeight: 'bold' },
        contentStyle: { backgroundColor: colors.background },
      }}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(chat)" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}