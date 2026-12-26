-- Derived rig-operation state samples and intervals.
-- Raw telemetry is never modified; these tables retain auditable classifications.
CREATE TABLE IF NOT EXISTS rig_operation_samples (
    id BIGSERIAL PRIMARY KEY,
    rig_id TEXT NOT NULL DEFAULT 'default',
    session_id INTEGER REFERENCES ingestion_sessions(id) ON DELETE SET NULL,
    well_id INTEGER REFERENCES wells(id) ON DELETE SET NULL,
    bucket TIMESTAMPTZ NOT NULL,
    operation TEXT NOT NULL CHECK (operation IN (
        'DRILLING', 'CIRCULATING', 'REAMING', 'BACKREAMING',
        'TRIPPING_IN', 'TRIPPING_OUT', 'CASING', 'IDLE', 'TRANSITION', 'UNKNOWN'
    )),
    confidence DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (confidence >= 0 AND confidence <= 1),
    features JSONB NOT NULL DEFAULT '{}'::jsonb,
    reason TEXT,
    rule_version TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (rig_id, bucket)
);
CREATE INDEX IF NOT EXISTS rig_operation_samples_bucket_idx
    ON rig_operation_samples (rig_id, bucket DESC);
CREATE INDEX IF NOT EXISTS rig_operation_samples_operation_idx
    ON rig_operation_samples (operation, bucket DESC);

CREATE TABLE IF NOT EXISTS rig_operation_intervals (
    id BIGSERIAL PRIMARY KEY,
    rig_id TEXT NOT NULL DEFAULT 'default',
    session_id INTEGER REFERENCES ingestion_sessions(id) ON DELETE SET NULL,
    well_id INTEGER REFERENCES wells(id) ON DELETE SET NULL,
    operation TEXT NOT NULL CHECK (operation IN (
        'DRILLING', 'CIRCULATING', 'REAMING', 'BACKREAMING',
        'TRIPPING_IN', 'TRIPPING_OUT', 'CASING', 'IDLE', 'TRANSITION', 'UNKNOWN'
    )),
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ,
    duration_seconds DOUBLE PRECISION,
    confidence DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (confidence >= 0 AND confidence <= 1),
    evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
    source TEXT NOT NULL DEFAULT 'AUTO' CHECK (source IN ('AUTO', 'MANUAL')),
    rule_version TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS rig_operation_intervals_one_open_idx
    ON rig_operation_intervals (rig_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS rig_operation_intervals_start_idx
    ON rig_operation_intervals (rig_id, started_at DESC);
CREATE INDEX IF NOT EXISTS rig_operation_intervals_session_idx
    ON rig_operation_intervals (session_id, started_at);
