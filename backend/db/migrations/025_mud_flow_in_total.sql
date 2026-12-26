-- Mud Flow In is the sum of the three mud-pump inlet-flow channels.
-- The API derives MUD_FLOW_IN_TOTAL from MP1/MP2/MP3 historical series;
-- the frontend derives the same sum for live readings.
UPDATE trend_parameters
SET tag_name = 'MUD_FLOW_IN_TOTAL',
    description = 'Sum of MP1, MP2 and MP3 mud pump inlet flow',
    unit = 'lt/min',
    updated_at = NOW()
WHERE parameter_key = 'flowIn';
