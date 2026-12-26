-- Dashboard branding settings, editable by administrators.
CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO app_settings (key, value)
VALUES ('dashboard_title', to_jsonb('Bore.Project'::text))
ON CONFLICT (key) DO NOTHING;
