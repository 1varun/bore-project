-- Phase 0 reliability fixes.
--
-- 1. telemetry_gaps: intervals of telemetry the ingestor knows it lost
--    (in-memory overflow, spool trimmed because it was full, shutdown drops).
--    Trend/stats queries treat these as 'data_lost' outages so a value is never
--    carried forward across data that was actually discarded.
-- 2. Wider continuous-aggregate refresh windows. Policies only process
--    invalidations inside [now - start_offset, now - end_offset]; spooled data
--    replayed after a multi-day outage landed outside the old 24 h / 7 day
--    windows and never reached the rollups. The API additionally runs an
--    hourly sweep (sweep_rollups) over everything older than these windows.

CREATE TABLE IF NOT EXISTS telemetry_gaps (
    id            BIGSERIAL PRIMARY KEY,
    started_at    TIMESTAMPTZ NOT NULL,
    ended_at      TIMESTAMPTZ NOT NULL,
    message_count INTEGER NOT NULL DEFAULT 0,
    reason        TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (ended_at > started_at)
);

CREATE INDEX IF NOT EXISTS telemetry_gaps_range_idx
    ON telemetry_gaps (started_at, ended_at);

SELECT remove_continuous_aggregate_policy('telemetry_1m', if_exists => TRUE);
SELECT remove_continuous_aggregate_policy('telemetry_1h', if_exists => TRUE);
SELECT remove_continuous_aggregate_policy('telemetry_1d', if_exists => TRUE);

SELECT add_continuous_aggregate_policy('telemetry_1m',
    start_offset => INTERVAL '7 days',
    end_offset => INTERVAL '1 minute',
    schedule_interval => INTERVAL '1 minute');

SELECT add_continuous_aggregate_policy('telemetry_1h',
    start_offset => INTERVAL '30 days',
    end_offset => INTERVAL '15 minutes',
    schedule_interval => INTERVAL '15 minutes');

SELECT add_continuous_aggregate_policy('telemetry_1d',
    start_offset => INTERVAL '90 days',
    end_offset => INTERVAL '1 hour',
    schedule_interval => INTERVAL '1 hour');
