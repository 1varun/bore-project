-- 3D Sensor Finder: equipment models and sensor locations.
CREATE TABLE IF NOT EXISTS equipment_models (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
    description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
    original_filename TEXT NOT NULL,
    stored_filename TEXT NOT NULL UNIQUE,
    content_type TEXT NOT NULL DEFAULT 'model/gltf-binary',
    file_size BIGINT NOT NULL CHECK (file_size > 0),
    original_size BIGINT NOT NULL CHECK (original_size > 0),
    sha256 TEXT NOT NULL,
    optimization JSONB NOT NULL DEFAULT '{}'::jsonb,
    uploaded_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS equipment_models_name_lower_idx
    ON equipment_models (LOWER(name));

CREATE TABLE IF NOT EXISTS sensor_locations (
    id BIGSERIAL PRIMARY KEY,
    equipment_model_id BIGINT NOT NULL REFERENCES equipment_models(id) ON DELETE CASCADE,
    sensor_tag TEXT NOT NULL CHECK (char_length(btrim(sensor_tag)) BETWEEN 1 AND 80),
    name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 140),
    description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
    x DOUBLE PRECISION NOT NULL DEFAULT 0,
    y DOUBLE PRECISION NOT NULL DEFAULT 0,
    z DOUBLE PRECISION NOT NULL DEFAULT 0,
    placed_at TIMESTAMPTZ DEFAULT NOW(),
    created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
    updated_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS sensor_locations_model_tag_lower_idx
    ON sensor_locations (equipment_model_id, LOWER(sensor_tag));
CREATE INDEX IF NOT EXISTS sensor_locations_model_idx
    ON sensor_locations (equipment_model_id, name);
CREATE INDEX IF NOT EXISTS sensor_locations_updated_idx
    ON sensor_locations (updated_at DESC);
