-- Phase 1: Optimize tag_data storage/compression and move well association
-- to time windows on ingestion_sessions instead of per-row foreign keys.

-- 1. Decouple tag_data and tag_current from per-row session/well foreign keys.
ALTER TABLE tag_data DROP CONSTRAINT IF EXISTS tag_data_session_well_fk;
ALTER TABLE tag_current DROP CONSTRAINT IF EXISTS tag_current_session_well_fk;

DROP INDEX IF EXISTS tag_data_session_time_idx;
DROP INDEX IF EXISTS tag_data_well_time_idx;
DROP INDEX IF EXISTS tag_data_unassigned_time_idx;
DROP INDEX IF EXISTS tag_current_unassigned_time_idx;

ALTER TABLE tag_data DROP COLUMN IF EXISTS ingestion_session_id;
ALTER TABLE tag_data DROP COLUMN IF EXISTS well_id;
ALTER TABLE tag_current DROP COLUMN IF EXISTS ingestion_session_id;
ALTER TABLE tag_current DROP COLUMN IF EXISTS well_id;

-- 2. Decompress any already-compressed chunks before updating columnstore settings.
DO $$
DECLARE
    chunk_regclass regclass;
BEGIN
    FOR chunk_regclass IN
        SELECT format('%I.%I', chunk_schema, chunk_name)::regclass
        FROM timescaledb_information.chunks
        WHERE hypertable_name = 'tag_data'
          AND is_compressed
    LOOP
        PERFORM decompress_chunk(chunk_regclass);
    END LOOP;
END
$$;

-- 3. Configure 1-day chunks, per-tag columnstore segmentation, and 1-day compression.
SELECT set_chunk_time_interval('tag_data', INTERVAL '1 day');

ALTER TABLE tag_data SET (
    timescaledb.enable_columnstore = true,
    timescaledb.compress_segmentby = 'tag_name',
    timescaledb.compress_orderby = 'time DESC'
);

CALL remove_columnstore_policy('tag_data', if_exists => TRUE);
CALL add_columnstore_policy(
    'tag_data',
    after => INTERVAL '1 day',
    if_not_exists => TRUE
);

-- 4. Support fast well-time-window lookups on ingestion_sessions.
CREATE INDEX IF NOT EXISTS ingestion_sessions_window_idx
    ON ingestion_sessions (started_at, ended_at)
    WHERE status IN ('running', 'ended');

CREATE INDEX IF NOT EXISTS ingestion_sessions_well_window_idx
    ON ingestion_sessions (well_id, started_at DESC)
    WHERE status IN ('running', 'ended');

-- 5. Keep historical setup_change_log flexible if sessions are edited or removed.
ALTER TABLE setup_change_log DROP CONSTRAINT IF EXISTS setup_change_log_session_well_fk;
