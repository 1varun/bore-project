-- Tier 3 setup values are global (not tied to a well session).
CREATE TABLE IF NOT EXISTS setup_current (
    tag_name TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL,
    quality_code BIGINT,
    source_timestamp TIMESTAMPTZ
);

ALTER TABLE setup_change_log ALTER COLUMN session_id DROP NOT NULL;
ALTER TABLE setup_change_log ALTER COLUMN well_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS setup_change_log_global_unique_idx
    ON setup_change_log (tag_name, observed_at)
    WHERE session_id IS NULL;

-- GTO records associated with a well. The payload is flexible JSON because
-- the GTO fields will be defined when the frontend is implemented.
CREATE TABLE IF NOT EXISTS gto (
    id BIGSERIAL PRIMARY KEY,
    well_id INTEGER NOT NULL REFERENCES wells(id) ON DELETE CASCADE,
    name TEXT,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS gto_well_id_idx ON gto (well_id);

-- Batches/messages that failed with a permanent database error.
CREATE TABLE IF NOT EXISTS dead_letters (
    id BIGSERIAL PRIMARY KEY,
    source TEXT NOT NULL,
    payload JSONB NOT NULL,
    error TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS dead_letters_created_at_idx ON dead_letters (created_at DESC);

-- Support assigning historical telemetry to a well by its time window.
CREATE INDEX IF NOT EXISTS ingestion_sessions_time_idx
    ON ingestion_sessions (started_at DESC);
CREATE INDEX IF NOT EXISTS tag_data_unassigned_time_idx
    ON tag_data (time) WHERE ingestion_session_id IS NULL;
CREATE INDEX IF NOT EXISTS tag_current_unassigned_time_idx
    ON tag_current (time) WHERE ingestion_session_id IS NULL;
