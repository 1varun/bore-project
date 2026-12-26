-- Drilling mechanics rotation mapping:
--   ETD_Rotation_* -> Top Drive RPM / Torque
--   HRT_Rotation_* -> Rotary RPM / Torque
--   DRI_DRString_* -> Drill String RPM / Torque
-- Keep the legacy torque/rpm keys because saved presets and the default
-- Trends layout reference them; they now point to the rotary-table channels.
UPDATE trend_parameters
SET default_track = NULL, default_slot = NULL, updated_at = NOW()
WHERE parameter_key IN ('torque', 'rpm');

UPDATE trend_parameters
SET parameter_key = 'drillStringTorque',
    display_name = 'Drill String Torque',
    description = 'Drill String Torque (daN*m)',
    unit = 'daNm',
    is_critical = TRUE,
    default_track = NULL,
    default_slot = NULL,
    updated_at = NOW()
WHERE tag_name = 'DRI_DRString_DRString_ActTorque';

UPDATE trend_parameters
SET parameter_key = 'drillStringRpm',
    display_name = 'Drill String RPM',
    description = 'Drill String Speed (rpm)',
    unit = 'rpm',
    is_critical = TRUE,
    default_track = NULL,
    default_slot = NULL,
    updated_at = NOW()
WHERE tag_name = 'DRI_DRString_DRString_ActSpeed';

UPDATE trend_parameters
SET parameter_key = 'torque',
    display_name = 'Rotary Torque',
    description = 'Rotary table torque actual (daN*m)',
    unit = 'daNm',
    is_critical = TRUE,
    default_track = 3,
    default_slot = 1,
    updated_at = NOW()
WHERE tag_name = 'HRT_Rotation_TorqueAct';

UPDATE trend_parameters
SET parameter_key = 'rpm',
    display_name = 'Rotary RPM',
    description = 'Rotary table speed actual (%)',
    is_critical = TRUE,
    default_track = 3,
    default_slot = 2,
    updated_at = NOW()
WHERE tag_name = 'HRT_Rotation_SpeedAct';

UPDATE trend_parameters
SET parameter_key = 'topDriveRpm',
    display_name = 'Top Drive RPM',
    description = 'Top drive rotation speed (rpm)',
    unit = 'rpm',
    is_critical = TRUE,
    default_track = NULL,
    default_slot = NULL,
    updated_at = NOW()
WHERE tag_name = 'ETD_Rotation_SpeedAct';

UPDATE trend_parameters
SET parameter_key = 'topDriveTorque',
    display_name = 'Top Drive Torque',
    description = 'Top drive rotation torque (daN*m)',
    unit = 'daNm',
    is_critical = TRUE,
    default_track = NULL,
    default_slot = NULL,
    updated_at = NOW()
WHERE tag_name = 'ETD_Rotation_TorqueAct';

UPDATE trend_parameters
SET display_name = 'Block Height',
    description = 'Block height from top drive tip position (mm)',
    is_critical = TRUE,
    updated_at = NOW()
WHERE tag_name = 'DWW_HookPos_ActTopDriveTipPos';

UPDATE trend_parameters
SET display_name = 'Block Speed',
    description = 'Block vertical speed from top drive (mm/s)',
    is_critical = TRUE,
    updated_at = NOW()
WHERE tag_name = 'DWW_HookPos_ActTopDriveVertSpeed';

UPDATE trend_parameters
SET is_critical = FALSE,
    sort_order = 1000,
    default_track = NULL,
    default_slot = NULL,
    updated_at = NOW()
WHERE parameter_key IN ('drumSpeed', 'drivePowerA', 'drivePowerB');

-- Order the critical drilling-mechanics signals together before the hydraulics.
UPDATE trend_parameters
SET sort_order = CASE parameter_key
    WHEN 'bitDepth' THEN 1
    WHEN 'wellDepth' THEN 2
    WHEN 'spp' THEN 3
    WHEN 'casingPressure' THEN 4
    WHEN 'topDriveTorque' THEN 5
    WHEN 'topDriveRpm' THEN 6
    WHEN 'torque' THEN 7
    WHEN 'rpm' THEN 8
    WHEN 'drillStringTorque' THEN 9
    WHEN 'drillStringRpm' THEN 10
    WHEN 'hookload' THEN 11
    WHEN 'wob' THEN 12
    WHEN 'rop' THEN 13
    WHEN 'blockPosition' THEN 14
    WHEN 'blockSpeed' THEN 15
    WHEN 'flowIn' THEN 16
    WHEN 'flowReturn' THEN 17
    WHEN 'pitVolume' THEN 18
    WHEN 'pitGainLoss' THEN 19
    WHEN 'pump1' THEN 20
    WHEN 'pump2' THEN 21
    WHEN 'pumpTotal' THEN 22
END,
    updated_at = NOW()
WHERE parameter_key IN (
    'bitDepth', 'wellDepth', 'spp', 'casingPressure',
    'topDriveTorque', 'topDriveRpm', 'torque', 'rpm',
    'drillStringTorque', 'drillStringRpm', 'hookload', 'wob', 'rop',
    'blockPosition', 'blockSpeed', 'flowIn', 'flowReturn', 'pitVolume',
    'pitGainLoss', 'pump1', 'pump2', 'pumpTotal'
);
