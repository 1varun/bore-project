-- Phase 0.5 cleanup: per-session setup state was superseded by the global
-- setup_current/setup_change_log model and is not read or written by the app.
-- The table is empty on the deployed database.
DROP TABLE IF EXISTS setup_value_state;
