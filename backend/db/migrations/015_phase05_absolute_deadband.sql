-- Phase 0.5: optional per-tag absolute deadband in the tag's engineering unit.
-- Blank/NULL keeps the existing relative percentage deadband behavior.
ALTER TABLE opc_tags ADD COLUMN IF NOT EXISTS absolute_deadband DOUBLE PRECISION;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'opc_tags_absolute_deadband_check'
    ) THEN
        ALTER TABLE opc_tags
            ADD CONSTRAINT opc_tags_absolute_deadband_check
            CHECK (absolute_deadband IS NULL OR absolute_deadband >= 0);
    END IF;
END
$$;
