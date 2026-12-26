-- Replace the type-split rollups with combined rollups. A combined view keeps
-- both numeric aggregates and the last typed value per tag, so query-time
-- selection by opc_tags.value_kind cannot leave stale rows behind if a tag's
-- type is corrected later.
SELECT remove_continuous_aggregate_policy('telemetry_numeric_1m', if_exists => TRUE);
SELECT remove_continuous_aggregate_policy('telemetry_numeric_1h', if_exists => TRUE);
SELECT remove_continuous_aggregate_policy('telemetry_numeric_1d', if_exists => TRUE);
SELECT remove_continuous_aggregate_policy('telemetry_state_1m', if_exists => TRUE);
SELECT remove_continuous_aggregate_policy('telemetry_state_1h', if_exists => TRUE);
SELECT remove_continuous_aggregate_policy('telemetry_state_1d', if_exists => TRUE);

DROP MATERIALIZED VIEW IF EXISTS telemetry_numeric_1m;
DROP MATERIALIZED VIEW IF EXISTS telemetry_numeric_1h;
DROP MATERIALIZED VIEW IF EXISTS telemetry_numeric_1d;
DROP MATERIALIZED VIEW IF EXISTS telemetry_state_1m;
DROP MATERIALIZED VIEW IF EXISTS telemetry_state_1h;
DROP MATERIALIZED VIEW IF EXISTS telemetry_state_1d;

CREATE MATERIALIZED VIEW telemetry_1m
WITH (timescaledb.continuous) AS
SELECT time_bucket(INTERVAL '1 minute', time) AS bucket,
       tag_name,
       avg(value) AS avg_value,
       min(value) AS min_value,
       max(value) AS max_value,
       last(value, time) AS last_value,
       last(value_json, time) AS last_value_json,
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
       avg(value) AS avg_value,
       min(value) AS min_value,
       max(value) AS max_value,
       last(value, time) AS last_value,
       last(value_json, time) AS last_value_json,
       count(*) AS sample_count
FROM tag_data
GROUP BY bucket, tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_1h
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_1h',
    start_offset => INTERVAL '7 days',
    end_offset => INTERVAL '1 hour',
    schedule_interval => INTERVAL '15 minutes');

CREATE MATERIALIZED VIEW telemetry_1d
WITH (timescaledb.continuous) AS
SELECT time_bucket(INTERVAL '1 day', time) AS bucket,
       tag_name,
       avg(value) AS avg_value,
       min(value) AS min_value,
       max(value) AS max_value,
       last(value, time) AS last_value,
       last(value_json, time) AS last_value_json,
       count(*) AS sample_count
FROM tag_data
GROUP BY bucket, tag_name
WITH NO DATA;

ALTER MATERIALIZED VIEW telemetry_1d
    SET (timescaledb.materialized_only = false);

SELECT add_continuous_aggregate_policy('telemetry_1d',
    start_offset => INTERVAL '90 days',
    end_offset => INTERVAL '1 day',
    schedule_interval => INTERVAL '1 hour');
