-- Well Session now collects only the well name and location.
-- These legacy well fields are no longer exposed or used by the application.
ALTER TABLE wells DROP COLUMN IF EXISTS well_id;
ALTER TABLE wells DROP COLUMN IF EXISTS wellbore_name;
ALTER TABLE wells DROP COLUMN IF EXISTS operator;
ALTER TABLE wells DROP COLUMN IF EXISTS field;
