-- Single-source Modbus TCP ingestion configuration, recording state and samples.
CREATE TABLE IF NOT EXISTS modbus_sources (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
    unit_id INTEGER NOT NULL DEFAULT 1 CHECK (unit_id BETWEEN 0 AND 255),
    poll_interval_seconds DOUBLE PRECISION NOT NULL DEFAULT 2 CHECK (poll_interval_seconds >= 0.2),
    timeout_seconds DOUBLE PRECISION NOT NULL DEFAULT 2 CHECK (timeout_seconds >= 0.1),
    last_test_ok BOOLEAN NOT NULL DEFAULT FALSE,
    last_test_message TEXT,
    last_test_at TIMESTAMPTZ,
    recording BOOLEAN NOT NULL DEFAULT FALSE,
    recording_started_at TIMESTAMPTZ,
    recording_stopped_at TIMESTAMPTZ,
    last_poll_at TIMESTAMPTZ,
    last_success_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS modbus_parameters (
    id BIGSERIAL PRIMARY KEY,
    source_id SMALLINT NOT NULL DEFAULT 1 REFERENCES modbus_sources(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT '',
    register_type TEXT NOT NULL CHECK (register_type IN ('coil', 'discrete', 'holding', 'input')),
    address INTEGER NOT NULL CHECK (address BETWEEN 0 AND 65535),
    data_type TEXT NOT NULL CHECK (data_type IN ('uint16', 'int16', 'uint32', 'int32', 'float32', 'uint32_swapped', 'int32_swapped', 'float32_swapped', 'bool')),
    scale DOUBLE PRECISION NOT NULL DEFAULT 1,
    value_offset DOUBLE PRECISION NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (source_id, name)
);

CREATE INDEX IF NOT EXISTS modbus_parameters_source_order_idx
    ON modbus_parameters (source_id, sort_order, id);

CREATE TABLE IF NOT EXISTS modbus_samples (
    time TIMESTAMPTZ NOT NULL,
    parameter_id BIGINT NOT NULL REFERENCES modbus_parameters(id) ON DELETE CASCADE,
    value DOUBLE PRECISION NOT NULL
);

CREATE INDEX IF NOT EXISTS modbus_samples_parameter_time_idx
    ON modbus_samples (parameter_id, time DESC);
