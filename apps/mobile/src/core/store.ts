import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Definicja modelu wiadomości E2EE po odszyfrowaniu
export interface DecryptedMessage {
  id: string;
  senderId: string;
  text: string;
  timestamp: number;
}

export interface ChatConversation {
  id: string;
  peerAccountId: string;
  displayName: string;
  createdAt: number;
}

interface VextroState {
  userId: string | null;
  serverIp: string | null;
  isEnclaveReady: boolean;
  messages: DecryptedMessage[];
  conversations: ChatConversation[];
  
  // Akcje
  setCredentials: (userId: string, serverIp: string) => void;
  setEnclaveReady: (status: boolean) => void;
  addMessage: (msg: DecryptedMessage) => void;
  addConversation: (conversation: ChatConversation) => void;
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
      addMessage: (msg) => set((state) => ({ messages: [...state.messages, msg] })),
      addConversation: (conversation) => set((state) => {
        const existingIndex = state.conversations.findIndex(
          (item) => item.peerAccountId === conversation.peerAccountId,
        );
        if (existingIndex < 0) return { conversations: [conversation, ...state.conversations] };

        const updated = [...state.conversations];
        updated[existingIndex] = {
          ...updated[existingIndex],
          displayName: conversation.displayName === conversation.peerAccountId
            ? updated[existingIndex].displayName
            : conversation.displayName,
        };
        return { conversations: updated };
      }),
      clearSession: () => set({
        userId: null,
        serverIp: null,
        isEnclaveReady: false,
        messages: [],
        conversations: [],
      }),
    }),
    {
      name: 'vextro-secure-storage', // Unikalny klucz w AsyncStorage
      storage: createJSONStorage(() => AsyncStorage),
      // Nie chcemy zapisywać stanu `isEnclaveReady`, bo przy każdym restarcie aplikacji
      // silnik E2EE musi na nowo załadować klucze z RAM-u i połączyć się przez WebSocket.
      partialize: (state) => ({ 
        userId: state.userId, 
        serverIp: state.serverIp,
        messages: state.messages,
        conversations: state.conversations,
      }),
    }
  )
);