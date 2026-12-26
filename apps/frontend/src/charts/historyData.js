const MAX_SERIES = 5;
const DEFAULT_MAX_GAP = 3_900_000;
const GAP_LIMIT_BY_TIER = {
  1: 10_000,
  2: 3_900_000,
};

function valueKindOf(metadata) {
  return metadata?.value_kind || 'numeric';
}

function chartValue(row, kind) {
  if (kind === 'text') return null;
  const raw = row.value;
  if (kind === 'boolean' && typeof raw === 'boolean') return raw ? 1 : 0;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

function qualitySeverity(code) {
  if (code === undefined || code === null) return null;
  const numeric = Number(code);
  return Number.isFinite(numeric) ? (numeric >>> 30) & 3 : null;
}

export function prepareHistorySeries(rows, selectedTags, tagMetadata = []) {
  const metadataByTag = new Map(tagMetadata.map((tag) => [tag.tag_name, tag]));
  const tags = [...new Set(selectedTags)];
  const rowsByTag = new Map(tags.map((tag) => [tag, []]));
  for (const row of rows) {
    rowsByTag.get(row.tag_name)?.push(row);
  }
  const numericTags = tags.filter((tag) => {
    const kind = valueKindOf(metadataByTag.get(tag));
    return rowsByTag.get(tag).some((row) => {
      const severity = qualitySeverity(row.quality_code);
      return Number.isFinite(Date.parse(row.time))
        && chartValue(row, kind) !== null
        && (severity === null || severity < 2);
    });
  });
  const plottedTags = numericTags.slice(0, MAX_SERIES);
  const axisByKey = new Map();
  const axes = [];
  const candidates = [];
  const counts = { badQuality: 0, uncertainQuality: 0, gaps: 0, nonNumeric: 0, invalidTimestamp: 0 };

  for (const tag of plottedTags) {
    const metadata = metadataByTag.get(tag);
    const kind = valueKindOf(metadata);
    const isStep = kind === 'boolean' || kind === 'discrete';
    const unit = typeof metadata?.unit === 'string' ? metadata.unit.trim() : '';
    const axisKey = unit ? `unit:${unit.toLowerCase()}` : `tag:${tag}`;

    const observations = rowsByTag.get(tag)
      .map((row, index) => ({ row, index, timestamp: Date.parse(row.time) }))
      .sort((a, b) => a.timestamp - b.timestamp || a.index - b.index);
    const data = [];
    let numericPointCount = 0;
    let previousTimestamp = null;
    const usesServerGaps = rowsByTag.get(tag).some((row) => typeof row.status === 'string');
    const maxGap = usesServerGaps
      ? 0
      : (GAP_LIMIT_BY_TIER[Number(metadata?.logging_tier)] ?? DEFAULT_MAX_GAP);

    for (const { row, timestamp } of observations) {
      if (!Number.isFinite(timestamp)) {
        counts.invalidTimestamp += 1;
        continue;
      }

      if (typeof row.status === 'string' && ['bad_quality', 'unreachable', 'outside_window', 'data_lost'].includes(row.status)) {
        data.push([timestamp, null]);
        if (row.status === 'bad_quality') counts.badQuality += 1;
        else counts.gaps += 1;
        previousTimestamp = null;
        continue;
      }

      const severity = qualitySeverity(row.quality_code);
      if (severity !== null && severity >= 2) {
        data.push([timestamp, null]);
        counts.badQuality += 1;
        previousTimestamp = null;
        continue;
      }
      if (severity === 1) counts.uncertainQuality += 1;

      const value = chartValue(row, kind);
      if (value === null) {
        if (numericPointCount > 0) data.push([timestamp, null]);
        counts.nonNumeric += 1;
        previousTimestamp = null;
        continue;
      }

      if (maxGap && previousTimestamp !== null && timestamp - previousTimestamp > maxGap) {
        data.push([Math.floor(previousTimestamp + (timestamp - previousTimestamp) / 2), null]);
        counts.gaps += 1;
      }

      data.push([timestamp, value]);
      numericPointCount += 1;
      previousTimestamp = timestamp;
    }

    if (numericPointCount > 0) {
      candidates.push({
        name: tag,
        unit,
        axisKey,
        data,
        numericPointCount,
        step: isStep,
      });
    }
  }

  const series = candidates.map(({ axisKey, ...item }) => {
    if (!axisByKey.has(axisKey)) {
      axisByKey.set(axisKey, axes.length);
      axes.push({ key: axisKey, name: item.unit || 'Value', unit: item.unit });
    }
    return { ...item, axisIndex: axisByKey.get(axisKey) };
  });

  return {
    axes,
    series,
    counts,
    omittedTagCount: Math.max(0, numericTags.length - MAX_SERIES),
  };
}


export function sharedValueDomain(series) {
  let min = Infinity;
  let max = -Infinity;
  for (const item of series || []) {
    for (const point of item.data || []) {
      const value = point?.[1];
      if (typeof value === 'number' && Number.isFinite(value)) {
        if (value < min) min = value;
        if (value > max) max = value;
      }
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  if (min === max) {
    const padding = Math.max(Math.abs(min) * 0.05, 1);
    return { min: min - padding, max: max + padding };
  }
  const padding = (max - min) * 0.02;
  return { min: min - padding, max: max + padding };
}


export function valueAxisDomain(points) {
  const values = [];
  for (const point of points || []) {
    const value = Array.isArray(point) ? point[1] : null;
    if (typeof value === 'number' && Number.isFinite(value)) values.push(value);
  }
  if (!values.length) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  // Zero-valued streams stay anchored to the left edge of their strip.
  if (min === 0 && max === 0) return { min: 0, max: 1 };
  if (min === max) {
    // A non-zero constant needs a real span. Without this ECharts can place
    // the flat line at an arbitrary position that shifts on every refresh.
    const pad = Math.max(Math.abs(min) * 0.01, Math.abs(min) * 1e-9);
    return { min: min - pad, max: max + pad };
  }
  const pad = (max - min) * 0.05;
  return { min: min - pad, max: max + pad };
}
