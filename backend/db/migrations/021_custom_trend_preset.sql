-- Fifth editable trend preset seeded from the default track layout.
INSERT INTO trend_presets (preset_key, label, sort_order, tracks, is_active, updated_at)
VALUES (
    'custom',
    'Custom',
    5,
    '[["spp","flowIn","pump1"],["hookload","wob","bitDepth"],["torque","rpm","rop"]]'::jsonb,
    TRUE,
    NOW()
)
ON CONFLICT (preset_key) DO NOTHING;
