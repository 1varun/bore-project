import { useEffect, useMemo, useRef, useState } from 'react';
import { authToken, websocketUrl } from '../api';

export default function useLiveData() {
  const [values, setValues] = useState({});
  const [connected, setConnected] = useState(false);
  const [lastMessageAt, setLastMessageAt] = useState(null);
  const [reconnects, setReconnects] = useState(0);
  const valuesRef = useRef({});
  const token = authToken();
  const socketUrl = useMemo(() => websocketUrl(), [token]);

  useEffect(() => {
    let active = true;
    let socket;
    let retryTimer;
    let retryCount = 0;
    const connect = () => {
      if (!active) return;
      socket = new WebSocket(socketUrl);
      socket.onopen = () => {
        retryCount = 0;
        if (active) setConnected(true);
      };
      socket.onmessage = ({ data }) => {
        try {
          const message = JSON.parse(data);
          const incoming = message.data && typeof message.data === 'object' ? message.data : message;
          const quality = message.quality || message.quality_codes || {};
          const observed = message.observed_timestamps || message.observed_times || {};
          const source = message.source_timestamps || {};
          const receivedAt = message.timestamp || new Date().toISOString();
          for (const [tag, value] of Object.entries(incoming)) {
            if (['timestamp', 'tier', 'quality', 'quality_codes', 'source_timestamps', 'observed_timestamps', 'session_id', 'well_id'].includes(tag)) continue;
            valuesRef.current[tag] = {
              value,
              tier: message.tier,
              quality: quality[tag],
              observedAt: observed[tag] || receivedAt,
              sourceAt: source[tag] || null,
              receivedAt,
            };
          }
          if (active) {
            setValues({ ...valuesRef.current });
            setLastMessageAt(new Date().toISOString());
          }
        } catch {
          // Ignore malformed telemetry messages while preserving the socket.
        }
      };
      socket.onclose = () => {
        if (!active) return;
        setConnected(false);
        retryCount += 1;
        setReconnects((count) => count + 1);
        retryTimer = window.setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(retryCount - 1, 4)));
      };
      socket.onerror = () => socket.close();
    };
    connect();
    return () => {
      active = false;
      window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, [socketUrl]);

  return { values, connected, lastMessageAt, reconnects };
}
