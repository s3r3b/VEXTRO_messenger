import assert from 'node:assert/strict';
import { ConnectionRegistry, isSameEnvelope, type SocketLike } from './relay';

function fakeSocket(): SocketLike & { sent: string[] } {
    return {
        readyState: 1,
        sent: [],
        send(data: string) {
            this.sent.push(data);
        },
    };
}

// Reconnect race: closing the stale socket must not unregister the fresh one.
const registry = new ConnectionRegistry();
const stale = fakeSocket();
const fresh = fakeSocket();
registry.register('alice', stale);
registry.register('alice', fresh);
registry.unregister('alice', stale);
assert.equal(registry.get('alice'), fresh);
registry.unregister('alice', fresh);
assert.equal(registry.get('alice'), undefined);

// Closed sockets are not handed out for routing.
const closed = fakeSocket();
closed.readyState = 3;
registry.register('bob', closed);
assert.equal(registry.get('bob'), undefined);

// Duplicate detection: identical retry is fine, altered content is not.
const stored = {
    messageId: 'm-1',
    conversationId: 'c-1',
    senderId: 'alice',
    senderDeviceId: 'alice-device',
    recipientId: 'bob',
    recipientDeviceId: 'bob-device',
    ciphertext: 'ciphertext',
};
const incoming = {
    messageId: 'm-1',
    conversationId: 'c-1',
    sender: { accountId: 'alice', deviceId: 'alice-device' },
    recipient: { accountId: 'bob', deviceId: 'bob-device' },
    ciphertext: 'ciphertext',
};
assert.equal(isSameEnvelope(stored, incoming), true);
assert.equal(isSameEnvelope(stored, { ...incoming, ciphertext: 'other' }), false);
assert.equal(
    isSameEnvelope(stored, { ...incoming, recipient: { accountId: 'eve', deviceId: 'bob-device' } }),
    false,
);

console.log('relay tests passed');
