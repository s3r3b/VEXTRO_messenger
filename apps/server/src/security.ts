import { createPublicKey, verify } from 'node:crypto';

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

/**
 * Verifies an Ed25519 detached signature. The identity key is the raw
 * 32-byte public key, base64-encoded, as produced by the Rust facade.
 */
export function verifyEd25519Signature(
    identityKeyBase64: string,
    message: Buffer,
    signatureBase64: string,
): boolean {
    try {
        const rawPublicKey = Buffer.from(identityKeyBase64, 'base64');
        if (rawPublicKey.length !== 32) return false;
        const signature = Buffer.from(signatureBase64, 'base64');
        if (signature.length !== 64) return false;
        const publicKey = createPublicKey({
            key: Buffer.concat([ED25519_SPKI_PREFIX, rawPublicKey]),
            format: 'der',
            type: 'spki',
        });
        return verify(null, message, publicKey, signature);
    } catch {
        return false;
    }
}

/**
 * A prekey bundle is only trustworthy if the signed prekey is actually
 * signed by the identity key it claims to belong to. The Rust facade
 * signs the raw signed-prekey public key bytes.
 */
export function isValidSignedPrekey(bundle: {
    identityKey: string;
    signedPrekey: string;
    signature: string;
}): boolean {
    const signedPrekeyBytes = Buffer.from(bundle.signedPrekey, 'base64');
    if (signedPrekeyBytes.length !== 32) return false;
    return verifyEd25519Signature(bundle.identityKey, signedPrekeyBytes, bundle.signature);
}

export const AUTH_CHALLENGE_TTL_MS = 60_000;

export interface PendingChallenge {
    accountId: string;
    deviceId: string;
    value: string;
    expiresAt: number;
}

export function isChallengeValid(
    pending: PendingChallenge | null,
    accountId: string,
    deviceId: string,
    challenge: string,
    now: number = Date.now(),
): boolean {
    return (
        pending !== null &&
        pending.accountId === accountId &&
        pending.deviceId === deviceId &&
        pending.value === challenge &&
        pending.expiresAt > now
    );
}

/**
 * Fixed-window rate limiter keyed by an arbitrary string (connection or IP).
 * Windows are pruned lazily on access; callers should also prune
 * periodically if keys are unbounded.
 */
export class RateLimiter {
    private readonly windows = new Map<string, { count: number; windowStart: number }>();

    constructor(
        private readonly limit: number,
        private readonly windowMs: number,
    ) {}

    /** Returns true when the action is allowed, false when rate limited. */
    allow(key: string, now: number = Date.now()): boolean {
        const entry = this.windows.get(key);
        if (!entry || now - entry.windowStart >= this.windowMs) {
            this.windows.set(key, { count: 1, windowStart: now });
            return true;
        }
        if (entry.count >= this.limit) {
            return false;
        }
        entry.count += 1;
        return true;
    }

    prune(now: number = Date.now()): void {
        for (const [key, entry] of this.windows) {
            if (now - entry.windowStart >= this.windowMs) {
                this.windows.delete(key);
            }
        }
    }
}
