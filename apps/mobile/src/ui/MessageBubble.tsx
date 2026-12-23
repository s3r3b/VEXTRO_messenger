import { StyleSheet, Text, View } from 'react-native';
import type { DecryptedMessage } from '../core/store';
import { colors } from './theme';

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusLabel(message: DecryptedMessage): string {
  switch (message.status) {
    case 'queued':
      return '◷';
    case 'sent':
      return '✓';
    case 'delivered':
      return '✓✓';
    case 'failed':
      return '!';
  }
}

export function MessageBubble({
  message,
  isOwn,
}: {
  message: DecryptedMessage;
  isOwn: boolean;
}) {
  return (
    <View style={[styles.row, isOwn ? styles.rowOwn : styles.rowPeer]}>
      <View
        style={[
          styles.bubble,
          isOwn ? styles.bubbleOwn : styles.bubblePeer,
          message.status === 'failed' && styles.bubbleFailed,
        ]}
      >
        <Text selectable style={styles.text}>
          {message.text}
        </Text>
        <View style={styles.meta}>
          <Text style={styles.time}>{formatTime(message.timestamp)}</Text>
          {isOwn ? (
            <Text
              accessibilityLabel={`Status: ${message.status}`}
              style={[styles.status, message.status === 'failed' && styles.statusFailed]}
            >
              {statusLabel(message)}
            </Text>
          ) : null}
        </View>
        {message.status === 'failed' ? (
          <Text style={styles.failedText}>Nie wysłano. Sprawdź połączenie i spróbuj ponownie.</Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', marginVertical: 3, paddingHorizontal: 16 },
  rowOwn: { justifyContent: 'flex-end' },
  rowPeer: { justifyContent: 'flex-start' },
  bubble: { borderRadius: 18, maxWidth: '82%', paddingHorizontal: 13, paddingVertical: 9 },
  bubbleOwn: { backgroundColor: colors.accent, borderBottomRightRadius: 6 },
  bubblePeer: {
    backgroundColor: colors.surfaceRaised,
    borderBottomLeftRadius: 6,
    borderColor: colors.border,
    borderWidth: 1,
  },
  bubbleFailed: { borderColor: colors.dangerBorder, borderWidth: 1 },
  text: { color: colors.white, fontSize: 15, lineHeight: 21 },
  meta: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  time: { color: 'rgba(246,247,251,0.65)', fontSize: 10 },
  status: { color: 'rgba(246,247,251,0.8)', fontSize: 10, fontWeight: '700' },
  statusFailed: { color: colors.danger },
  failedText: { color: colors.danger, fontSize: 11, lineHeight: 15, marginTop: 6 },
});
