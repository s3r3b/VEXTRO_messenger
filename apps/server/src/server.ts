import Fastify from 'fastify';
import fastifyWebsocket from '@fastify/websocket';
import { randomBytes } from 'node:crypto';
import { authSigningPayload, MAX_WS_PAYLOAD_BYTES, type AuthChallengeRequest, type AuthRequest, type ClientMessage, PROTOCOL_VERSION } from '@vextro/crypto';
import { AUTH_CHALLENGE_TTL_MS, isChallengeValid, isValidSignedPrekey, RateLimiter, verifyEd25519Signature, type PendingChallenge } from './security';
import { parseClientMessage, parseJsonMessage } from '../../../packages/crypto/src/ProtocolValidation';
import { db } from './db';
import { offlineMessages, identities, oneTimePrekeys } from './db/schema';
import { asc, count, eq, sql } from 'drizzle-orm';
import { ConnectionRegistry, isSameEnvelope, LOW_ONE_TIME_PREKEY_THRESHOLD, MAX_OFFLINE_QUEUE_PER_RECIPIENT } from './relay';

const app = Fastify({ logger: true });
app.register(fastifyWebsocket, {
    options: { maxPayload: MAX_WS_PAYLOAD_BYTES },
});

// Per-IP limits for unauthenticated work and per-connection message rate.
// Authenticated routing still goes through the per-connection limiter.
const authAttemptLimiter = new RateLimiter(30, 60_000);
const registerLimiter = new RateLimiter(10, 60_000);
const connectionMessageLimiter = new RateLimiter(600, 60_000);
setInterval(() => {
    authAttemptLimiter.prune();
    registerLimiter.prune();
    connectionMessageLimiter.prune();
}, 60_000).unref();

const activeConnections = new ConnectionRegistry();

// Liveness/readiness probe for load balancers and uptime checks.
// Deliberately reveals nothing about accounts or traffic.
app.get('/health', async (_request, reply) => {
    try {
        await db.execute(sql`select 1`);
        return reply.send({ status: 'ok' });
    } catch {
        return reply.code(503).send({ status: 'unavailable' });
    }
});

app.register(async function (fastify) {
    fastify.get('/ws', { websocket: true }, (socket, req) => {
        let currentUserId: string | null = null;
        let pendingChallenge: PendingChallenge | null = null;
        const remoteAddress = req.socket.remoteAddress ?? 'unknown';
        const connectionId = randomBytes(8).toString('hex');

        socket.on('message', async (message: Buffer) => {
            if (!connectionMessageLimiter.allow(connectionId)) {
                socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'error', code: 'RATE_LIMITED', message: 'Too many messages, slow down' }));
                return;
            }
            try {
                const payload: ClientMessage = parseJsonMessage(message.toString('utf-8'), parseClientMessage);

                if (payload.protocolVersion !== PROTOCOL_VERSION) return;

                // 1. AUTH & BUFOR OFFLINE
                if (payload.type === 'auth_challenge') {
                    if (!authAttemptLimiter.allow(remoteAddress)) {
                        socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'error', code: 'RATE_LIMITED', message: 'Too many authentication attempts' }));
                        return;
                    }
                    const request = payload as AuthChallengeRequest;
                    const identityRecord = await db.select().from(identities).where(eq(identities.userId, request.accountId)).limit(1);
                    if (identityRecord.length === 0) {
                        socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'error', code: 'UNKNOWN_ACCOUNT', message: 'Unknown account' }));
                        return;
                    }

                    const challenge = randomBytes(32).toString('base64');
                    pendingChallenge = { accountId: request.accountId, deviceId: request.deviceId, value: challenge, expiresAt: Date.now() + AUTH_CHALLENGE_TTL_MS };
                    socket.send(JSON.stringify({
                        protocolVersion: PROTOCOL_VERSION,
                        type: 'auth_challenge',
                        accountId: request.accountId,
                        deviceId: request.deviceId,
                        challenge,
                    }));
                    return;
                }

                if (payload.type === 'auth') {
                    const request = payload as AuthRequest;
                    if (!isChallengeValid(pendingChallenge, request.accountId, request.deviceId, request.challenge)) {
                        socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'error', code: 'INVALID_CHALLENGE', message: 'Invalid or expired challenge' }));
                        return;
                    }

                    const identityRecord = await db.select().from(identities).where(eq(identities.userId, request.accountId)).limit(1);
                    pendingChallenge = null;
                    if (identityRecord.length === 0 || identityRecord[0].identityKey !== request.identityKey || !verifyEd25519Signature(identityRecord[0].identityKey, Buffer.from(authSigningPayload(request.accountId, request.deviceId, request.challenge), 'utf8'), request.signature)) {
                        socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'error', code: 'UNAUTHORIZED', message: 'Invalid device proof' }));
                        return;
                    }

                    currentUserId = request.accountId;
                    activeConnections.register(currentUserId, socket);

                    console.log('[AUTH] User authenticated.');
                    socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'system', status: 'authenticated' }));

                    const pending = await db.select().from(offlineMessages).where(eq(offlineMessages.recipientId, currentUserId)).orderBy(asc(offlineMessages.createdAt), asc(offlineMessages.messageId));
                    if (pending.length > 0) {
                        for (const msg of pending) {
                            socket.send(JSON.stringify({
                                protocolVersion: PROTOCOL_VERSION,
                                e2eeProtocol: 'libsodium-rust-v1',
                                type: 'message',
                                messageId: msg.messageId,
                                conversationId: msg.conversationId,
                                sender: { accountId: msg.senderId, deviceId: msg.senderDeviceId },
                                recipient: { accountId: currentUserId, deviceId: msg.recipientDeviceId },
                                ciphertext: msg.ciphertext,
                                createdAt: msg.createdAt.getTime(),
                            }));
                        }
                    }
                    return;
                }

                // 2. ROUTING KOPERT (MATRIOSZEK)
                if (payload.type === 'message') {
                    if (!currentUserId) return;
                    const { recipient, ciphertext, messageId, conversationId, sender } = payload;
                    if (sender.accountId !== currentUserId) return;

                    const existing = await db.select().from(offlineMessages).where(eq(offlineMessages.messageId, messageId)).limit(1);
                    if (existing.length > 0) {
                        if (!isSameEnvelope(existing[0], payload)) {
                            socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'error', code: 'MESSAGE_ID_CONFLICT', message: 'Message id already used with different content' }));
                            return;
                        }
                        // Harmless retry of an already stored message: ACK again,
                        // but do not deliver a second copy.
                        socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'message_ack', messageId, status: 'accepted' }));
                        return;
                    }

                    const queued = await db.select({ value: count() }).from(offlineMessages).where(eq(offlineMessages.recipientId, recipient.accountId));
                    if (queued[0].value >= MAX_OFFLINE_QUEUE_PER_RECIPIENT) {
                        socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'error', code: 'RECIPIENT_QUEUE_FULL', message: 'Recipient offline queue is full' }));
                        return;
                    }

                    await db.insert(offlineMessages).values({
                        messageId,
                        conversationId,
                        recipientId: recipient.accountId,
                        senderId: currentUserId,
                        senderDeviceId: sender.deviceId,
                        recipientDeviceId: recipient.deviceId,
                        ciphertext,
                    }).onConflictDoNothing({ target: offlineMessages.messageId });

                    socket.send(JSON.stringify({
                        protocolVersion: PROTOCOL_VERSION,
                        type: 'message_ack',
                        messageId,
                        status: 'accepted',
                    }));

                    const targetSocket = activeConnections.get(recipient.accountId);
                    if (targetSocket) {
                        targetSocket.send(JSON.stringify(payload));
                    }
                    return;
                }

                if (payload.type === 'message_ack') {
                    if (!currentUserId) return;

                    const storedMessage = await db.select().from(offlineMessages).where(eq(offlineMessages.messageId, payload.messageId)).limit(1);
                    if (storedMessage.length === 0 || storedMessage[0].recipientId !== currentUserId) return;

                    await db.delete(offlineMessages).where(eq(offlineMessages.messageId, payload.messageId));
                    const senderSocket = activeConnections.get(storedMessage[0].senderId);
                    if (senderSocket) {
                        senderSocket.send(JSON.stringify(payload));
                    }
                    return;
                }

                // 3. REJESTRACJA TOŻSAMOŚCI (PREKEY BUNDLE)
                if (payload.type === 'register_bundle') {
                    if (!registerLimiter.allow(remoteAddress)) {
                        socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'error', code: 'RATE_LIMITED', message: 'Too many registration attempts' }));
                        return;
                    }
                    const { accountId, bundle } = payload;
                    if (currentUserId && currentUserId !== accountId) return;
                    if (!isValidSignedPrekey(bundle)) {
                        socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'error', code: 'INVALID_BUNDLE_SIGNATURE', message: 'Signed prekey signature is invalid' }));
                        return;
                    }
                    if (currentUserId) {
                        const existingIdentity = await db.select().from(identities).where(eq(identities.userId, accountId)).limit(1);
                        if (existingIdentity.length > 0 && existingIdentity[0].identityKey !== bundle.identityKey) {
                            // Identity rotation requires a dedicated protocol with a
                            // signature from the old key; never allow a silent swap.
                            socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'error', code: 'IDENTITY_CHANGE_NOT_ALLOWED', message: 'Identity key cannot be changed this way' }));
                            return;
                        }
                    }

                    if (!currentUserId) {
                        const existingIdentity = await db.select().from(identities).where(eq(identities.userId, accountId)).limit(1);
                        if (existingIdentity.length > 0) {
                            socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'error', code: 'ACCOUNT_EXISTS', message: 'Account already exists' }));
                            return;
                        }
                        await db.insert(identities).values({
                            userId: accountId,
                            identityKey: bundle.identityKey,
                            signedPrekey: bundle.signedPrekey,
                            signature: bundle.signature,
                        });
                        currentUserId = accountId;
                        activeConnections.register(currentUserId, socket);
                    }
                    
                    try {
                        await db.transaction(async (tx) => {
                            await tx.insert(identities).values({
                                userId: currentUserId!,
                                identityKey: bundle.identityKey,
                                signedPrekey: bundle.signedPrekey,
                                signature: bundle.signature
                            }).onConflictDoUpdate({
                                target: identities.userId,
                                set: {
                                    identityKey: bundle.identityKey,
                                    signedPrekey: bundle.signedPrekey,
                                    signature: bundle.signature,
                                    updatedAt: new Date()
                                }
                            });

                            await tx.delete(oneTimePrekeys).where(eq(oneTimePrekeys.userId, currentUserId!));
                            
                            const opksToInsert = bundle.oneTimePrekeys.map((opk: any) => ({
                                userId: currentUserId!,
                                keyId: opk.keyId,
                                key: opk.key
                            }));
                            
                            if (opksToInsert.length > 0) {
                                await tx.insert(oneTimePrekeys).values(opksToInsert);
                            }
                        });
                        console.log('[KEY SERVER] Bundle registered.');
                        socket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'system', status: 'bundle_registered' }));
                    } catch (err) {
                        console.error('[DB ERROR] Błąd zapisu bundle:', err);
                    }
                    return;
                }

                // 4. WYDAWANIE PACZKI KLUCZY (KEY DISTRIBUTION)
                if (payload.type === 'request_bundle') {
                    if (!currentUserId) return;
                    const { target } = payload;
                    const targetUserId = target.accountId;

                    try {
                        const identityRecord = await db.select().from(identities).where(eq(identities.userId, targetUserId)).limit(1);
                        if (identityRecord.length === 0) return;

                        const opkRecords = await db.execute<{ id: string; key_id: number; key: string }>(sql`
                            DELETE FROM one_time_prekeys
                            WHERE id = (
                                SELECT id
                                FROM one_time_prekeys
                                WHERE user_id = ${targetUserId}
                                ORDER BY id
                                FOR UPDATE SKIP LOCKED
                                LIMIT 1
                            )
                            RETURNING id, key_id, key
                        `);
                        let opk = null;

                        if (opkRecords.length > 0) {
                            opk = { keyId: opkRecords[0].key_id, key: opkRecords[0].key };
                        }

                        socket.send(JSON.stringify({
                            protocolVersion: PROTOCOL_VERSION,
                            type: 'bundle_response',
                            target,
                            bundle: {
                                identityKey: identityRecord[0].identityKey,
                                signedPrekey: identityRecord[0].signedPrekey,
                                signature: identityRecord[0].signature,
                                oneTimePrekey: opk
                            }
                        }));
                        console.log('[KEY SERVER] Bundle issued.');
                        const remaining = await db.select({ value: count() }).from(oneTimePrekeys).where(eq(oneTimePrekeys.userId, targetUserId));
                        if (remaining[0].value <= LOW_ONE_TIME_PREKEY_THRESHOLD) {
                            const ownerSocket = activeConnections.get(targetUserId);
                            if (ownerSocket) {
                                ownerSocket.send(JSON.stringify({ protocolVersion: PROTOCOL_VERSION, type: 'system', status: 'prekeys_low' }));
                            }
                        }
                    } catch (err) {
                        console.error('[DB ERROR] Błąd wydawania bundle:', err);
                    }
                    return;
                }

            } catch (err) {
                console.error('[ERROR] Błąd przetwarzania:', err);
            }
        });

        socket.on('close', () => {
            if (currentUserId) activeConnections.unregister(currentUserId, socket);
        });
    });
});

const port = Number(process.env.PORT ?? 3001);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
        void app.close().then(() => process.exit(0));
    });
}

const start = async () => {
    try {
        await app.listen({ port, host: '0.0.0.0' });
        console.log(`🚀 [VEXTRO] Blind Server nasłuchuje na http://0.0.0.0:${port}`);
    } catch (err) {
        console.error('[CRITICAL] Błąd startu serwera:', err);
        process.exit(1);
    }
};

start();