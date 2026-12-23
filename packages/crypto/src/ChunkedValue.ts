/**
 * Splitting large secret values into chunks that fit platform secure
 * storage limits (e.g. Expo SecureStore warns above ~2048 bytes).
 * Pure logic shared by all clients; storage itself stays platform-specific.
 */

export const DEFAULT_CHUNK_SIZE = 1500;

export interface ChunkManifest {
    version: 1;
    chunks: number;
    length: number;
}

export function splitValue(value: string, chunkSize: number = DEFAULT_CHUNK_SIZE): string[] {
    if (!Number.isInteger(chunkSize) || chunkSize <= 0) {
        throw new Error('Chunk size must be a positive integer.');
    }
    if (value.length === 0) {
        return [''];
    }
    const chunks: string[] = [];
    for (let offset = 0; offset < value.length; offset += chunkSize) {
        chunks.push(value.slice(offset, offset + chunkSize));
    }
    return chunks;
}

export function buildManifest(value: string, chunks: string[]): ChunkManifest {
    return { version: 1, chunks: chunks.length, length: value.length };
}

export function parseManifest(raw: string): ChunkManifest {
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new Error('Chunk manifest is not valid JSON.');
    }
    const manifest = parsed as Partial<ChunkManifest>;
    if (
        manifest.version !== 1 ||
        !Number.isInteger(manifest.chunks) ||
        (manifest.chunks as number) < 1 ||
        !Number.isInteger(manifest.length) ||
        (manifest.length as number) < 0
    ) {
        throw new Error('Chunk manifest has an unexpected shape.');
    }
    return manifest as ChunkManifest;
}

export function joinChunks(chunks: Array<string | null>, manifest: ChunkManifest): string {
    if (chunks.length !== manifest.chunks) {
        throw new Error(
            `Chunked value is incomplete: expected ${manifest.chunks} chunks, got ${chunks.length}.`,
        );
    }
    for (let index = 0; index < chunks.length; index += 1) {
        if (chunks[index] === null || chunks[index] === undefined) {
            throw new Error(`Chunked value is missing chunk ${index}.`);
        }
    }
    const value = (chunks as string[]).join('');
    if (value.length !== manifest.length) {
        throw new Error(
            `Chunked value length mismatch: expected ${manifest.length}, got ${value.length}.`,
        );
    }
    return value;
}
