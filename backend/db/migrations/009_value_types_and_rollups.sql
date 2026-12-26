-- Store the OPC data type from the workbook and derive a value kind used for
-- change detection, aggregation, and chart rendering.
ALTER TABLE opc_tags ADD COLUMN IF NOT EXISTS data_type TEXT;
ALTER TABLE opc_tags ADD COLUMN IF NOT EXISTS value_kind TEXT NOT NULL DEFAULT 'numeric';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'opc_tags_value_kind_check'
    ) THEN
        ALTER TABLE opc_tags
            ADD CONSTRAINT opc_tags_value_kind_check
            CHECK (value_kind IN ('numeric', 'boolean', 'discrete', 'text'));
    END IF;
END
$$;

-- Numeric continuous aggregates: average/min/max are meaningful only for
-- continuous numeric tags.
CREATE MATERIALIZED VIEW telemetry_numeric_1m
WITH (timescaledb.continuous) AS
SELECT time_bucket(INTERVAL '1 minute', d.time) AS bucket,
       d.tag_name,
       avg(d.value) AS avg_value,
       min(d.value) AS min_value,
       max(d.value) AS max_value,
       count(*) AS sample_count
FROM tag_data d
JOIN opc_tags t ON t.tag_name = d.tag_name
WHERE t.value_kind = 'numeric' AND d.value IS NOT NULL
GROUP BY bucket, d.tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_numeric_1m
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_numeric_1m',
    start_offset => INTERVAL '24 hours',
    end_offset => INTERVAL '1 minute',
    schedule_interval => INTERVAL '1 minute');

CREATE MATERIALIZED VIEW telemetry_numeric_1h
WITH (timescaledb.continuous) AS
SELECT time_bucket(INTERVAL '1 hour', d.time) AS bucket,
       d.tag_name,
       avg(d.value) AS avg_value,
       min(d.value) AS min_value,
       max(d.value) AS max_value,
       count(*) AS sample_count
FROM tag_data d
JOIN opc_tags t ON t.tag_name = d.tag_name
WHERE t.value_kind = 'numeric' AND d.value IS NOT NULL
GROUP BY bucket, d.tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_numeric_1h
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_numeric_1h',
    start_offset => INTERVAL '7 days',
    end_offset => INTERVAL '1 hour',
    schedule_interval => INTERVAL '15 minutes');

CREATE MATERIALIZED VIEW telemetry_numeric_1d
WITH (timescaledb.continuous) AS
SELECT time_bucket(INTERVAL '1 day', d.time) AS bucket,
       d.tag_name,
       avg(d.value) AS avg_value,
       min(d.value) AS min_value,
       max(d.value) AS max_value,
       count(*) AS sample_count
FROM tag_data d
JOIN opc_tags t ON t.tag_name = d.tag_name
WHERE t.value_kind = 'numeric' AND d.value IS NOT NULL
GROUP BY bucket, d.tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_numeric_1d
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_numeric_1d',
    start_offset => INTERVAL '90 days',
    end_offset => INTERVAL '1 day',
    schedule_interval => INTERVAL '1 hour');

-- State aggregates for boolean, discrete/enum, and text tags: keep the last
-- value in each bucket instead of averaging codes.
CREATE MATERIALIZED VIEW telemetry_state_1m
WITH (timescaledb.continuous) AS
SELECT time_bucket(INTERVAL '1 minute', d.time) AS bucket,
       d.tag_name,
       last(d.value, d.time) AS last_value,
       last(d.value_json, d.time) AS last_value_json,
       count(*) AS sample_count
FROM tag_data d
JOIN opc_tags t ON t.tag_name = d.tag_name
WHERE t.value_kind <> 'numeric'
GROUP BY bucket, d.tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_state_1m
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_state_1m',
    start_offset => INTERVAL '24 hours',
    end_offset => INTERVAL '1 minute',
    schedule_interval => INTERVAL '1 minute');

CREATE MATERIALIZED VIEW telemetry_state_1h
WITH (timescaledb.continuous) AS
SELECT time_bucket(INTERVAL '1 hour', d.time) AS bucket,
       d.tag_name,
       last(d.value, d.time) AS last_value,
       last(d.value_json, d.time) AS last_value_json,
       count(*) AS sample_count
FROM tag_data d
JOIN opc_tags t ON t.tag_name = d.tag_name
WHERE t.value_kind <> 'numeric'
GROUP BY bucket, d.tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_state_1h
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_state_1h',
    start_offset => INTERVAL '7 days',
    end_offset => INTERVAL '1 hour',
    schedule_interval => INTERVAL '15 minutes');

CREATE MATERIALIZED VIEW telemetry_state_1d
WITH (timescaledb.continuous) AS
SELECT time_bucket(INTERVAL '1 day', d.time) AS bucket,
       d.tag_name,
       last(d.value, d.time) AS last_value,
       last(d.value_json, d.time) AS last_value_json,
       count(*) AS sample_count
FROM tag_data d
JOIN opc_tags t ON t.tag_name = d.tag_name
WHERE t.value_kind <> 'numeric'
GROUP BY bucket, d.tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_state_1d
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_state_1d',
    start_offset => INTERVAL '90 days',
    end_offset => INTERVAL '1 day',
    schedule_interval => INTERVAL '1 hour');
