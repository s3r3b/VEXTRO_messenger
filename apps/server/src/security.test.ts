import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import {
    AUTH_CHALLENGE_TTL_MS,
    isChallengeValid,
    isValidSignedPrekey,
    RateLimiter,
    verifyEd25519Signature,
} from './security';

// Build a bundle the same way the Rust facade does: Ed25519 identity key
// signing the raw signed-prekey public key bytes.
const identity = generateKeyPairSync('ed25519');
const identityPublicRaw = identity.publicKey
    .export({ format: 'der', type: 'spki' })
    .subarray(-32);
const signedPrekeyRaw = randomBytes(32);
const signature = sign(null, signedPrekeyRaw, identity.privateKey);

const bundle = {
    identityKey: identityPublicRaw.toString('base64'),
    signedPrekey: signedPrekeyRaw.toString('base64'),
    signature: signature.toString('base64'),
};
assert.equal(isValidSignedPrekey(bundle), true);

// Tampered signed prekey, signature or identity key must be rejected.
assert.equal(
    isValidSignedPrekey({ ...bundle, signedPrekey: randomBytes(32).toString('base64') }),
    false,
);
assert.equal(
    isValidSignedPrekey({ ...bundle, signature: randomBytes(64).toString('base64') }),
    false,
);
assert.equal(isValidSignedPrekey({ ...bundle, identityKey: 'not-a-key' }), false);
assert.equal(isValidSignedPrekey({ ...bundle, signedPrekey: 'AA==' }), false);

// Auth challenge signature verification.
const payload = Buffer.from('account.device.challenge', 'utf8');
const authSignature = sign(null, payload, identity.privateKey).toString('base64');
assert.equal(verifyEd25519Signature(bundle.identityKey, payload, authSignature), true);
assert.equal(
    verifyEd25519Signature(bundle.identityKey, Buffer.from('other'), authSignature),
    false,
);

// Challenge expiry and binding to account/device.
const pending = {
    accountId: 'alice',
    deviceId: 'alice-device',
    value: 'challenge-value',
    expiresAt: 1_000 + AUTH_CHALLENGE_TTL_MS,
};
assert.equal(isChallengeValid(pending, 'alice', 'alice-device', 'challenge-value', 2_000), true);
assert.equal(
    isChallengeValid(pending, 'alice', 'alice-device', 'challenge-value', pending.expiresAt + 1),
    false,
);
assert.equal(isChallengeValid(pending, 'bob', 'alice-device', 'challenge-value', 2_000), false);
assert.equal(isChallengeValid(null, 'alice', 'alice-device', 'challenge-value', 2_000), false);

// Rate limiter: allows up to the limit per window, then blocks, then resets.
const limiter = new RateLimiter(3, 60_000);
assert.equal(limiter.allow('ip-1', 0), true);
assert.equal(limiter.allow('ip-1', 1), true);
assert.equal(limiter.allow('ip-1', 2), true);
assert.equal(limiter.allow('ip-1', 3), false);
assert.equal(limiter.allow('ip-2', 3), true);
assert.equal(limiter.allow('ip-1', 60_001), true);

console.log('server security tests passed');
