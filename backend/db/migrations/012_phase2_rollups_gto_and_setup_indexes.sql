-- Phase 2: Quality-aware continuous aggregates with first_value for M4 trends,
-- GTO PDF document metadata/storage columns, and equipment/setup indexes.

-- 1. Recreate continuous aggregates excluding Bad-quality OPC readings and
--    capturing first_value alongside min/max/avg/last for M4 downsampling.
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
       avg(value) AS avg_value,
       min(value) AS min_value,
       max(value) AS max_value,
       first(value, time) AS first_value,
       last(value, time) AS last_value,
       last(value_json, time) AS last_value_json,
       count(*) AS sample_count
FROM tag_data
WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0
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
       avg(value) AS avg_value,
       min(value) AS min_value,
       max(value) AS max_value,
       first(value, time) AS first_value,
       last(value, time) AS last_value,
       last(value_json, time) AS last_value_json,
       count(*) AS sample_count
FROM tag_data
WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0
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
       avg(value) AS avg_value,
       min(value) AS min_value,
       max(value) AS max_value,
       first(value, time) AS first_value,
       last(value, time) AS last_value,
       last(value_json, time) AS last_value_json,
       count(*) AS sample_count
FROM tag_data
WHERE quality_code IS NULL OR (quality_code & 2147483648) = 0
GROUP BY bucket, tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_1d
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_1d',
    start_offset => INTERVAL '90 days',
    end_offset => INTERVAL '1 hour',
    schedule_interval => INTERVAL '1 hour');

-- 2. Extend GTO records with PDF storage and parsed metadata fields.
ALTER TABLE gto ADD COLUMN IF NOT EXISTS source_filename TEXT;
ALTER TABLE gto ADD COLUMN IF NOT EXISTS content_type TEXT;
ALTER TABLE gto ADD COLUMN IF NOT EXISTS file_size BIGINT;
ALTER TABLE gto ADD COLUMN IF NOT EXISTS sha256 TEXT;
ALTER TABLE gto ADD COLUMN IF NOT EXISTS storage_path TEXT;
ALTER TABLE gto ADD COLUMN IF NOT EXISTS extracted_text TEXT;
ALTER TABLE gto ADD COLUMN IF NOT EXISTS parsed_fields JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE gto ADD COLUMN IF NOT EXISTS well_applied BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS gto_sha256_idx
    ON gto (well_id, sha256)
    WHERE sha256 IS NOT NULL;

-- 3. Indexes for equipment grouping and non-unreachable setup change filtering.
CREATE INDEX IF NOT EXISTS opc_tags_equipment_idx
    ON opc_tags (equipment)
    WHERE COALESCE(is_active, TRUE);

CREATE INDEX IF NOT EXISTS setup_change_log_non_unreachable_idx
    ON setup_change_log (observed_at DESC, id DESC)
    WHERE new_value <> '"Unreachable"'::jsonb;
