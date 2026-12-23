import {
    type AuthChallengeEvent,
    type ClientMessage,
    E2EE_PROTOCOL,
    type EncryptedMessageEnvelope,
    type ErrorEvent,
    MAX_MESSAGE_TEXT_LENGTH,
    type PeerBundleResponse,
    type ServerMessage,
    type SystemEvent,
    PROTOCOL_VERSION,
    vault,
} from '@vextro/crypto';
import {
    decryptMessage,
    encryptMessage,
    hasSessionState,
    initInboundSession,
    initOutboundSession,
} from '../services/crypto';
import { parseServerMessage } from '../../../../packages/crypto/src/ProtocolValidation';
import { parseJsonMessage } from '../../../../packages/crypto/src/ProtocolValidation';
import { mobileMessageStore, mobileStorageAdapter } from './MobileStorageAdapter';

export interface IncomingDecryptedMessage {
    envelope: EncryptedMessageEnvelope;
    plaintext: string;
}

type MessageListener = (message: IncomingDecryptedMessage) => void;
type AckListener = (messageId: string, status: 'accepted' | 'delivered') => void;
type ErrorListener = (error: Error) => void;

interface BundleWaiter {
    resolve: (bundle: PeerBundleResponse) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

/** JSON carried inside the envelope ciphertext field. */
interface EncryptedPayload {
    v: 1;
    initial?: string;
    payload: string;
}

const DEVICE_ID_KEY = 'vextro.device-id';
const MAX_RECONNECT_DELAY_MS = 30_000;
const RETRY_DELAY_MS = 5_000;

function createId(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function asError(value: unknown): Error {
    return value instanceof Error ? value : new Error(String(value));
}

export class VextroClient {
    private socket: WebSocket | null = null;
    private accountId: string | null = null;
    private deviceId: string | null = null;
    private serverUrl: string | null = null;
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    private reconnectDelayMs = 1_000;
    private connectPromise: Promise<void> | null = null;
    private authenticated = false;
    private registrationPending = false;
    private registrationResolve: (() => void) | null = null;
    private registrationReject: ((error: Error) => void) | null = null;
    private messageListener: MessageListener | null = null;
    private ackListener: AckListener | null = null;
    private errorListener: ErrorListener | null = null;
    private bundleWaiters = new Map<string, BundleWaiter>();

    setOnMessageListener(listener: MessageListener): void {
        this.messageListener = listener;
    }

    setOnAckListener(listener: AckListener): void {
        this.ackListener = listener;
    }

    setOnErrorListener(listener: ErrorListener): void {
        this.errorListener = listener;
    }

    async init(accountId: string, serverUrl: string): Promise<void> {
        if (!accountId || !serverUrl) throw new Error('accountId i serverUrl sa wymagane');

        this.accountId = accountId;
        this.serverUrl = this.normalizeServerUrl(serverUrl);
        this.deviceId = await this.getOrCreateDeviceId();
        await vault.init(mobileStorageAdapter);
        await this.connect();
    }

    async sendEnvelope(envelope: EncryptedMessageEnvelope): Promise<void> {
        this.requireIdentity();
        if (envelope.sender.accountId !== this.accountId || envelope.sender.deviceId !== this.deviceId) {
            throw new Error('Koperta nie nalezy do aktywnego urzadzenia');
        }

        await mobileMessageStore.enqueue('outbox', envelope);
        await this.flushOutbox();
    }

    async sendText(peerAccountId: string, text: string, messageId?: string): Promise<void> {
        this.requireIdentity();
        if (!this.authenticated || !this.isSocketOpen()) {
            throw new Error('Brak polaczenia z relayem');
        }
        if (text.length > MAX_MESSAGE_TEXT_LENGTH) {
            throw new Error(`Wiadomosc przekracza limit ${MAX_MESSAGE_TEXT_LENGTH} znakow`);
        }

        let initialMessageJson: string | undefined;
        if (!(await hasSessionState(peerAccountId))) {
            const peerBundle = await this.requestPeerBundle(peerAccountId);
            // TOFU: first identity key is pinned; a changed key aborts the send.
            await vault.verifyAndPinPeerBundle(peerAccountId, peerBundle);
            const identity = await mobileStorageAdapter.getIdentityKeyPair();
            if (!identity) throw new Error('Brak klucza tozsamosci na urzadzeniu');
            const session = await initOutboundSession(
                {
                    identityKey: peerBundle.identityKey,
                    signedPrekey: peerBundle.signedPrekey,
                    signature: peerBundle.signature,
                    oneTimePrekeys: peerBundle.oneTimePrekey ? [peerBundle.oneTimePrekey] : [],
                },
                identity.privateKey,
                peerAccountId,
            );
            initialMessageJson = session.initialMessageJson;
        }

        const { payloadJson } = await encryptMessage(peerAccountId, text);
        const encryptedPayload: EncryptedPayload = {
            v: 1,
            ...(initialMessageJson ? { initial: initialMessageJson } : {}),
            payload: payloadJson,
        };

        await this.sendEnvelope({
            protocolVersion: PROTOCOL_VERSION,
            e2eeProtocol: E2EE_PROTOCOL,
            type: 'message',
            messageId: messageId ?? createId('msg'),
            conversationId: peerAccountId,
            sender: { accountId: this.accountId!, deviceId: this.deviceId! },
            recipient: { accountId: peerAccountId, deviceId: 'primary' },
            ciphertext: JSON.stringify(encryptedPayload),
            createdAt: Date.now(),
        });
    }

    private requestPeerBundle(peerAccountId: string): Promise<PeerBundleResponse> {
        if (this.bundleWaiters.has(peerAccountId)) {
            return Promise.reject(new Error('Pobieranie kluczy rozmowcy juz trwa'));
        }
        return new Promise<PeerBundleResponse>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.bundleWaiters.delete(peerAccountId);
                reject(new Error('Rozmowca nie ma zarejestrowanych kluczy na relayu'));
            }, 10_000);
            this.bundleWaiters.set(peerAccountId, { resolve, reject, timer });
            try {
                this.send({
                    protocolVersion: PROTOCOL_VERSION,
                    type: 'request_bundle',
                    target: { accountId: peerAccountId, deviceId: 'primary' },
                });
            } catch (error) {
                clearTimeout(timer);
                this.bundleWaiters.delete(peerAccountId);
                reject(asError(error));
            }
        });
    }

    async flushOutbox(): Promise<void> {
        if (!this.isSocketOpen() || !this.authenticated) return;

        const pending = await mobileMessageStore.listReady('outbox');
        for (const record of pending) {
            if (!this.isSocketOpen()) return;
            await mobileMessageStore.markAttempt('outbox', record.envelope.messageId, RETRY_DELAY_MS);
            this.socket?.send(JSON.stringify(record.envelope));
        }
    }

    disconnect(): void {
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
        this.authenticated = false;
        this.socket?.close();
        this.socket = null;
    }

    private async connect(): Promise<void> {
        if (this.connectPromise) return this.connectPromise;
        if (!this.serverUrl) throw new Error('Klient nie zostal skonfigurowany');

        this.connectPromise = new Promise<void>((resolve, reject) => {
            const socket = new WebSocket(this.serverUrl!);
            this.socket = socket;
            let settled = false;

            socket.onopen = () => {
                this.reconnectDelayMs = 1_000;
                this.send({
                    protocolVersion: PROTOCOL_VERSION,
                    type: 'auth_challenge',
                    accountId: this.accountId!,
                    deviceId: this.deviceId!,
                });
            };

            socket.onmessage = (event) => {
                try {
                    const message = parseJsonMessage(String(event.data), parseServerMessage);
                    void this.handleServerMessage(message, resolve, reject, () => { settled = true; });
                } catch (error) {
                    this.reportError(asError(error));
                    if (!settled) {
                        settled = true;
                        reject(asError(error));
                    }
                }
            };

            socket.onerror = () => {
                const error = new Error('Blad polaczenia WebSocket');
                this.reportError(error);
                if (!settled) {
                    settled = true;
                    reject(error);
                }
            };

            socket.onclose = () => {
                this.authenticated = false;
                this.socket = null;
                if (!settled) {
                    settled = true;
                    reject(new Error('Polaczenie WebSocket zostalo zamkniete'));
                }
                this.scheduleReconnect();
            };
        }).finally(() => {
            this.connectPromise = null;
        });

        return this.connectPromise;
    }

    private async handleServerMessage(
        message: ServerMessage,
        resolve: () => void,
        reject: (error: Error) => void,
        markSettled: () => void,
    ): Promise<void> {
        if (message.type === 'auth_challenge') {
            await this.answerAuthChallenge(message);
            return;
        }

        if (message.type === 'system') {
            await this.handleSystemMessage(message);
            if (message.status === 'authenticated') {
                markSettled();
                resolve();
            }
            return;
        }

        if (message.type === 'error') {
            await this.handleErrorMessage(message);
            if (message.code === 'UNKNOWN_ACCOUNT' && !this.registrationPending) {
                this.registrationPending = true;
                await this.registerNewAccount();
                markSettled();
                resolve();
            } else if (!this.authenticated) {
                markSettled();
                reject(new Error(message.message));
            }
            return;
        }

        if (message.type === 'message') {
            await this.handleIncomingMessage(message);
            return;
        }

        if (message.type === 'message_ack') {
            await this.handleMessageAck(message.messageId, message.status);
            return;
        }

        if (message.type === 'bundle_response') {
            const waiter = this.bundleWaiters.get(message.target.accountId);
            if (waiter) {
                clearTimeout(waiter.timer);
                this.bundleWaiters.delete(message.target.accountId);
                waiter.resolve(message.bundle);
            }
            return;
        }
    }

    private async answerAuthChallenge(challenge: AuthChallengeEvent): Promise<void> {
        this.requireIdentity();
        const signature = await vault.signAuthChallenge(this.accountId!, this.deviceId!, challenge.challenge);
        this.send({
            protocolVersion: PROTOCOL_VERSION,
            type: 'auth',
            accountId: this.accountId!,
            deviceId: this.deviceId!,
            identityKey: await vault.getIdentityPublicKey(),
            challenge: challenge.challenge,
            signature,
        });
    }

    private async registerNewAccount(): Promise<void> {
        this.requireIdentity();
        const bundle = await vault.generatePrekeyBundle();
        this.send({
            protocolVersion: PROTOCOL_VERSION,
            type: 'register_bundle',
            accountId: this.accountId!,
            deviceId: this.deviceId!,
            bundle,
        });
        await this.waitForRegistrationConfirmation();
    }

    private async waitForRegistrationConfirmation(): Promise<void> {
        await new Promise<void>((resolve, reject) => {
            const timeout = setTimeout(() => {
                this.registrationResolve = null;
                this.registrationReject = null;
                reject(new Error('Timeout rejestracji bundle'));
            }, 10_000);
            this.registrationResolve = () => {
                clearTimeout(timeout);
                this.registrationResolve = null;
                this.registrationReject = null;
                this.authenticated = true;
                this.registrationPending = false;
                resolve();
            };
            this.registrationReject = (error) => {
                clearTimeout(timeout);
                this.registrationResolve = null;
                this.registrationReject = null;
                reject(error);
            };
        });
    }

    private async handleSystemMessage(message: SystemEvent): Promise<void> {
        if (message.status === 'authenticated') {
            this.authenticated = true;
            await this.flushOutbox();
        } else if (message.status === 'bundle_registered') {
            this.registrationResolve?.();
        } else if (message.status === 'prekeys_low') {
            // TODO: replenish one-time prekeys. This needs a Rust facade call
            // that generates fresh OPKs without rotating the identity key.
            this.reportError(new Error('One-time prekeys are running low; replenishment is not implemented yet.'));
        }
    }

    private async handleErrorMessage(message: ErrorEvent): Promise<void> {
        this.reportError(new Error(`${message.code}: ${message.message}`));
        if (this.registrationPending && message.code !== 'UNKNOWN_ACCOUNT') {
            this.registrationReject?.(new Error(message.message));
        }
    }

    private async handleIncomingMessage(envelope: EncryptedMessageEnvelope): Promise<void> {
        const existing = await mobileMessageStore.get('inbox', envelope.messageId);
        await mobileMessageStore.enqueue('inbox', envelope);

        if (!existing) {
            try {
                const plaintext = await this.decryptEnvelope(envelope);
                this.messageListener?.({ envelope, plaintext });
            } catch (error) {
                // Fail closed: undecryptable messages never reach the UI as text.
                this.reportError(asError(error));
            }
        }

        this.send({
            protocolVersion: PROTOCOL_VERSION,
            type: 'message_ack',
            messageId: envelope.messageId,
            status: 'delivered',
        });
    }

    private async decryptEnvelope(envelope: EncryptedMessageEnvelope): Promise<string> {
        const peerAccountId = envelope.sender.accountId;
        let parsed: unknown;
        try {
            parsed = JSON.parse(envelope.ciphertext);
        } catch {
            throw new Error('Nieprawidlowy format szyfrogramu');
        }
        const encrypted = parsed as Partial<EncryptedPayload>;
        if (encrypted.v !== 1 || typeof encrypted.payload !== 'string') {
            throw new Error('Nieprawidlowy format szyfrogramu');
        }

        if (encrypted.initial) {
            // Symmetric TOFU: pin/check the sender identity from the X3DH
            // initial message before trusting the session.
            let initialIdentityKey = '';
            try {
                const initial = JSON.parse(encrypted.initial) as {
                    x3dh?: { identity_key?: string };
                };
                initialIdentityKey = initial.x3dh?.identity_key ?? '';
            } catch {
                throw new Error('Nieprawidlowy format wiadomosci inicjujacej');
            }
            await vault.verifyAndPinIncomingIdentity(peerAccountId, initialIdentityKey);
        }

        if (encrypted.initial && !(await hasSessionState(peerAccountId))) {
            await initInboundSession(
                encrypted.initial,
                peerAccountId,
                await this.assemblePrekeySecretsJson(),
            );
        }

        const { decryptedText } = await decryptMessage(peerAccountId, encrypted.payload);
        return decryptedText;
    }

    /** Rebuild the Rust facade secrets JSON from the storage adapter entries. */
    private async assemblePrekeySecretsJson(): Promise<string> {
        const identity = await mobileStorageAdapter.getIdentityKeyPair();
        const signedPrekey = await mobileStorageAdapter.getSignedPrekeyPair();
        if (!identity || !signedPrekey) {
            throw new Error('Brak kluczy prekey na urzadzeniu');
        }
        const oneTimePrekeys = await mobileStorageAdapter.getAllOneTimePrekeys();
        return JSON.stringify({
            identity_keypair: { public_key: identity.publicKey, private_key: identity.privateKey },
            signed_prekeypair: {
                public_key: signedPrekey.publicKey,
                private_key: signedPrekey.privateKey,
            },
            one_time_prekeys: oneTimePrekeys.map((entry) => ({
                key_id: entry.keyId,
                key_pair: {
                    public_key: entry.keyPair.publicKey,
                    private_key: entry.keyPair.privateKey,
                },
            })),
        });
    }

    private async handleMessageAck(messageId: string, status: 'accepted' | 'delivered'): Promise<void> {
        await mobileMessageStore.transition('outbox', messageId, status);
        if (status === 'delivered') await mobileMessageStore.remove('outbox', messageId);
        this.ackListener?.(messageId, status);
    }

    private send(message: ClientMessage): void {
        if (!this.isSocketOpen()) throw new Error('WebSocket nie jest polaczony');
        const socket = this.socket;
        if (!socket) throw new Error('WebSocket nie jest polaczony');
        socket.send(JSON.stringify(message));
    }

    private isSocketOpen(): boolean {
        return this.socket?.readyState === 1;
    }

    private requireIdentity(): void {
        if (!this.accountId || !this.deviceId) throw new Error('Brak tozsamosci klienta');
    }

    private async getOrCreateDeviceId(): Promise<string> {
        const existing = await mobileStorageAdapter.getItem(DEVICE_ID_KEY);
        if (existing) return existing;
        const deviceId = createId('device');
        await mobileStorageAdapter.setItem(DEVICE_ID_KEY, deviceId);
        return deviceId;
    }

    private normalizeServerUrl(serverUrl: string): string {
        const trimmed = serverUrl.replace(/\/$/, '');
        const withScheme =
            trimmed.startsWith('ws://') || trimmed.startsWith('wss://')
                ? trimmed
                : `ws://${trimmed}`;
        return withScheme.endsWith('/ws') ? withScheme : `${withScheme}/ws`;
    }

    private scheduleReconnect(): void {
        if (!this.serverUrl || this.reconnectTimer) return;
        const delay = this.reconnectDelayMs;
        this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, MAX_RECONNECT_DELAY_MS);
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            void this.connect().catch((error: unknown) => this.reportError(asError(error)));
        }, delay);
    }

    private reportError(error: Error): void {
        this.errorListener?.(error);
    }
}

export const clientEngine = new VextroClient();