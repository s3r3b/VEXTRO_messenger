import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bundleFromRustJson, bundleToRustJson } from './src/FacadeFormat';
import { MAX_MESSAGE_TEXT_LENGTH } from './src/Protocol';

const vectors = JSON.parse(readFileSync(`${__dirname}/test-vectors.json`, 'utf8'));

// The shared vector pins both formats and the message length limit.
assert.equal(vectors.maxMessageTextLength, MAX_MESSAGE_TEXT_LENGTH);
assert.deepEqual(bundleFromRustJson(JSON.stringify(vectors.rustPrekeyBundle)), vectors.wirePrekeyBundle);
assert.deepEqual(JSON.parse(bundleToRustJson(vectors.wirePrekeyBundle)), vectors.rustPrekeyBundle);

// Malformed facade output is rejected, never partially accepted.
assert.throws(() => bundleFromRustJson('not json'));
assert.throws(() => bundleFromRustJson(JSON.stringify({ identity_key: 'x' })));
assert.throws(() =>
    bundleFromRustJson(
        JSON.stringify({ ...vectors.rustPrekeyBundle, one_time_prekeys: [{ key_id: 'bad', key: 'k' }] }),
    ),
);
// camelCase wire format must not be accepted as Rust format.
assert.throws(() => bundleFromRustJson(JSON.stringify(vectors.wirePrekeyBundle)));

console.log('facade format tests passed');
