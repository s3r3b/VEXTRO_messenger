import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    deleteChunkedSecureItem,
    getChunkedSecureItem,
    setChunkedSecureItem,
} from './secureChunkedStore';

/**
 * Zustand persist storage backed by chunked SecureStore, so decrypted
 * message history and conversation metadata never sit in plaintext
 * AsyncStorage. Values larger than the SecureStore per-item limit are
 * split into chunks by secureChunkedStore.
 *
 * Migration: a value left in AsyncStorage by older versions is copied
 * into secure storage on first read and then deleted from AsyncStorage.
 */
export const securePersistStorage = {
    getItem: async (name: string): Promise<string | null> => {
        const secureValue = await getChunkedSecureItem(name);
        if (secureValue !== null) {
            return secureValue;
        }
        const legacyValue = await AsyncStorage.getItem(name);
        if (legacyValue !== null) {
            await setChunkedSecureItem(name, legacyValue);
            await AsyncStorage.removeItem(name);
        }
        return legacyValue;
    },
    setItem: async (name: string, value: string): Promise<void> => {
        await setChunkedSecureItem(name, value);
    },
    removeItem: async (name: string): Promise<void> => {
        await deleteChunkedSecureItem(name);
        await AsyncStorage.removeItem(name);
    },
};
