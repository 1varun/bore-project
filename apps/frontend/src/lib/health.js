import { formatDateTime, formatRelativeTime } from './format';

export function healthDetails(health) {
  return health?.services || health?.details || health?.data?.services || health?.data?.details || health?.data || {};
}

export function componentValue(details, keys) {
  const item = keys.map((key) => details?.[key]).find((value) => value !== undefined);
  if (item === undefined) return { status: 'not reported', detail: 'Health detail not reported.' };
  if (typeof item !== 'object' || item === null) return { status: item, detail: '' };
  const detail = [
    item.message || item.detail || item.error,
    item.opc_connected !== undefined ? `OPC ${item.opc_connected ? 'connected' : 'disconnected'}` : null,
    item.successful_batches !== undefined ? `Successful batches ${item.successful_batches}` : null,
    item.failed_batches !== undefined ? `Failed batches ${item.failed_batches}` : null,
    item.tiers ? Object.entries(item.tiers).map(([tier, value]) => `Tier ${tier}: ${value.status || 'unknown'}`).join(' · ') : null,
  ].filter(Boolean).join(' · ');
  return {
    status: item.status ?? item.state ?? (item.healthy === true ? 'healthy' : item.healthy === false ? 'unhealthy' : 'unknown'),
    detail,
  };
}

export function findMetrics(details) {
  const ingestion = details.ingestion || details.poller;
  if (ingestion?.tiers || ingestion?.metrics || details.writer?.successful_batches !== undefined) {
    return {
      opc_connected: ingestion?.opc_connected,
      reconnect_failures: ingestion?.reconnect_failures ?? ingestion?.metrics?.reconnect_failures,
      tiers: ingestion?.tiers,
      ingestion_metrics: ingestion?.metrics,
      writer: details.writer ? {
        successful_batches: details.writer.successful_batches,
        failed_batches: details.writer.failed_batches,
      } : undefined,
    };
  }
  return details.polling_metrics || details.poll_metrics || details.metrics || ingestion?.metrics || null;
}

export function healthRows(health) {
  const details = healthDetails(health);
  const raw = {
    api: details.api,
    database: details.database || details.db || details.postgres || details.timescaledb,
    ingestion: details.ingestion || details.poller,
    writer: details.writer || details.db_writer,
  };
  const apiValue = componentValue(details, ['api']);
  const apiRow = {
    key: 'api',
    label: 'API server',
    status: apiValue.status === 'not reported' ? (health?.status || 'ok') : apiValue.status,
    detail: apiValue.detail || (health?.time ? `Last health check ${formatDateTime(health.time)}` : 'HTTP API responding'),
  };
  const database = componentValue(details, ['database', 'db', 'postgres', 'timescaledb']);
  const ingestion = componentValue(details, ['ingestion', 'poller']);
  const writer = componentValue(details, ['writer', 'db_writer']);
  const ingestionDetail = [
    ingestion.detail,
    raw.ingestion?.opc_connected !== undefined ? `OPC ${raw.ingestion.opc_connected ? 'connected' : 'disconnected'}` : null,
    raw.ingestion?.active_session ? 'Active session running' : null,
    raw.ingestion?.last_reported_at ? `Last report ${formatRelativeTime(raw.ingestion.last_reported_at)}` : null,
  ].filter(Boolean).join(' · ');
  const writerDetail = [
    writer.detail,
    raw.writer?.age_seconds !== undefined ? `Last report ${Math.round(Number(raw.writer.age_seconds))}s ago` : null,
  ].filter(Boolean).join(' · ');
  return [
    apiRow,
    { key: 'database', label: 'Database', status: database.status, detail: database.detail || 'PostgreSQL / TimescaleDB' },
    { key: 'ingestion', label: 'OPC ingestion', status: ingestion.status, detail: ingestionDetail || 'PLC ingestion service' },
    { key: 'writer', label: 'DB writer', status: writer.status, detail: writerDetail || 'Timeseries writer' },
  ];
}
