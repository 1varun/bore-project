-- Phase 0.5: bounded storage on the existing disk.
--
-- Raw telemetry is the largest and most detailed table, so its detail is kept
-- for 180 days. The continuous aggregates retain progressively less detail for
-- longer: 1-minute data for 2 years, hourly data for 5 years, daily data for
-- 10 years. Raw retention is longer than the largest rollup refresh lookback
-- (90 days), so the refresh/sweep policies still have raw source data to read.
--
-- Compression is enabled for all three rollup materializations. Columnstore
-- policies run only after a chunk is closed and old enough, so recent data stays
-- uncompressed for fast writes and real-time queries. tag_data already has a
-- 1-day columnstore policy from migration 011.

ALTER MATERIALIZED VIEW telemetry_1m SET (
    timescaledb.enable_columnstore = true,
    timescaledb.compress_segmentby = 'tag_name',
    timescaledb.compress_orderby = 'bucket DESC'
);
ALTER MATERIALIZED VIEW telemetry_1h SET (
    timescaledb.enable_columnstore = true,
    timescaledb.compress_segmentby = 'tag_name',
    timescaledb.compress_orderby = 'bucket DESC'
);
ALTER MATERIALIZED VIEW telemetry_1d SET (
    timescaledb.enable_columnstore = true,
    timescaledb.compress_segmentby = 'tag_name',
    timescaledb.compress_orderby = 'bucket DESC'
);

CALL add_columnstore_policy(
    'telemetry_1m', after => INTERVAL '7 days', if_not_exists => TRUE
);
CALL add_columnstore_policy(
    'telemetry_1h', after => INTERVAL '30 days', if_not_exists => TRUE
);
CALL add_columnstore_policy(
    'telemetry_1d', after => INTERVAL '90 days', if_not_exists => TRUE
);

SELECT add_retention_policy(
    'tag_data', INTERVAL '180 days', if_not_exists => TRUE
);
SELECT add_retention_policy(
    'telemetry_1m', INTERVAL '2 years', if_not_exists => TRUE
);
SELECT add_retention_policy(
    'telemetry_1h', INTERVAL '5 years', if_not_exists => TRUE
);
SELECT add_retention_policy(
    'telemetry_1d', INTERVAL '10 years', if_not_exists => TRUE
);
