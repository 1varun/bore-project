-- Data-driven Trends parameter mapping and saved trend presets.
-- Edit rows in trend_parameters / trend_presets to change the Trends picker.
CREATE TABLE IF NOT EXISTS trend_parameters (
    id BIGSERIAL PRIMARY KEY,
    parameter_key TEXT NOT NULL UNIQUE,
    tag_name TEXT NOT NULL,
    display_name TEXT NOT NULL,
    description TEXT,
    equipment TEXT,
    unit TEXT,
    tier SMALLINT,
    is_critical BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INTEGER NOT NULL DEFAULT 1000,
    default_track SMALLINT,
    default_slot SMALLINT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT trend_parameters_default_slot_check CHECK (
        default_track IS NULL OR default_slot IS NULL OR
        (default_track BETWEEN 1 AND 3 AND default_slot BETWEEN 1 AND 3)
    )
);
CREATE INDEX IF NOT EXISTS trend_parameters_equipment_idx ON trend_parameters (equipment);
CREATE INDEX IF NOT EXISTS trend_parameters_critical_idx ON trend_parameters (is_critical, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS trend_parameters_default_slot_idx ON trend_parameters (default_track, default_slot) WHERE default_track IS NOT NULL AND default_slot IS NOT NULL;
CREATE INDEX IF NOT EXISTS trend_parameters_tag_idx ON trend_parameters (tag_name);

CREATE TABLE IF NOT EXISTS trend_presets (
    preset_key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 1000,
    tracks JSONB NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed every active Tier 1 / Tier 2 tag. Parameter keys default to the tag name.
INSERT INTO trend_parameters (parameter_key, tag_name, display_name, description, equipment, unit, tier, is_critical, sort_order)
SELECT t.tag_name, t.tag_name,
       COALESCE(NULLIF(btrim(t.description), ''), t.tag_name),
       t.description, NULLIF(btrim(t.equipment), ''), t.unit, t.logging_tier,
       FALSE, 1000
FROM opc_tags t
WHERE COALESCE(t.is_active, TRUE)
  AND t.logging_tier IN (1, 2)
ON CONFLICT (parameter_key) DO NOTHING;

-- Stable legacy keys for current critical parameters, plus default track layout.
UPDATE trend_parameters SET parameter_key = 'bitDepth', display_name = 'Bit Depth', is_critical = TRUE, sort_order = 1, default_track = 2, default_slot = 3, updated_at = NOW() WHERE tag_name = 'DRI_Tracking_ActualBitDepth';
UPDATE trend_parameters SET parameter_key = 'wellDepth', display_name = 'Well Depth', is_critical = TRUE, sort_order = 2, updated_at = NOW() WHERE tag_name = 'DRI_Tracking_TotalBitDepth';
UPDATE trend_parameters SET parameter_key = 'spp', display_name = 'Standpipe Pressure', is_critical = TRUE, sort_order = 3, default_track = 1, default_slot = 1, updated_at = NOW() WHERE tag_name = 'DRI_SPP_ActPressure';
UPDATE trend_parameters SET parameter_key = 'casingPressure', display_name = 'Casing Pressure', is_critical = TRUE, sort_order = 4, updated_at = NOW() WHERE tag_name = 'DRI_Casing_ActPressure';
UPDATE trend_parameters SET parameter_key = 'hookload', display_name = 'Hookload', is_critical = TRUE, sort_order = 6, default_track = 2, default_slot = 1, updated_at = NOW() WHERE tag_name = 'DRI_Weight_WeightOnHookSmooth';
UPDATE trend_parameters SET parameter_key = 'wob', display_name = 'WOB', is_critical = TRUE, sort_order = 7, default_track = 2, default_slot = 2, updated_at = NOW() WHERE tag_name = 'DRI_Weight_WeightOnBitSmooth';
UPDATE trend_parameters SET parameter_key = 'torque', display_name = 'Rotary Torque', is_critical = TRUE, sort_order = 8, default_track = 3, default_slot = 1, updated_at = NOW() WHERE tag_name = 'DRI_DRString_DRString_ActTorque';
UPDATE trend_parameters SET parameter_key = 'rpm', display_name = 'Top Drive Speed', is_critical = TRUE, sort_order = 9, default_track = 3, default_slot = 2, updated_at = NOW() WHERE tag_name = 'DRI_DRString_DRString_ActSpeed';
UPDATE trend_parameters SET parameter_key = 'rop', display_name = 'ROP', is_critical = TRUE, sort_order = 10, default_track = 3, default_slot = 3, updated_at = NOW() WHERE tag_name = 'DRI_ROP';
UPDATE trend_parameters SET parameter_key = 'flowIn', display_name = 'Mud Flow In', is_critical = TRUE, sort_order = 11, default_track = 1, default_slot = 2, updated_at = NOW() WHERE tag_name = 'MP1_General_InletFlow';
UPDATE trend_parameters SET parameter_key = 'flowReturn', display_name = 'Mud Return Flow', is_critical = TRUE, sort_order = 12, updated_at = NOW() WHERE tag_name = 'DAS_ReturnFlow_1_RetFlowValue';
UPDATE trend_parameters SET parameter_key = 'pitVolume', display_name = 'Active Pit Volume', is_critical = TRUE, sort_order = 13, updated_at = NOW() WHERE tag_name = 'DAS_GainLoss_MudTankGL_ActiveVolume';
UPDATE trend_parameters SET parameter_key = 'pitGainLoss', display_name = 'Pit Gain / Loss', is_critical = TRUE, sort_order = 14, updated_at = NOW() WHERE tag_name = 'DAS_GainLoss_MudTankGL_GainLoss';
UPDATE trend_parameters SET parameter_key = 'pump1', display_name = 'Pump #1 Speed', is_critical = TRUE, sort_order = 15, default_track = 1, default_slot = 3, updated_at = NOW() WHERE tag_name = 'MP1_General_SpeedFdbk_SPM';
UPDATE trend_parameters SET parameter_key = 'pump2', display_name = 'Pump #2 Speed', is_critical = TRUE, sort_order = 16, updated_at = NOW() WHERE tag_name = 'MP2_General_SpeedFdbk_SPM';
UPDATE trend_parameters SET parameter_key = 'pumpTotal', display_name = 'Total Pump Speed', is_critical = TRUE, sort_order = 18, updated_at = NOW() WHERE tag_name = 'MPS_General_TotSpm';
UPDATE trend_parameters SET parameter_key = 'blockPosition', display_name = 'Block Position', is_critical = TRUE, sort_order = 19, updated_at = NOW() WHERE tag_name = 'DWW_HookPos_ActTopDriveTipPos';
UPDATE trend_parameters SET parameter_key = 'blockSpeed', display_name = 'Top Drive Vertical Speed', is_critical = TRUE, sort_order = 20, updated_at = NOW() WHERE tag_name = 'DWW_HookPos_ActTopDriveVertSpeed';
UPDATE trend_parameters SET parameter_key = 'drumSpeed', display_name = 'Drum Speed', is_critical = TRUE, sort_order = 21, updated_at = NOW() WHERE tag_name = 'DWW_HookPos_ActDrumSpeed';
UPDATE trend_parameters SET parameter_key = 'drivePowerA', display_name = 'Drive A Power', is_critical = TRUE, sort_order = 22, updated_at = NOW() WHERE tag_name = 'DSU1_Data_Drive_Power';
UPDATE trend_parameters SET parameter_key = 'drivePowerB', display_name = 'Drive B Power', is_critical = TRUE, sort_order = 23, updated_at = NOW() WHERE tag_name = 'DSU2_Data_Drive_Power';

INSERT INTO trend_presets (preset_key, label, sort_order, tracks, is_active, updated_at) VALUES
('drilling', 'Drilling', 1, '[["wob", "rop", "torque"], ["rpm", "spp", "flowIn"], ["hookload", "bitDepth", "pump1"]]'::jsonb, TRUE, NOW()),
('tripping', 'Tripping', 2, '[["hookload", "blockPosition", "blockSpeed"], ["wob", "torque", "rpm"], ["spp", "flowIn", "pitVolume"]]'::jsonb, TRUE, NOW()),
('casing', 'Casing', 3, '[["spp", "casingPressure", "flowIn"], ["hookload", "wob", "torque"], ["rpm", "rop", "bitDepth"]]'::jsonb, TRUE, NOW()),
('engines', 'Engines', 4, '[["drivePowerA", "drivePowerB", "drumSpeed"], ["rpm", "torque", "hookload"], ["pump1", "pump2", "pumpTotal"]]'::jsonb, TRUE, NOW())
ON CONFLICT (preset_key) DO NOTHING;
