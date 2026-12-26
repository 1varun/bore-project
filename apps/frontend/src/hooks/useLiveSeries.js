import { useEffect, useRef, useState } from 'react';
import { numericValue } from '../lib/format';

/**
 * Keeps a short in-memory trend buffer per tag from the live WebSocket samples.
 * This lets the public overview show a real recent trend without requiring the
 * authenticated history endpoint (which only signed-in users can call).
 */
export default function useLiveSeries(values, tagNames, {
  spanMs = 30 * 60 * 1000,
  minIntervalMs = 4000,
  maxPoints = 240,
} = {}) {
  const key = (tagNames || []).filter(Boolean).join('\u0000');
  const [series, setSeries] = useState({});
  const seriesRef = useRef({});
  const lastRef = useRef({});

  useEffect(() => {
    seriesRef.current = {};
    lastRef.current = {};
    setSeries({});
  }, [key]);

  useEffect(() => {
    if (!key) return;
    const names = key.split('\u0000');
    let next = seriesRef.current;
    let changed = false;
    for (const name of names) {
      const sample = values?.[name];
      if (!sample) continue;
      const value = numericValue(sample.value);
      if (value === null) continue;
      const time = Date.parse(sample.observedAt || sample.receivedAt || '');
      if (!Number.isFinite(time)) continue;
      const previousTime = lastRef.current[name];
      if (previousTime !== undefined && time - previousTime < minIntervalMs) continue;
      const combined = [...(next[name] || []), { t: time, v: value }];
      const cutoff = time - spanMs;
      while (combined.length && combined[0].t < cutoff) combined.shift();
      if (combined.length > maxPoints) combined.splice(0, combined.length - maxPoints);
      if (!changed) next = { ...next };
      next[name] = combined;
      lastRef.current[name] = time;
      changed = true;
    }
    if (changed) {
      seriesRef.current = next;
      setSeries(next);
    }
  }, [values, key, spanMs, minIntervalMs, maxPoints]);

  return series;
}
