import assert from 'node:assert/strict';
import { parseClientMessage, parseJsonMessage, parseServerMessage } from './src/ProtocolValidation';

/**
 * Deterministic mutation fuzzing of the protocol parser: random corruptions
 * of valid messages must either parse or throw a plain Error — never crash
 * with an unexpected exception type or hang.
 */

// Small seeded PRNG so failures are reproducible.
let seed = 0x5eed;
function random(): number {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
}

const validMessages: unknown[] = [
    {
        protocolVersion: 1,
        e2eeProtocol: 'libsodium-rust-v1',
        type: 'message',
        messageId: 'm-1',
        conversationId: 'c-1',
        sender: { accountId: 'alice', deviceId: 'alice-device' },
        recipient: { accountId: 'bob', deviceId: 'bob-device' },
        ciphertext: 'Y2lwaGVydGV4dA==',
        createdAt: 1,
    },
    {
        protocolVersion: 1,
        type: 'register_bundle',
        accountId: 'alice',
        deviceId: 'alice-device',
        bundle: {
            identityKey: 'aWRlbnRpdHk=',
            signedPrekey: 'c3Br',
            signature: 'c2ln',
            oneTimePrekeys: [{ keyId: 1, key: 'b3Br' }],
        },
    },
    { protocolVersion: 1, type: 'auth_challenge', accountId: 'alice', deviceId: 'alice-device' },
    { protocolVersion: 1, type: 'system', status: 'prekeys_low' },
];

const junkValues: unknown[] = [null, 0, -1, 1.5, '', 'x'.repeat(40000), [], {}, true, Number.NaN];

function mutate(value: unknown): unknown {
    const copy = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
    const keys = Object.keys(copy);
    const mutations = 1 + Math.floor(random() * 3);
    for (let index = 0; index < mutations; index += 1) {
        const key = keys[Math.floor(random() * keys.length)];
        const action = random();
        if (action < 0.4) {
            copy[key] = junkValues[Math.floor(random() * junkValues.length)];
        } else if (action < 0.7) {
            delete copy[key];
        } else if (typeof copy[key] === 'string') {
            copy[key] = (copy[key] as string).slice(0, Math.floor(random() * 4));
        } else {
            copy[key] = junkValues[Math.floor(random() * junkValues.length)];
        }
    }
    return copy;
}

let accepted = 0;
let rejected = 0;
for (let iteration = 0; iteration < 2000; iteration += 1) {
    const base = validMessages[Math.floor(random() * validMessages.length)];
    const mutated = mutate(base);
    for (const parser of [parseClientMessage, parseServerMessage]) {
        try {
            parser(mutated);
            accepted += 1;
        } catch (error) {
            assert.ok(error instanceof Error, `parser threw non-Error: ${String(error)}`);
            rejected += 1;
        }
    }
    try {
        parseJsonMessage(JSON.stringify(mutated), parseClientMessage);
    } catch (error) {
        assert.ok(error instanceof Error);
    }
}

// The fuzzer must actually exercise both paths.
assert.ok(accepted > 0 && rejected > 0, `accepted=${accepted} rejected=${rejected}`);

console.log(`protocol fuzz tests passed (accepted=${accepted}, rejected=${rejected})`);
