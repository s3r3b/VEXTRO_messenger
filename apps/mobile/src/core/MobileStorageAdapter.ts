import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { type SecureStorageAdapter, type KeyPairBase64 } from '@vextro/crypto';
import { DurableMessageStore, type DurableKeyValueStore } from '../../../../packages/crypto/src/DurableMessageStore';

const KEYS = {
    IDENTITY_KEY: 'vextro_ik',
    SIGNED_PREKEY: 'vextro_spk',
    OPK_PREFIX: 'vextro_opk_',
    TRUSTED_PEER_PREFIX: 'vextro_peer_',
    // Index of stored one-time prekey ids (ids are not secret), so a hard
    // reset can delete every OPK instead of leaving orphaned private keys.
    OPK_INDEX: 'vextro_opk_index'
};

export class MobileStorageAdapter implements SecureStorageAdapter, DurableKeyValueStore {
    // --- 1. ENKLAWA SPRZĘTOWA (Klucze Prywatne) ---

    async saveIdentityKeyPair(keyPair: KeyPairBase64): Promise<void> {
        await SecureStore.setItemAsync(KEYS.IDENTITY_KEY, JSON.stringify(keyPair));
    }

    async saveSignedPrekeyPair(keyPair: KeyPairBase64): Promise<void> {
        await SecureStore.setItemAsync(KEYS.SIGNED_PREKEY, JSON.stringify(keyPair));
    }

    async saveOneTimePrekeys(keys: { keyId: number; keyPair: KeyPairBase64 }[]): Promise<void> {
        await Promise.all(
            keys.map(item =>
                SecureStore.setItemAsync(`${KEYS.OPK_PREFIX}${item.keyId}`, JSON.stringify(item.keyPair))
            )
        );
        const known = await this.getOneTimePrekeyIndex();
        const merged = Array.from(new Set([...known, ...keys.map(item => item.keyId)]));
        await AsyncStorage.setItem(KEYS.OPK_INDEX, JSON.stringify(merged));
    }

    private async getOneTimePrekeyIndex(): Promise<number[]> {
        const raw = await AsyncStorage.getItem(KEYS.OPK_INDEX);
        if (!raw) return [];
        try {
            const parsed: unknown = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.filter((id): id is number => Number.isInteger(id)) : [];
        } catch {
            return [];
        }
    }

    async getIdentityKeyPair(): Promise<KeyPairBase64 | null> {
        const data = await SecureStore.getItemAsync(KEYS.IDENTITY_KEY);
        return data ? JSON.parse(data) : null;
    }

    async getSignedPrekeyPair(): Promise<KeyPairBase64 | null> {
        const data = await SecureStore.getItemAsync(KEYS.SIGNED_PREKEY);
        return data ? JSON.parse(data) : null;
    }

    async getOneTimePrekey(keyId: number): Promise<KeyPairBase64 | null> {
        const data = await SecureStore.getItemAsync(`${KEYS.OPK_PREFIX}${keyId}`);
        return data ? JSON.parse(data) : null;
    }

    async getAllOneTimePrekeys(): Promise<{ keyId: number; keyPair: KeyPairBase64 }[]> {
        const index = await this.getOneTimePrekeyIndex();
        const entries: { keyId: number; keyPair: KeyPairBase64 }[] = [];
        for (const keyId of index) {
            const keyPair = await this.getOneTimePrekey(keyId);
            if (keyPair) entries.push({ keyId, keyPair });
        }
        return entries;
    }

    async removeOneTimePrekey(keyId: number): Promise<void> {
        await SecureStore.deleteItemAsync(`${KEYS.OPK_PREFIX}${keyId}`);
        const known = await this.getOneTimePrekeyIndex();
        await AsyncStorage.setItem(
            KEYS.OPK_INDEX,
            JSON.stringify(known.filter(id => id !== keyId)),
        );
    }

    async clearKeys(): Promise<void> {
        await SecureStore.deleteItemAsync(KEYS.IDENTITY_KEY);
        await SecureStore.deleteItemAsync(KEYS.SIGNED_PREKEY);
        const known = await this.getOneTimePrekeyIndex();
        await Promise.all(
            known.map(keyId => SecureStore.deleteItemAsync(`${KEYS.OPK_PREFIX}${keyId}`)),
        );
        await AsyncStorage.removeItem(KEYS.OPK_INDEX);
    }

    // --- 2. SZYBKI MAGAZYN ZAUFANIA (Klucze Publiczne / TOFU) ---

    async saveTrustedPeerIdentity(peerId: string, identityKeyBase64: string): Promise<void> {
        // Pinning TOFU musi byc odporny na podmiane, wiec trzymamy go
        // w SecureStore, a nie w jawnym AsyncStorage.
        await SecureStore.setItemAsync(`${KEYS.TRUSTED_PEER_PREFIX}${peerId}`, identityKeyBase64);
        await AsyncStorage.removeItem(`${KEYS.TRUSTED_PEER_PREFIX}${peerId}`);
    }

    async getTrustedPeerIdentity(peerId: string): Promise<string | null> {
        const secureValue = await SecureStore.getItemAsync(`${KEYS.TRUSTED_PEER_PREFIX}${peerId}`);
        if (secureValue !== null) return secureValue;
        // Migracja ze starego zapisu w AsyncStorage.
        const legacyValue = await AsyncStorage.getItem(`${KEYS.TRUSTED_PEER_PREFIX}${peerId}`);
        if (legacyValue !== null) {
            await SecureStore.setItemAsync(`${KEYS.TRUSTED_PEER_PREFIX}${peerId}`, legacyValue);
            await AsyncStorage.removeItem(`${KEYS.TRUSTED_PEER_PREFIX}${peerId}`);
        }
        return legacyValue;
    }

    async getItem(key: string): Promise<string | null> {
        return AsyncStorage.getItem(key);
    }

    async setItem(key: string, value: string): Promise<void> {
        await AsyncStorage.setItem(key, value);
    }

    async removeItem(key: string): Promise<void> {
        await AsyncStorage.removeItem(key);
    }
}

export const mobileStorageAdapter = new MobileStorageAdapter();
export const mobileMessageStore = new DurableMessageStore(mobileStorageAdapter);