import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRigTags, sampleForResolution } from './rigTags.js';

test('resolves the workbook tag names used by the dashboard', () => {
  const resolved = resolveRigTags([
    { tag_name: 'HRT_Rotation_TorqueAct', description: 'Torque actual (DaN*m)', unit: 'daNm', logging_tier: 2, type: 'ToHMI' },
    { tag_name: 'HRT_Rotation_SpeedAct', description: 'Speed actual (%)', unit: '%', logging_tier: 2, type: 'ToHMI' },
    { tag_name: 'ETD_Rotation_TorqueAct', description: 'Rotation - Torque Act', unit: '', logging_tier: 2, type: 'ToHMI' },
    { tag_name: 'ETD_Rotation_SpeedAct', description: 'Rotation - Speed Act', unit: '', logging_tier: 2, type: 'ToHMI' },
    { tag_name: 'DRI_SPP_ActPressure', description: 'S.P.P. (Bar)', unit: 'Bar', logging_tier: 1, type: 'ToHMI' },
    { tag_name: 'DRI_Tracking_ActualBitDepth', description: 'Bit Depth (m)', unit: 'm', logging_tier: 1, type: 'ToHMI' },
    { tag_name: 'DRI_DRString_DRString_ActTorque', description: 'Drill String Torque (daN*m)', unit: 'daNm', logging_tier: 1, type: 'ToHMI' },
    { tag_name: 'DAS_GainLoss_MudTankGL_ActiveVolume', description: 'Summ of the volume of all active mud tank (m^3)', unit: 'm3', logging_tier: 2, type: 'ToHMI' },
  ]);
  assert.equal(resolved.spp.tagName, 'DRI_SPP_ActPressure');
  assert.equal(resolved.bitDepth.tagName, 'DRI_Tracking_ActualBitDepth');
  assert.equal(resolved.torque.tagName, 'HRT_Rotation_TorqueAct');
  assert.equal(resolved.rpm.tagName, 'HRT_Rotation_SpeedAct');
  assert.equal(resolved.drillStringTorque.tagName, 'DRI_DRString_DRString_ActTorque');
  assert.equal(resolved.drillStringRpm.tagName, 'DRI_DRString_DRString_ActSpeed');
  assert.equal(resolved.topDriveTorque.tagName, 'ETD_Rotation_TorqueAct');
  assert.equal(resolved.topDriveRpm.tagName, 'ETD_Rotation_SpeedAct');
  assert.equal(resolved.topDriveTorque.unit, 'daN·m');
  assert.equal(resolved.topDriveRpm.unit, 'rpm');
  assert.equal(resolved.torque.unit, 'daN·m');
  assert.equal(resolved.pitVolume.tagName, 'DAS_GainLoss_MudTankGL_ActiveVolume');
  assert.equal(resolved.pitVolume.unit, 'm³');
  assert.equal(resolved.wob.available, false);
});

test('falls back to description matching for a differently named telemetry tag', () => {
  const resolved = resolveRigTags([
    { tag_name: 'CUSTOM_SPP', description: 'Standpipe Pressure', unit: 'psi', logging_tier: 1, type: 'ToHMI' },
    { tag_name: 'SPP_SETUP', description: 'Standpipe Pressure alarm setting', unit: 'psi', logging_tier: 3, type: 'SETUP' },
  ]);
  assert.equal(resolved.spp.tagName, 'CUSTOM_SPP');
  assert.equal(resolved.spp.available, true);
});

test('keeps canonical candidate names when no tags are configured', () => {
  const resolved = resolveRigTags([]);
  assert.equal(resolved.spp.tagName, 'DRI_SPP_ActPressure');
  assert.equal(resolved.spp.available, false);
  assert.equal(resolved.flowIn.tagName, 'MUD_FLOW_IN_TOTAL');
  assert.equal(resolved.torque.tagName, 'HRT_Rotation_TorqueAct');
  assert.equal(resolved.rpm.tagName, 'HRT_Rotation_SpeedAct');
  assert.equal(resolved.drillStringTorque.tagName, 'DRI_DRString_DRString_ActTorque');
});

test('does not let the ROP fallback match a prop-valve description', () => {
  const resolved = resolveRigTags([
    { tag_name: 'CWK_CARRIER_AP_Y51', description: 'Horizontal cylinder n° 1 enable amplificator prop. valve', unit: '', logging_tier: 1, type: 'ToHMI' },
    { tag_name: 'DRI_ROP', description: 'Actual rate of penetration smooth (m/h)', unit: 'm/h', logging_tier: 1, type: 'ToHMI' },
  ]);
  assert.equal(resolved.rop.tagName, 'DRI_ROP');
  assert.equal(resolved.rop.available, true);
});

test('resolves current non-Diag candidate names first', () => {
  const resolved = resolveRigTags([
    { tag_name: 'DRI_Casing_ActPressure', description: 'Casing Pressure (bar)', unit: 'Bar', logging_tier: 2, type: 'ToHMI' },
    { tag_name: 'DWW_HookPos_ActTopDriveTipPos', description: 'Block Position (mm)', unit: 'mm', logging_tier: 1, type: 'ToHMI' },
    { tag_name: 'DWW_HookPos_ActTopDriveVertSpeed', description: 'Actual top drive vertical speed (mm/sec)', unit: 'mm/s', logging_tier: 1, type: 'ToHMI' },
  ]);
  assert.equal(resolved.casingPressure.tagName, 'DRI_Casing_ActPressure');
  assert.equal(resolved.blockPosition.tagName, 'DWW_HookPos_ActTopDriveTipPos');
  assert.equal(resolved.blockPosition.def.label, 'Block Height');
  assert.equal(resolved.blockSpeed.def.label, 'Block Speed');
  assert.equal(resolved.drivePowerA, undefined);
  assert.equal(resolved.drivePowerB, undefined);
  assert.equal(resolved.drumSpeed, undefined);
});


test('sums Mud Flow In live samples from all three mud pumps', () => {
  const resolved = resolveRigTags([
    { tag_name: 'MP1_General_InletFlow', description: 'Mud Pump inlet flow', unit: 'lt/min', logging_tier: 2 },
    { tag_name: 'MP2_General_InletFlow', description: 'Mud Pump inlet flow', unit: 'lt/min', logging_tier: 2 },
    { tag_name: 'MP3_General_InletFlow', description: 'Mud Pump inlet flow', unit: 'lt/min', logging_tier: 2 },
  ]);
  const sample = sampleForResolution(resolved.flowIn, {
    MP1_General_InletFlow: { value: 316.7, observedAt: '2026-12-19T11:27:02Z', tier: 2, quality: 192 },
    MP2_General_InletFlow: { value: 0, observedAt: '2026-12-19T11:23:23Z', tier: 2, quality: 192 },
    MP3_General_InletFlow: { value: 42.5, observedAt: '2026-12-19T11:27:01Z', tier: 2, quality: 192 },
  });
  assert.equal(Math.round(sample.value * 10) / 10, 359.2);
  assert.equal(resolved.flowIn.tagName, 'MUD_FLOW_IN_TOTAL');
});
