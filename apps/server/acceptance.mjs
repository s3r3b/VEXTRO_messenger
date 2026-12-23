/**
 * Relay acceptance test (phase 6): two simulated clients against a running
 * relay + PostgreSQL. Covers registration, challenge auth, bundle issue,
 * message routing, acks, duplicate suppression and the offline queue.
 * Ciphertext is opaque to the relay, so payloads here are placeholders;
 * real E2EE is covered by the Rust tests and the two-device checklist in
 * docs/MVP_ACCEPTANCE.md.
 *
 * Usage: RELAY_URL=ws://127.0.0.1:3001/ws node acceptance.mjs
 */
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import WebSocket from 'ws';

const RELAY_URL = process.env.RELAY_URL ?? 'ws://127.0.0.1:3001/ws';
const PROTOCOL_VERSION = 1;

function assert(condition, label) {
  if (!condition) throw new Error(`FAILED: ${label}`);
  console.log(`ok - ${label}`);
}

function makeIdentity() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const rawPublicKey = spki.subarray(spki.length - 32);
  const signedPrekey = randomBytes(32);
  return {
    accountId: `vxt_${randomBytes(16).toString('hex')}`,
    deviceId: 'primary',
    privateKey,
    bundle: {
      identityKey: rawPublicKey.toString('base64'),
      signedPrekey: signedPrekey.toString('base64'),
      signature: sign(null, signedPrekey, privateKey).toString('base64'),
      oneTimePrekeys: [1, 2, 3].map((keyId) => ({
        keyId,
        key: randomBytes(32).toString('base64'),
      })),
    },
  };
}

class Client {
  constructor(identity) {
    this.identity = identity;
    this.waiters = [];
    this.inbox = [];
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.socket = new WebSocket(RELAY_URL);
      this.socket.on('open', resolve);
      this.socket.on('error', reject);
      this.socket.on('message', (data) => {
        const message = JSON.parse(data.toString());
        const waiterIndex = this.waiters.findIndex((waiter) => waiter.match(message));
        if (waiterIndex >= 0) {
          const [waiter] = this.waiters.splice(waiterIndex, 1);
          waiter.resolve(message);
        } else {
          this.inbox.push(message);
        }
      });
    });
  }

  send(message) {
    this.socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, ...message }));
  }

  waitFor(match, label, timeoutMs = 5000) {
    const existing = this.inbox.findIndex(match);
    if (existing >= 0) return Promise.resolve(this.inbox.splice(existing, 1)[0]);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}`)), timeoutMs);
      this.waiters.push({
        match,
        resolve: (message) => {
          clearTimeout(timer);
          resolve(message);
        },
      });
    });
  }

  /** Register if unknown, otherwise sign the auth challenge. */
  async authenticate() {
    this.send({
      type: 'auth_challenge',
      accountId: this.identity.accountId,
      deviceId: this.identity.deviceId,
    });
    const first = await this.waitFor(
      (m) => m.type === 'auth_challenge' || m.type === 'error',
      'auth challenge or unknown account',
    );
    if (first.type === 'error' && first.code === 'UNKNOWN_ACCOUNT') {
      this.send({
        type: 'register_bundle',
        accountId: this.identity.accountId,
        deviceId: this.identity.deviceId,
        bundle: this.identity.bundle,
      });
      const registered = await this.waitFor(
        (m) => m.type === 'system' && m.status === 'bundle_registered',
        'bundle_registered',
      );
      assert(registered, `${this.identity.accountId} registered`);
      return;
    }
    const payload = `${this.identity.accountId}.${this.identity.deviceId}.${first.challenge}`;
    this.send({
      type: 'auth',
      accountId: this.identity.accountId,
      deviceId: this.identity.deviceId,
      identityKey: this.identity.bundle.identityKey,
      challenge: first.challenge,
      signature: sign(null, Buffer.from(payload), this.identity.privateKey).toString('base64'),
    });
    await this.waitFor(
      (m) => m.type === 'system' && m.status === 'authenticated',
      'authenticated',
    );
    assert(true, `${this.identity.accountId} authenticated by signature`);
  }

  close() {
    this.socket?.close();
  }
}

function envelope(sender, recipient, messageId, ciphertext) {
  return {
    type: 'message',
    e2eeProtocol: 'libsodium-rust-v1',
    messageId,
    conversationId: recipient.accountId,
    sender: { accountId: sender.accountId, deviceId: sender.deviceId },
    recipient: { accountId: recipient.accountId, deviceId: recipient.deviceId },
    ciphertext,
    createdAt: Date.now(),
  };
}

const alice = new Client(makeIdentity());
const bob = new Client(makeIdentity());

await alice.connect();
await alice.authenticate();
await bob.connect();
await bob.authenticate();

// Bundle issue consumes exactly one one-time prekey.
alice.send({
  type: 'request_bundle',
  target: { accountId: bob.identity.accountId, deviceId: 'primary' },
});
const bundleResponse = await alice.waitFor((m) => m.type === 'bundle_response', 'bundle_response');
assert(bundleResponse.bundle.identityKey === bob.identity.bundle.identityKey, 'bundle identity matches');
assert(bundleResponse.bundle.oneTimePrekey !== null, 'one-time prekey issued');

// Online delivery + acks.
const messageId = `msg_${randomBytes(8).toString('hex')}`;
alice.send(envelope(alice.identity, bob.identity, messageId, 'Y2lwaGVydGV4dA=='));
const accepted = await alice.waitFor(
  (m) => m.type === 'message_ack' && m.messageId === messageId && m.status === 'accepted',
  'accepted ack',
);
assert(accepted, 'relay accepted message');
const delivered = await bob.waitFor(
  (m) => m.type === 'message' && m.messageId === messageId,
  'message at bob',
);
assert(delivered.ciphertext === 'Y2lwaGVydGV4dA==', 'ciphertext routed unchanged');
bob.send({ type: 'message_ack', messageId, status: 'delivered' });
await alice.waitFor(
  (m) => m.type === 'message_ack' && m.messageId === messageId && m.status === 'delivered',
  'delivered ack',
);
assert(true, 'delivered ack routed to sender');

// Duplicate resend is acked without a second copy.
alice.send(envelope(alice.identity, bob.identity, messageId, 'Y2lwaGVydGV4dA=='));
await alice.waitFor(
  (m) => m.type === 'message_ack' && m.messageId === messageId,
  'duplicate ack',
);
await new Promise((resolve) => setTimeout(resolve, 300));
assert(
  !bob.inbox.some((m) => m.type === 'message' && m.messageId === messageId),
  'duplicate not delivered twice',
);

// Offline queue: bob disconnects, alice sends, bob reconnects and receives.
bob.close();
await new Promise((resolve) => setTimeout(resolve, 300));
const offlineId = `msg_${randomBytes(8).toString('hex')}`;
alice.send(envelope(alice.identity, bob.identity, offlineId, 'b2ZmbGluZQ=='));
await alice.waitFor(
  (m) => m.type === 'message_ack' && m.messageId === offlineId && m.status === 'accepted',
  'offline accepted ack',
);
const bobAgain = new Client(bob.identity);
await bobAgain.connect();
await bobAgain.authenticate();
const offlineDelivered = await bobAgain.waitFor(
  (m) => m.type === 'message' && m.messageId === offlineId,
  'offline message after reconnect',
);
assert(offlineDelivered.ciphertext === 'b2ZmbGluZQ==', 'offline queue delivered after reconnect');

alice.close();
bobAgain.close();
console.log('\nRelay acceptance: all checks passed');
process.exit(0);
