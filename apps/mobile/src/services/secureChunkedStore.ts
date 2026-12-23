import * as SecureStore from 'expo-secure-store';
import { buildManifest, joinChunks, parseManifest, splitValue } from '@vextro/crypto';

/**
 * Stores values larger than the SecureStore per-item limit by splitting
 * them into chunks, each kept in SecureStore (hardware-backed on Android).
 * A small manifest records the chunk count and total length so truncated
 * or partially deleted values are detected instead of silently used.
 *
 * Layout for key `k`: `k.manifest`, `k.chunk.0`, `k.chunk.1`, ...
 * Chunks are written before the manifest, so an interrupted write leaves
 * either the previous manifest (old value) or no manifest at all.
 * Values written by older versions as a single plain item under `k`
 * are still readable and are migrated on the next write.
 */

function manifestKey(key: string): string {
    return `${key}.manifest`;
}

function chunkKey(key: string, index: number): string {
    return `${key}.chunk.${index}`;
}

async function readManifest(key: string) {
    const raw = await SecureStore.getItemAsync(manifestKey(key));
    return raw ? parseManifest(raw) : null;
}

export async function setChunkedSecureItem(key: string, value: string): Promise<void> {
    const previous = await readManifest(key).catch(() => null);
    const chunks = splitValue(value);

    for (let index = 0; index < chunks.length; index += 1) {
        await SecureStore.setItemAsync(chunkKey(key, index), chunks[index]);
    }
    await SecureStore.setItemAsync(manifestKey(key), JSON.stringify(buildManifest(value, chunks)));

    // Remove leftovers from a previously longer value and the legacy plain item.
    if (previous && previous.chunks > chunks.length) {
        for (let index = chunks.length; index < previous.chunks; index += 1) {
            await SecureStore.deleteItemAsync(chunkKey(key, index));
        }
    }
    await SecureStore.deleteItemAsync(key);
}

export async function getChunkedSecureItem(key: string): Promise<string | null> {
    const manifest = await readManifest(key);
    if (!manifest) {
        // Legacy format: single plain SecureStore item.
        return SecureStore.getItemAsync(key);
    }
    const chunks = await Promise.all(
        Array.from({ length: manifest.chunks }, (_, index) =>
            SecureStore.getItemAsync(chunkKey(key, index)),
        ),
    );
    return joinChunks(chunks, manifest);
}

export async function deleteChunkedSecureItem(key: string): Promise<void> {
    const manifest = await readManifest(key).catch(() => null);
    if (manifest) {
        for (let index = 0; index < manifest.chunks; index += 1) {
            await SecureStore.deleteItemAsync(chunkKey(key, index));
        }
        await SecureStore.deleteItemAsync(manifestKey(key));
    }
    await SecureStore.deleteItemAsync(key);
}
