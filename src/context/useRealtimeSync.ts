import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest, resolveApiUrl } from '../lib/api';
import type { ConnectionStatus, UserPresence } from '../types';

export interface RealtimeEventEnvelope {
  eventId?: string;
  seq?: number;
  type: string;
  payload?: Record<string, unknown>;
}

interface UseRealtimeSyncOptions {
  token: string | null;
  onEvent: (evt: RealtimeEventEnvelope) => void;
  onConnected: (payload: { serverNow?: string; presence?: UserPresence[]; isReconnect: boolean }) => void;
}

const HEARTBEAT_INTERVAL_MS = 25_000;

/**
 * Resilient SSE + BroadcastChannel synchronization hook with:
 * - Single-use ticket auth (never puts bearer tokens in query strings)
 * - Exponential backoff reconnection with jitter
 * - Last-Event-ID replay + automatic state resync on reconnect
 * - Periodic authenticated heartbeat ping/pong for clock offset & silent-drop detection
 */
export function useRealtimeSync({ token, onEvent, onConnected }: UseRealtimeSyncOptions) {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('offline');
  const seenEventsRef = useRef<Set<string>>(new Set());
  const lastSeqRef = useRef<number>(0);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const hasConnectedOnceRef = useRef<boolean>(false);

  const onEventRef = useRef(onEvent);
  const onConnectedRef = useRef(onConnected);
  onEventRef.current = onEvent;
  onConnectedRef.current = onConnected;

  const dispatchDeduped = useCallback((evt: RealtimeEventEnvelope) => {
    if (typeof evt.seq === 'number' && evt.seq > lastSeqRef.current) {
      lastSeqRef.current = evt.seq;
    }
    if (evt.eventId) {
      if (seenEventsRef.current.has(evt.eventId)) return;
      seenEventsRef.current.add(evt.eventId);
      if (seenEventsRef.current.size > 400) {
        const first = seenEventsRef.current.values().next().value;
        if (first) seenEventsRef.current.delete(first);
      }
    }
    onEventRef.current(evt);
  }, []);

  const broadcastLocalEvent = useCallback((type: string, payload: Record<string, unknown>) => {
    try {
      channelRef.current?.postMessage({
        type,
        payload,
        eventId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      });
    } catch {
      // BroadcastChannel unavailable
    }
  }, []);

  useEffect(() => {
    if (!token) {
      hasConnectedOnceRef.current = false;
      setConnectionStatus('offline');
      return;
    }

    let disposed = false;
    let es: EventSource | null = null;
    let retryTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    let retryAttempt = 0;

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('examshield_pro_sync');
      channelRef.current = bc;
      bc.onmessage = (msg) => {
        if (msg.data && typeof msg.data === 'object') {
          dispatchDeduped(msg.data as RealtimeEventEnvelope);
        }
      };
    }

    const scheduleReconnect = () => {
      if (disposed || retryTimer !== null) return;
      setConnectionStatus(navigator.onLine ? 'reconnecting' : 'offline');
      retryAttempt += 1;
      const baseDelay = Math.min(16_000, 1000 * 2 ** Math.min(retryAttempt, 4));
      const jitter = Math.floor(Math.random() * 600);
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        void connect();
      }, baseDelay + jitter);
    };

    const connect = async () => {
      if (disposed) return;
      setConnectionStatus('reconnecting');

      try {
        const { ticket } = await apiRequest<{ ticket: string }>('/api/realtime/ticket', { method: 'POST' }, token);
        if (disposed) return;

        const qs = new URLSearchParams({ ticket });
        if (lastSeqRef.current > 0) qs.set('lastEventId', String(lastSeqRef.current));

        es?.close();
        es = new EventSource(resolveApiUrl(`/api/events?${qs.toString()}`));

        es.onopen = () => {
          retryAttempt = 0;
          setConnectionStatus('live');
        };

        es.onmessage = (msg) => {
          try {
            const parsed = JSON.parse(msg.data) as RealtimeEventEnvelope;
            if (parsed.type === 'CONNECTED') {
              retryAttempt = 0;
              setConnectionStatus('live');
              if (typeof parsed.seq === 'number') lastSeqRef.current = parsed.seq;
              const isReconnect = hasConnectedOnceRef.current;
              hasConnectedOnceRef.current = true;
              onConnectedRef.current({
                serverNow: typeof parsed.payload?.serverNow === 'string' ? parsed.payload.serverNow : undefined,
                presence: Array.isArray(parsed.payload?.presence)
                  ? (parsed.payload.presence as UserPresence[])
                  : undefined,
                isReconnect,
              });
              return;
            }
            dispatchDeduped(parsed);
            try {
              channelRef.current?.postMessage(parsed);
            } catch {
              // Ignore BroadcastChannel errors
            }
          } catch {
            // Ignore malformed SSE payload
          }
        };

        es.onerror = () => {
          es?.close();
          es = null;
          scheduleReconnect();
        };
      } catch {
        scheduleReconnect();
      }
    };

    // Periodic heartbeat ping/pong to detect silent proxy drops & refresh server clock offset
    heartbeatTimer = window.setInterval(() => {
      if (disposed || !navigator.onLine) return;
      void apiRequest<{ ok: boolean; serverNow?: string }>('/api/realtime/ping', { method: 'POST' }, token)
        .then((res) => {
          if (!disposed && res.serverNow) {
            onConnectedRef.current({ serverNow: res.serverNow, isReconnect: false });
          }
        })
        .catch(() => {
          if (!disposed) {
            es?.close();
            es = null;
            scheduleReconnect();
          }
        });
    }, HEARTBEAT_INTERVAL_MS);

    const onOnline = () => {
      retryAttempt = 0;
      void connect();
    };
    const onOffline = () => setConnectionStatus('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void connect();

    return () => {
      disposed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
      es?.close();
      bc?.close();
      channelRef.current = null;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [token, dispatchDeduped]);

  return {
    connectionStatus,
    sseConnected: connectionStatus === 'live',
    broadcastLocalEvent,
  };
}
