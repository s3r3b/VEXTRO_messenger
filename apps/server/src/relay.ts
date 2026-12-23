export interface SocketLike {
    readyState: number;
    send(data: string): void;
}

/**
 * One active connection per account. Registration replaces the previous
 * socket, and unregistration only removes the entry when it still points
 * at the closing socket — otherwise a stale socket closing after a
 * reconnect would silently take the fresh connection offline.
 */
export class ConnectionRegistry {
    private readonly connections = new Map<string, SocketLike>();

    register(accountId: string, socket: SocketLike): void {
        this.connections.set(accountId, socket);
    }

    unregister(accountId: string, socket: SocketLike): void {
        if (this.connections.get(accountId) === socket) {
            this.connections.delete(accountId);
        }
    }

    get(accountId: string): SocketLike | undefined {
        const socket = this.connections.get(accountId);
        return socket && socket.readyState === 1 ? socket : undefined;
    }
}

/** Maximum undelivered messages buffered per recipient. */
export const MAX_OFFLINE_QUEUE_PER_RECIPIENT = 1000;

/** Notify the owner to replenish one-time prekeys at or below this count. */
export const LOW_ONE_TIME_PREKEY_THRESHOLD = 10;

export interface StoredEnvelope {
    messageId: string;
    conversationId: string;
    senderId: string;
    senderDeviceId: string;
    recipientId: string;
    recipientDeviceId: string;
    ciphertext: string;
}

export interface IncomingEnvelope {
    messageId: string;
    conversationId: string;
    sender: { accountId: string; deviceId: string };
    recipient: { accountId: string; deviceId: string };
    ciphertext: string;
}

/**
 * A retried send with the same messageId is only a harmless duplicate
 * when every field matches. Same id with different content is either a
 * bug or an attack and must be rejected, not silently ACKed.
 */
export function isSameEnvelope(stored: StoredEnvelope, incoming: IncomingEnvelope): boolean {
    return (
        stored.messageId === incoming.messageId &&
        stored.conversationId === incoming.conversationId &&
        stored.senderId === incoming.sender.accountId &&
        stored.senderDeviceId === incoming.sender.deviceId &&
        stored.recipientId === incoming.recipient.accountId &&
        stored.recipientDeviceId === incoming.recipient.deviceId &&
        stored.ciphertext === incoming.ciphertext
    );
}
