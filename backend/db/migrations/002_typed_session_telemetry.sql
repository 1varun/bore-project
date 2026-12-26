ALTER TABLE tag_data ADD COLUMN IF NOT EXISTS value_json JSONB;
ALTER TABLE tag_data ADD COLUMN IF NOT EXISTS ingestion_session_id INTEGER;
ALTER TABLE tag_data ADD COLUMN IF NOT EXISTS well_id INTEGER;
ALTER TABLE tag_current ADD COLUMN IF NOT EXISTS value_json JSONB;
ALTER TABLE tag_current ADD COLUMN IF NOT EXISTS ingestion_session_id INTEGER;
ALTER TABLE tag_current ADD COLUMN IF NOT EXISTS well_id INTEGER;
CREATE INDEX IF NOT EXISTS tag_data_session_time_idx
    ON tag_data (ingestion_session_id, time DESC)
    WHERE ingestion_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS tag_data_well_time_idx
    ON tag_data (well_id, time DESC)
    WHERE well_id IS NOT NULL;

ALTER TABLE setup_change_log
    ALTER COLUMN session_id TYPE INTEGER USING session_id::integer,
    ALTER COLUMN well_id TYPE INTEGER USING well_id::integer;
ALTER TABLE setup_value_state
    ALTER COLUMN session_id TYPE INTEGER USING session_id::integer;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'tag_data_session_well_fk'
    ) THEN
        ALTER TABLE tag_data
            ADD CONSTRAINT tag_data_session_well_fk
            FOREIGN KEY (ingestion_session_id, well_id)
            REFERENCES ingestion_sessions (id, well_id)
            ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'tag_current_session_well_fk'
    ) THEN
        ALTER TABLE tag_current
            ADD CONSTRAINT tag_current_session_well_fk
            FOREIGN KEY (ingestion_session_id, well_id)
            REFERENCES ingestion_sessions (id, well_id)
            ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'setup_change_log_session_well_fk'
    ) THEN
        ALTER TABLE setup_change_log
            ADD CONSTRAINT setup_change_log_session_well_fk
            FOREIGN KEY (session_id, well_id)
            REFERENCES ingestion_sessions (id, well_id)
            ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'setup_value_state_session_fk'
    ) THEN
        ALTER TABLE setup_value_state
            ADD CONSTRAINT setup_value_state_session_fk
            FOREIGN KEY (session_id)
            REFERENCES ingestion_sessions (id)
            ON DELETE RESTRICT;
    END IF;
END
$$;
