const configuredApiBase = import.meta.env.VITE_API_BASE;
export const API_BASE = (configuredApiBase ?? '').replace(/\/$/, '');
const AUTH_TOKEN_KEY = 'boreline.auth.token';

export function authToken() {
  return window.localStorage.getItem(AUTH_TOKEN_KEY);
}

export function setAuthToken(token) {
  window.localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function clearAuthToken() {
  window.localStorage.removeItem(AUTH_TOKEN_KEY);
}

export async function api(path, options = {}) {
  const token = authToken();
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body && !(typeof FormData !== 'undefined' && options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  let result;
  try {
    result = await response.json();
  } catch {
    const error = new Error(
      response.status >= 500
        ? `The server is temporarily unavailable (${response.status}).`
        : `The API returned an unreadable response (${response.status}).`,
    );
    error.status = response.status;
    throw error;
  }
  if (!response.ok || result?.success === false) {
    if (response.status === 401 && !path.startsWith('/api/auth/')) {
      clearAuthToken();
      window.dispatchEvent(new Event('boreline-auth-expired'));
    }
    const error = new Error(result?.error || result?.detail || `Request failed (${response.status}).`);
    error.code = result?.code;
    error.data = result?.data;
    throw error;
  }
  return result;
}

export function responseData(result) {
  return result?.data ?? result;
}

export function listFrom(result) {
  const data = responseData(result);
  if (Array.isArray(data)) return data;
  return data?.items ?? data?.results ?? data?.wells ?? data?.sessions ?? data?.tags ?? [];
}

export function queryString(values) {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) params.set(key, String(value));
  });
  return params.toString();
}

export async function getAdaptiveTrends(filters, signal) {
  const query = queryString(filters);
  const result = await api(`/api/history/trends?${query}`, { signal });
  return {
    rows: Array.isArray(result?.data) ? result.data : [],
    resolution: result?.resolution ?? null,
    bucketSeconds: result?.bucket_seconds ?? null,
    mode: result?.mode ?? null,
    offlineIntervals: result?.offline_intervals ?? [],
    fallback: result?.fallback ?? null,
  };
}

export async function getHistoryStats(filters, signal) {
  const query = queryString(filters);
  const result = await api(`/api/history/stats?${query}`, { signal });
  return {
    rows: Array.isArray(result?.data) ? result.data : [],
    source: result?.source ?? null,
    offlineIntervals: result?.offline_intervals ?? [],
  };
}

export function websocketUrl() {
  const url = new URL(API_BASE || window.location.origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const token = authToken();
  url.pathname = token ? '/ws' : '/ws/public';
  url.search = '';
  url.hash = '';
  if (token) url.searchParams.set('token', token);
  return url.toString();
}

export async function apiBlob(path, options = {}) {
  const token = authToken();
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    let result = null;
    try { result = await response.json(); } catch { /* ignore non-JSON error bodies */ }
    if (response.status === 401) {
      clearAuthToken();
      window.dispatchEvent(new Event('boreline-auth-expired'));
    }
    throw new Error(result?.error || result?.detail || `Request failed (${response.status}).`);
  }
  return response.blob();
}


/** Download a binary response into an ArrayBuffer and report download progress. */
export async function apiArrayBuffer(path, options = {}) {
  const { onProgress, signal, headers: extraHeaders = {} } = options;
  const token = authToken();
  const response = await fetch(`${API_BASE}${path}`, {
    signal,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
  });
  if (!response.ok) {
    let result = null;
    try { result = await response.json(); } catch { /* non-JSON error body */ }
    if (response.status === 401) {
      clearAuthToken();
      window.dispatchEvent(new Event('boreline-auth-expired'));
    }
    throw new Error(result?.error || result?.detail || `Request failed (${response.status}).`);
  }

  if (typeof onProgress !== 'function' || !response.body?.getReader) {
    const buffer = await response.arrayBuffer();
    if (typeof onProgress === 'function') onProgress(1, buffer.byteLength, buffer.byteLength);
    return buffer;
  }

  const total = Number(response.headers.get('content-length')) || 0;
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  onProgress(0, 0, total);
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    // With gzip the header length is the compressed size while the stream is
    // decoded, so cap the download phase at 99% until the stream is complete.
    const ratio = total ? Math.min(0.99, received / total) : null;
    onProgress(ratio, received, total);
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  chunks.forEach((chunk) => { bytes.set(chunk, offset); offset += chunk.length; });
  onProgress(1, received, total || received);
  return bytes.buffer;
}
