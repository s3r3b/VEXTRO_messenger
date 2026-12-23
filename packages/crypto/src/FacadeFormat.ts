import type { PrekeyBundlePayload } from './StorageAdapter';

/**
 * The Rust facade speaks snake_case JSON; the wire protocol and the
 * TypeScript clients speak camelCase. These converters are the single
 * place where the two formats meet, shared by Android, web and desktop.
 * The shared shape is pinned by packages/crypto/test-vectors.json.
 */

export interface RustPrekeyBundle {
    identity_key: string;
    signed_prekey: string;
    signature: string;
    one_time_prekeys: Array<{ key_id: number; key: string }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(record: Record<string, unknown>, field: string): string {
    const value = record[field];
    if (typeof value !== 'string' || value.length === 0) {
        throw new Error(`Rust prekey bundle is missing string field "${field}".`);
    }
    return value;
}

export function bundleFromRustJson(bundleJson: string): PrekeyBundlePayload {
    let parsed: unknown;
    try {
        parsed = JSON.parse(bundleJson);
    } catch {
        throw new Error('Rust prekey bundle is not valid JSON.');
    }
    if (!isRecord(parsed) || !Array.isArray(parsed.one_time_prekeys)) {
        throw new Error('Rust prekey bundle has an unexpected shape.');
    }
    return {
        identityKey: requireString(parsed, 'identity_key'),
        signedPrekey: requireString(parsed, 'signed_prekey'),
        signature: requireString(parsed, 'signature'),
        oneTimePrekeys: parsed.one_time_prekeys.map((entry) => {
            if (!isRecord(entry) || !Number.isInteger(entry.key_id)) {
                throw new Error('Rust prekey bundle has an invalid one-time prekey entry.');
            }
            return { keyId: entry.key_id as number, key: requireString(entry, 'key') };
        }),
    };
}

export function bundleToRustJson(bundle: PrekeyBundlePayload): string {
    const rustBundle: RustPrekeyBundle = {
        identity_key: bundle.identityKey,
        signed_prekey: bundle.signedPrekey,
        signature: bundle.signature,
        one_time_prekeys: bundle.oneTimePrekeys.map((entry) => ({
            key_id: entry.keyId,
            key: entry.key,
        })),
    };
    return JSON.stringify(rustBundle);
}
