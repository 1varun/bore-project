-- Single Modbus/WITSML telemetry egress configuration and runtime state.
CREATE TABLE IF NOT EXISTS egress_configuration (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    protocol TEXT NOT NULL CHECK (protocol IN ('modbus', 'witsml')),
    parameter_names TEXT[] NOT NULL,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    running BOOLEAN NOT NULL DEFAULT FALSE,
    started_at TIMESTAMPTZ,
    stopped_at TIMESTAMPTZ,
    last_attempt_at TIMESTAMPTZ,
    last_sent_at TIMESTAMPTZ,
    last_error TEXT,
    last_status_code INTEGER,
    sent_count BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (cardinality(parameter_names) BETWEEN 1 AND 100)
);
