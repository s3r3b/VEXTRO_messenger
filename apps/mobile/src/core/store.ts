import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { securePersistStorage } from '../services/securePersistStorage';

export type MessageDeliveryStatus = 'queued' | 'sent' | 'delivered' | 'failed';

// Definicja modelu wiadomości E2EE po odszyfrowaniu
export interface DecryptedMessage {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  timestamp: number;
  status: MessageDeliveryStatus;
}

export interface ChatConversation {
  id: string;
  peerAccountId: string;
  displayName: string;
  createdAt: number;
  lastReadAt?: number;
}

interface VextroState {
  userId: string | null;
  serverIp: string | null;
  isEnclaveReady: boolean;
  messages: DecryptedMessage[];
  conversations: ChatConversation[];

  setCredentials: (userId: string, serverIp: string) => void;
  setEnclaveReady: (status: boolean) => void;
  addMessage: (msg: DecryptedMessage) => void;
  updateMessageStatus: (messageId: string, status: MessageDeliveryStatus) => void;
  addConversation: (conversation: ChatConversation) => void;
  markConversationRead: (conversationId: string) => void;
  clearSession: () => void;
}

export const useVextroStore = create<VextroState>()(
  persist(
    (set) => ({
      userId: null,
      serverIp: null,
      isEnclaveReady: false,
      messages: [],
      conversations: [],

      setCredentials: (userId, serverIp) => set({ userId, serverIp }),
      setEnclaveReady: (status) => set({ isEnclaveReady: status }),
      addMessage: (msg) =>
        set((state) =>
          state.messages.some((message) => message.id === msg.id)
            ? state
            : { messages: [...state.messages, msg] },
        ),
      updateMessageStatus: (messageId, status) =>
        set((state) => ({
          messages: state.messages.map((message) =>
            message.id === messageId ? { ...message, status } : message,
          ),
        })),
      addConversation: (conversation) =>
        set((state) => {
          const existingIndex = state.conversations.findIndex(
            (item) => item.peerAccountId === conversation.peerAccountId,
          );
          if (existingIndex < 0) return { conversations: [conversation, ...state.conversations] };

          const updated = [...state.conversations];
          updated[existingIndex] = {
            ...updated[existingIndex],
            displayName:
              conversation.displayName === conversation.peerAccountId
                ? updated[existingIndex].displayName
                : conversation.displayName,
          };
          return { conversations: updated };
        }),
      markConversationRead: (conversationId) =>
        set((state) => ({
          conversations: state.conversations.map((conversation) =>
            conversation.id === conversationId
              ? { ...conversation, lastReadAt: Date.now() }
              : conversation,
          ),
        })),
      clearSession: () =>
        set({
          userId: null,
          serverIp: null,
          isEnclaveReady: false,
          messages: [],
          conversations: [],
        }),
    }),
    {
      name: 'vextro-secure-storage',
      version: 1,
      // Historia odszyfrowanych wiadomosci trafia do SecureStore (chunked),
      // nigdy do jawnego AsyncStorage. Stary zapis migruje przy pierwszym odczycie.
      storage: createJSONStorage(() => securePersistStorage),
      // Nie chcemy zapisywać stanu `isEnclaveReady`, bo przy każdym restarcie aplikacji
      // silnik E2EE musi na nowo załadować klucze z RAM-u i połączyć się przez WebSocket.
      partialize: (state) => ({
        userId: state.userId,
        serverIp: state.serverIp,
        messages: state.messages,
        conversations: state.conversations,
      }),
      migrate: (persistedState) => {
        const state = persistedState as Partial<VextroState>;
        return {
          ...state,
          messages: (state.messages ?? []).map((message) => ({
            ...message,
            conversationId: message.conversationId ?? message.senderId,
            status: message.status ?? 'delivered',
          })),
        } as VextroState;
      },
    },
  ),
);
