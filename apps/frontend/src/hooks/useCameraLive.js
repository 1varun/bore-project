import { useEffect, useRef, useState } from 'react';
import { api, apiBlob, API_BASE, responseData } from '../api';

export function useCameraLive(cameraId, quality = 'low', initialDelay = 0) {
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState('connecting');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [connectedAt, setConnectedAt] = useState(null);
  const frameUrlRef = useRef('');

  useEffect(() => {
    let active = true;
    let socket = null;
    let startTimer = null;
    let firstFrameTimer = null;
    let frameWatchTimer = null;
    setUrl('');
    setStatus('connecting');
    setError('');
    setConnectedAt(null);
    if (frameUrlRef.current) {
      URL.revokeObjectURL(frameUrlRef.current);
      frameUrlRef.current = '';
    }

    const connect = async () => {
      try {
        const result = await api(
          `/api/cameras/${encodeURIComponent(cameraId)}/stream-ticket?quality=${quality}`,
          { method: 'POST' },
        );
        if (!active) return;
        const data = responseData(result);
        const base = API_BASE || window.location.origin;
        const socketUrl = new URL(data.ws_url, base);
        socketUrl.protocol = socketUrl.protocol === 'https:' ? 'wss:' : 'ws:';
        socket = new WebSocket(socketUrl.toString());
        socket.binaryType = 'blob';
        const armFrameWatchdog = () => {
          window.clearTimeout(frameWatchTimer);
          frameWatchTimer = window.setTimeout(() => {
            if (!active) return;
            window.clearTimeout(firstFrameTimer);
            setError('Live stream stalled');
            setStatus('error');
            try { socket.close(); } catch { /* ignore */ }
          }, 12000);
        };
        firstFrameTimer = window.setTimeout(() => {
          if (!active || frameUrlRef.current) return;
          try { socket.close(); } catch { /* ignore */ }
          setStatus('error');
          setError('Timed out waiting for camera frames');
        }, 60000);
        socket.onmessage = (event) => {
          if (!active) return;
          window.clearTimeout(firstFrameTimer);
          armFrameWatchdog();
          const nextUrl = URL.createObjectURL(event.data);
          const previousUrl = frameUrlRef.current;
          frameUrlRef.current = nextUrl;
          setUrl(nextUrl);
          setStatus('live');
          setError('');
          setConnectedAt((value) => value || new Date());
          if (previousUrl) window.setTimeout(() => URL.revokeObjectURL(previousUrl), 120);
        };
        socket.onerror = () => {
          // onclose follows and triggers the reconnect path.
        };
        socket.onclose = () => {
          if (!active) return;
          window.clearTimeout(firstFrameTimer);
          window.clearTimeout(frameWatchTimer);
          setStatus('error');
          setError((current) => current || 'Live stream interrupted');
        };
      } catch (loadError) {
        if (!active) return;
        setError(loadError.message || 'Could not start the live stream');
        setStatus('error');
      }
    };
    startTimer = window.setTimeout(connect, initialDelay);
    return () => {
      active = false;
      window.clearTimeout(startTimer);
      window.clearTimeout(firstFrameTimer);
      window.clearTimeout(frameWatchTimer);
      if (socket) {
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        socket.close();
      }
      if (frameUrlRef.current) {
        URL.revokeObjectURL(frameUrlRef.current);
        frameUrlRef.current = '';
      }
    };
  }, [cameraId, quality, attempt, initialDelay]);

  useEffect(() => {
    if (status !== 'error') return undefined;
    const timer = window.setTimeout(() => setAttempt((value) => value + 1), 3000);
    return () => window.clearTimeout(timer);
  }, [status]);

  return {
    url,
    status,
    error,
    connectedAt,
    retry: () => setAttempt((value) => value + 1),
  };
}


export function useCameraSnapshot(cameraId, refreshMs = 30000) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!cameraId) {
      setUrl('');
      setLoading(false);
      return undefined;
    }
    let active = true;
    let createdUrl = '';
    let inFlight = false;
    const controller = new AbortController();
    setUrl('');
    setLoading(true);
    setError('');

    const load = async (initial) => {
      if (inFlight) return;
      inFlight = true;
      try {
        const blob = await apiBlob(`/api/cameras/${encodeURIComponent(cameraId)}/snapshot`, { signal: controller.signal });
        if (!active) return;
        const nextUrl = URL.createObjectURL(blob);
        const previousUrl = createdUrl;
        createdUrl = nextUrl;
        setUrl(nextUrl);
        setError('');
        if (previousUrl) window.setTimeout(() => URL.revokeObjectURL(previousUrl), 120);
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') setError(loadError.message || 'Snapshot unavailable');
      } finally {
        inFlight = false;
        if (active && initial) setLoading(false);
      }
    };

    load(true);
    const timer = refreshMs > 0 ? window.setInterval(() => load(false), refreshMs) : null;
    return () => {
      active = false;
      controller.abort();
      if (timer) window.clearInterval(timer);
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [cameraId, refreshMs]);

  return { url, loading, error };
}
