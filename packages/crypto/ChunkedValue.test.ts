import assert from 'node:assert/strict';
import { buildManifest, joinChunks, parseManifest, splitValue } from './src/ChunkedValue';

// Small value fits in one chunk.
assert.deepEqual(splitValue('abc'), ['abc']);
assert.deepEqual(splitValue(''), ['']);

// Large secret JSON (e.g. 50 one-time prekey secrets) splits and rejoins losslessly.
const secret = JSON.stringify({
    one_time_prekeys: Array.from({ length: 50 }, (_, index) => ({
        key_id: index,
        key_pair: { public_key: 'A'.repeat(44), private_key: 'B'.repeat(88) },
    })),
});
const chunks = splitValue(secret);
assert.ok(chunks.length > 1);
assert.ok(chunks.every((chunk) => chunk.length <= 1500));
const manifest = parseManifest(JSON.stringify(buildManifest(secret, chunks)));
assert.equal(joinChunks(chunks, manifest), secret);

// Missing or truncated chunks are detected, never silently accepted.
assert.throws(() => joinChunks([chunks[0], null], manifest));
assert.throws(() => joinChunks(chunks.slice(0, -1), manifest));
assert.throws(() => joinChunks([...chunks.slice(0, -1), 'x'], manifest));
assert.throws(() => parseManifest('not json'));
assert.throws(() => parseManifest(JSON.stringify({ version: 2, chunks: 1, length: 1 })));
assert.throws(() => splitValue('abc', 0));

console.log('chunked value tests passed');
