CREATE EXTENSION IF NOT EXISTS timescaledb;

CREATE TABLE IF NOT EXISTS wells (
    id SERIAL PRIMARY KEY,
    well_name TEXT NOT NULL,
    well_id TEXT,
    wellbore_name TEXT,
    operator TEXT,
    field TEXT,
    location TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ingestion_sessions (
    id SERIAL PRIMARY KEY,
    well_id INTEGER NOT NULL REFERENCES wells(id),
    status TEXT NOT NULL DEFAULT 'running'
        CHECK (status IN ('running', 'ended', 'error')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    tags_source TEXT NOT NULL DEFAULT 'database'
        CHECK (tags_source IN ('database', 'excel')),
    tag_count INTEGER NOT NULL DEFAULT 0,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS ingestion_sessions_status_idx
    ON ingestion_sessions (status, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ingestion_sessions_id_well_id_idx
    ON ingestion_sessions (id, well_id);
CREATE UNIQUE INDEX IF NOT EXISTS ingestion_sessions_one_running_idx
    ON ingestion_sessions ((status))
    WHERE status = 'running';

CREATE TABLE IF NOT EXISTS transmission_config (
    id SERIAL PRIMARY KEY,
    service_name VARCHAR(50) UNIQUE NOT NULL,
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb
);
INSERT INTO transmission_config (service_name, is_enabled, settings)
VALUES
    ('witsml', TRUE, '{"wellName":"Boredom-Rig-1","wellId":"W-1","wellboreName":"Main-Bore"}'),
    ('modbus', TRUE, '{"port":5020}')
ON CONFLICT (service_name) DO NOTHING;

CREATE TABLE IF NOT EXISTS opc_tags (
    id TEXT,
    tag_name TEXT PRIMARY KEY,
    node_path TEXT NOT NULL,
    category TEXT,
    equipment TEXT,
    type TEXT,
    description TEXT,
    unit TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    logging_tier INTEGER DEFAULT 2
);
ALTER TABLE opc_tags ADD COLUMN IF NOT EXISTS id TEXT;
ALTER TABLE opc_tags ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE opc_tags ADD COLUMN IF NOT EXISTS equipment TEXT;
ALTER TABLE opc_tags ADD COLUMN IF NOT EXISTS type TEXT;
ALTER TABLE opc_tags ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE opc_tags ADD COLUMN IF NOT EXISTS unit TEXT;
ALTER TABLE opc_tags ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
ALTER TABLE opc_tags ADD COLUMN IF NOT EXISTS logging_tier INTEGER DEFAULT 2;

CREATE TABLE IF NOT EXISTS tag_data (
    time TIMESTAMPTZ NOT NULL,
    tag_name TEXT NOT NULL,
    value DOUBLE PRECISION,
    quality_code BIGINT,
    source_timestamp TIMESTAMPTZ
);
ALTER TABLE tag_data ADD COLUMN IF NOT EXISTS quality_code BIGINT;
ALTER TABLE tag_data ALTER COLUMN quality_code TYPE BIGINT USING quality_code::bigint;
ALTER TABLE tag_data ADD COLUMN IF NOT EXISTS source_timestamp TIMESTAMPTZ;
SELECT create_hypertable('tag_data', 'time', if_not_exists => TRUE);
CREATE INDEX IF NOT EXISTS tag_data_tag_name_idx
    ON tag_data (tag_name, time DESC);

CREATE TABLE IF NOT EXISTS tag_current (
    tag_name TEXT PRIMARY KEY,
    time TIMESTAMPTZ NOT NULL,
    value DOUBLE PRECISION,
    quality_code BIGINT,
    source_timestamp TIMESTAMPTZ
);
ALTER TABLE tag_current ADD COLUMN IF NOT EXISTS quality_code BIGINT;
ALTER TABLE tag_current ALTER COLUMN quality_code TYPE BIGINT USING quality_code::bigint;
ALTER TABLE tag_current ADD COLUMN IF NOT EXISTS source_timestamp TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS setup_change_log (
    id BIGSERIAL PRIMARY KEY,
    session_id BIGINT NOT NULL,
    well_id BIGINT NOT NULL,
    tag_name TEXT NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN ('baseline', 'change')),
    old_value JSONB,
    new_value JSONB NOT NULL,
    quality_code BIGINT,
    source_timestamp TIMESTAMPTZ,
    UNIQUE (session_id, tag_name, observed_at)
);
ALTER TABLE setup_change_log ADD COLUMN IF NOT EXISTS quality_code BIGINT;
ALTER TABLE setup_change_log ALTER COLUMN quality_code TYPE BIGINT USING quality_code::bigint;
ALTER TABLE setup_change_log ADD COLUMN IF NOT EXISTS source_timestamp TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS setup_change_log_session_time_idx
    ON setup_change_log (session_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS setup_change_log_tag_time_idx
    ON setup_change_log (tag_name, observed_at DESC);

CREATE TABLE IF NOT EXISTS setup_value_state (
    session_id BIGINT NOT NULL,
    tag_name TEXT NOT NULL,
    value JSONB NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (session_id, tag_name)
);
