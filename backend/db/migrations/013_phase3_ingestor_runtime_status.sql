-- Phase 3: Decoupled ingestor runtime status, explicit OPC/ingestor
-- availability intervals, and quality-aware continuous aggregates.

-- 1. Cross-process runtime health snapshot (written by ingestor, read by API).
CREATE TABLE IF NOT EXISTS ingestor_runtime_status (
    service_name TEXT PRIMARY KEY,
    status JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Explicit collector/OPC availability timeline.
CREATE TABLE IF NOT EXISTS ingestion_availability (
    id BIGSERIAL PRIMARY KEY,
    state TEXT NOT NULL CHECK (state IN ('connected', 'opc_disconnected', 'ingestor_offline')),
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reason TEXT
);

CREATE INDEX IF NOT EXISTS ingestion_availability_range_idx
    ON ingestion_availability (started_at DESC, ended_at);

CREATE UNIQUE INDEX IF NOT EXISTS ingestion_availability_open_idx
    ON ingestion_availability ((ended_at IS NULL))
    WHERE ended_at IS NULL;

-- 3. Quality-aware continuous aggregates: keep bad-quality counts and last
--    quality code instead of dropping bad rows, while computing numeric
--    statistics only over Good-quality observations.
SELECT remove_continuous_aggregate_policy('telemetry_1m', if_exists => TRUE);
SELECT remove_continuous_aggregate_policy('telemetry_1h', if_exists => TRUE);
SELECT remove_continuous_aggregate_policy('telemetry_1d', if_exists => TRUE);

DROP MATERIALIZED VIEW IF EXISTS telemetry_1m;
DROP MATERIALIZED VIEW IF EXISTS telemetry_1h;
DROP MATERIALIZED VIEW IF EXISTS telemetry_1d;

CREATE MATERIALIZED VIEW telemetry_1m
WITH (timescaledb.continuous) AS
SELECT time_bucket(INTERVAL '1 minute', time) AS bucket,
       tag_name,
       avg(value) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS avg_value,
       min(value) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS min_value,
       max(value) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS max_value,
       first(value, time) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS first_value,
       last(value, time) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS last_value,
       last(value_json, time) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS last_value_json,
       last(quality_code, time) AS last_quality_code,
       count(*) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS good_count,
       count(*) FILTER (WHERE quality_code IS NOT NULL AND (quality_code & 2147483648) <> 0) AS bad_count,
       count(*) AS sample_count
FROM tag_data
GROUP BY bucket, tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_1m
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_1m',
    start_offset => INTERVAL '24 hours',
    end_offset => INTERVAL '1 minute',
    schedule_interval => INTERVAL '1 minute');

CREATE MATERIALIZED VIEW telemetry_1h
WITH (timescaledb.continuous) AS
SELECT time_bucket(INTERVAL '1 hour', time) AS bucket,
       tag_name,
       avg(value) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS avg_value,
       min(value) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS min_value,
       max(value) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS max_value,
       first(value, time) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS first_value,
       last(value, time) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS last_value,
       last(value_json, time) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS last_value_json,
       last(quality_code, time) AS last_quality_code,
       count(*) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS good_count,
       count(*) FILTER (WHERE quality_code IS NOT NULL AND (quality_code & 2147483648) <> 0) AS bad_count,
       count(*) AS sample_count
FROM tag_data
GROUP BY bucket, tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_1h
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_1h',
    start_offset => INTERVAL '7 days',
    end_offset => INTERVAL '15 minutes',
    schedule_interval => INTERVAL '15 minutes');

CREATE MATERIALIZED VIEW telemetry_1d
WITH (timescaledb.continuous) AS
SELECT time_bucket(INTERVAL '1 day', time) AS bucket,
       tag_name,
       avg(value) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS avg_value,
       min(value) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS min_value,
       max(value) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS max_value,
       first(value, time) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS first_value,
       last(value, time) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS last_value,
       last(value_json, time) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS last_value_json,
       last(quality_code, time) AS last_quality_code,
       count(*) FILTER (WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0) AS good_count,
       count(*) FILTER (WHERE quality_code IS NOT NULL AND (quality_code & 2147483648) <> 0) AS bad_count,
       count(*) AS sample_count
FROM tag_data
GROUP BY bucket, tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_1d
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_1d',
    start_offset => INTERVAL '90 days',
    end_offset => INTERVAL '1 hour',
    schedule_interval => INTERVAL '1 hour');
