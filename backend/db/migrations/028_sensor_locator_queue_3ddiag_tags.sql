-- Queue all ToHMI_3dDiag tags as unplaced sensors for equipment models.
-- Model-name -> OPC equipment-code mapping:
--   AVPH -> VPH, PCT -> PCT, Catwalk -> CWK, Mud Pump -> MP1,
--   Top Drive -> ETD, Drawworks -> DWW.
CREATE TABLE IF NOT EXISTS sensor_equipment_mappings (
    model_name TEXT PRIMARY KEY,
    equipment_code TEXT NOT NULL
);

INSERT INTO sensor_equipment_mappings (model_name, equipment_code) VALUES
    ('AVPH', 'VPH'),
    ('PCT', 'PCT'),
    ('Catwalk', 'CWK'),
    ('Mud Pump', 'MP1'),
    ('Top Drive', 'ETD'),
    ('Drawworks', 'DWW')
ON CONFLICT (model_name) DO UPDATE SET equipment_code = EXCLUDED.equipment_code;

-- When a new equipment model is uploaded, queue its matching ToHMI_3dDiag tags
-- automatically as unplaced sensors (placed_at NULL). Existing sensors are never
-- overwritten or duplicated.
CREATE OR REPLACE FUNCTION sensor_locator_queue_tags_for_model() RETURNS TRIGGER AS $$
DECLARE
    code TEXT;
BEGIN
    SELECT sm.equipment_code INTO code
    FROM sensor_equipment_mappings sm
    WHERE LOWER(BTRIM(sm.model_name)) = LOWER(BTRIM(NEW.name))
    LIMIT 1;

    IF code IS NOT NULL THEN
        INSERT INTO sensor_locations (
            equipment_model_id, sensor_tag, name, description, x, y, z, placed_at
        )
        SELECT
            NEW.id,
            t.tag_name,
            LEFT(COALESCE(NULLIF(BTRIM(t.description), ''), t.tag_name), 140),
            '',
            0, 0, 0,
            NULL
        FROM opc_tags t
        WHERE UPPER(BTRIM(COALESCE(t.equipment, ''))) = code
          AND LOWER(BTRIM(COALESCE(t.type, ''))) = 'tohmi_3ddiag'
          AND NOT EXISTS (
              SELECT 1 FROM sensor_locations s
              WHERE s.equipment_model_id = NEW.id
                AND LOWER(s.sensor_tag) = LOWER(t.tag_name)
          );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS sensor_locator_queue_tags_trigger ON equipment_models;
CREATE TRIGGER sensor_locator_queue_tags_trigger
    AFTER INSERT ON equipment_models
    FOR EACH ROW EXECUTE FUNCTION sensor_locator_queue_tags_for_model();

-- Queue tags for equipment models that were uploaded before this migration.
INSERT INTO sensor_locations (
    equipment_model_id, sensor_tag, name, description, x, y, z, placed_at
)
SELECT
    m.id,
    t.tag_name,
    LEFT(COALESCE(NULLIF(BTRIM(t.description), ''), t.tag_name), 140),
    '',
    0, 0, 0,
    NULL
FROM equipment_models m
JOIN sensor_equipment_mappings sm
  ON LOWER(BTRIM(sm.model_name)) = LOWER(BTRIM(m.name))
JOIN opc_tags t
  ON UPPER(BTRIM(COALESCE(t.equipment, ''))) = sm.equipment_code
 AND LOWER(BTRIM(COALESCE(t.type, ''))) = 'tohmi_3ddiag'
WHERE NOT EXISTS (
    SELECT 1 FROM sensor_locations s
    WHERE s.equipment_model_id = m.id
      AND LOWER(s.sensor_tag) = LOWER(t.tag_name)
);
