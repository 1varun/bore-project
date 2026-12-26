const pad = (value) => String(value).padStart(2, '0');

export function asArray(value) {
  return Array.isArray(value) ? value : [];
}

export function numericValue(value) {
  if (value === null || value === undefined || typeof value === 'boolean' || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

export function formatNumber(value, digits = 1) {
  const numeric = numericValue(value);
  if (numeric === null) return displayValue(value);
  return numeric.toLocaleString('en-US', {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  });
}

export function displayValue(value) {
  if (value === undefined || value === null) return '—';
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function formatValue(value, digits = 2) {
  if (numericValue(value) !== null) return formatNumber(value, digits);
  return displayValue(value);
}

function validDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function formatDateTime(value) {
  const date = validDate(value);
  if (!date) return '—';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatDateOnly(value) {
  const date = validDate(value);
  if (!date) return '—';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatClock(value) {
  const date = validDate(value);
  if (!date) return '—';
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function dateTimeLocal(date) {
  const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return adjusted.toISOString().slice(0, 16);
}

export function formatRelativeTime(value, now = Date.now()) {
  const date = validDate(value);
  if (!date) return '—';
  const seconds = Math.round((now - date.getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours < 24) return remainingMinutes ? `${hours}h ${remainingMinutes}m ago` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function qualityInfo(code) {
  if (code === undefined || code === null) return { text: 'Not reported', kind: 'unknown' };
  const numeric = Number(code);
  if (!Number.isFinite(numeric)) return { text: String(code), kind: 'unknown' };
  const severity = (numeric >>> 30) & 3;
  return {
    text: severity === 0 ? 'Good' : severity === 1 ? 'Uncertain' : 'Bad',
    kind: severity === 0 ? 'good' : severity === 1 ? 'warn' : 'bad',
  };
}

export function ageStatus(sample, tag) {
  if (!sample?.observedAt) return { text: 'Awaiting data', kind: 'unknown' };
  const observedAt = Date.parse(sample.observedAt);
  if (!Number.isFinite(observedAt)) return { text: 'Unknown sample time', kind: 'unknown' };
  const age = Math.max(0, Date.now() - observedAt);
  const tier = Number(tag?.logging_tier ?? sample.tier);
  if (tier === 3) return { text: 'Change tracked', kind: 'good' };
  // Samples can be unchanged for a whole heartbeat interval; allow one minute
  // of scheduling margin before calling a live tile stale.
  const threshold = tier === 1 ? 6 * 60 * 1000 : 16 * 60 * 1000;
  if (age > threshold) return { text: `Stale · ${Math.floor(age / 1000)}s`, kind: 'bad' };
  return { text: 'Current', kind: 'good' };
}

export function sampleStatus(sample, tag) {
  if (!sample) return { text: 'No data', kind: 'unknown' };
  const quality = qualityInfo(sample.quality);
  if (quality.kind === 'bad') return { text: 'Bad quality', kind: 'bad' };
  const freshness = ageStatus(sample, tag);
  if (freshness.kind === 'bad') return { text: 'Stale', kind: 'bad' };
  if (quality.kind === 'warn') return { text: 'Uncertain', kind: 'warn' };
  if (freshness.kind === 'good') return { text: 'Live', kind: 'good' };
  return { text: freshness.text, kind: freshness.kind };
}

export function nameOf(item) {
  return item?.well_name || item?.name || `Well ${item?.id ?? item?.well_record_id ?? item?.well_id ?? ''}`;
}

export function sessionOf(item) {
  return item?.session_id ?? item?.id ?? null;
}

export function wellRecordId(item) {
  return item?.well_record_id ?? item?.id ?? null;
}

export function findTag(tags, tagName) {
  if (!tagName || !Array.isArray(tags)) return null;
  return tags.find((tag) => tag?.tag_name === tagName) || null;
}

export function tagDescription(tags, tagName) {
  const tag = findTag(tags, tagName);
  return tag?.description || tag?.category || tag?.equipment || 'No description available';
}

export function statusKind(status) {
  if (status === true) return 'good';
  if (status === false) return 'bad';
  const text = String(status || '').toLowerCase();
  if (['unhealthy', 'unavailable', 'disconnected', 'down', 'failed', 'error', 'not running', 'not healthy'].some((word) => text.includes(word))) return 'bad';
  if (['ok', 'healthy', 'connected', 'running', 'good', 'up', 'live'].some((word) => text === word || text.startsWith(`${word} `))) return 'good';
  if (['warn', 'degraded', 'uncertain', 'stale', 'stopped'].some((word) => text.includes(word))) return 'warn';
  return 'unknown';
}

export function healthStatusLabel(status) {
  const text = String(status || 'unknown').toLowerCase();
  if (text === 'ok') return 'OK';
  if (text === 'degraded') return 'DEGRADED';
  if (text === 'disconnected') return 'DISCONNECTED';
  if (text === 'stopped') return 'STOPPED';
  if (text === 'stale') return 'STALE';
  if (text === 'error') return 'ERROR';
  if (text === 'unknown') return 'UNKNOWN';
  return text.toUpperCase();
}
