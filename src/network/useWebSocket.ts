import { useRef, useCallback } from 'react';
import type { WSMessage, WSHandler } from '../core/types';

export function useWebSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const handlersRef = useRef<Map<string, WSHandler>>(new Map());
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const addHandler = useCallback((type: string, handler: WSHandler) => {
    handlersRef.current.set(type, handler);
    return () => { handlersRef.current.delete(type); };
  }, []);

  const send = useCallback((message: object) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(message));
    }
  }, []);

  const connect = useCallback((token: string, onConnected?: () => void) => {
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log('WebSocket connected');
      ws.send(JSON.stringify({ type: 'join', token }));
      reconnectAttemptsRef.current = 0;
      onConnected?.();
    };

    ws.onmessage = (event) => {
      const msg: WSMessage = JSON.parse(event.data);

      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong' }));
        return;
      }

      // Try exact match first
      const handler = handlersRef.current.get(msg.type);
      if (handler) {
        handler(msg);
        return;
      }

      // Try prefix/wildcard handlers
      for (const [key, h] of handlersRef.current) {
        if (msg.type.startsWith(key + ':') || key === '*') {
          h(msg);
          break;
        }
      }
    };

    ws.onclose = () => {
      console.log('WebSocket closed');
      if (reconnectAttemptsRef.current < 5) {
        reconnectAttemptsRef.current++;
        reconnectTimerRef.current = setTimeout(
          () => connect(token, onConnected),
          1000 * reconnectAttemptsRef.current
        );
      }
    };

    ws.onerror = (err) => console.error('WebSocket error:', err);
  }, []);

  const disconnect = useCallback(() => {
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    reconnectAttemptsRef.current = 999;
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  return { wsRef, send, connect, disconnect, addHandler };
}
