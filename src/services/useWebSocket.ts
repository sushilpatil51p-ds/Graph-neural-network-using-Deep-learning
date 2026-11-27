import { useEffect, useRef, useCallback, useState } from 'react';

export type WsStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export interface WsEvent {
  type: string;
  ts: number;
  [key: string]: any;
}

const API_BASE = (import.meta.env.VITE_API_URL as string) || 'http://localhost:3001';
const WS_URL = API_BASE.replace(/^http/, 'ws');

const BACKOFF_DELAYS = [1000, 2000, 4000, 8000, 16000]; // ms

export function useWebSocket(
  token: string | null,
  onEvent: (event: WsEvent) => void
): WsStatus {
  const [status, setStatus] = useState<WsStatus>('disconnected');
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef(0);
  const unmountedRef = useRef(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const connect = useCallback(() => {
    if (!token || unmountedRef.current) return;

    setStatus('connecting');
    const ws = new WebSocket(`${WS_URL}?token=${token}`);
    wsRef.current = ws;

    ws.onopen = () => {
      if (unmountedRef.current) { ws.close(); return; }
      retryRef.current = 0;
      setStatus('connected');
    };

    ws.onmessage = (evt) => {
      try {
        const event: WsEvent = JSON.parse(evt.data);
        // Respond to PING with PONG
        if (event.type === 'PING') {
          ws.send(JSON.stringify({ type: 'PONG', ts: Date.now() }));
          return;
        }
        onEventRef.current(event);
      } catch { /* ignore malformed */ }
    };

    ws.onerror = () => {
      if (!unmountedRef.current) setStatus('error');
    };

    ws.onclose = (evt) => {
      if (unmountedRef.current) return;
      // 1008 = auth failure — don't retry
      if (evt.code === 1008) {
        setStatus('error');
        return;
      }
      setStatus('disconnected');
      // Exponential backoff reconnect
      const delay = BACKOFF_DELAYS[Math.min(retryRef.current, BACKOFF_DELAYS.length - 1)];
      retryRef.current++;
      setTimeout(connect, delay);
    };
  }, [token]);

  useEffect(() => {
    unmountedRef.current = false;
    if (token) connect();

    return () => {
      unmountedRef.current = true;
      wsRef.current?.close(1000, 'Component unmounted');
    };
  }, [token, connect]);

  return status;
}
