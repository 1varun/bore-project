CREATE TABLE IF NOT EXISTS bug_reports (
    id BIGSERIAL PRIMARY KEY,
    reporter_name TEXT NOT NULL CHECK (length(btrim(reporter_name)) > 0),
    description TEXT NOT NULL CHECK (length(btrim(description)) > 0),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    submitted_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at TIMESTAMPTZ,
    closed_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS bug_reports_created_at_idx
    ON bug_reports (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS bug_reports_status_idx
    ON bug_reports (status, created_at DESC);
