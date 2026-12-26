ALTER TABLE tag_data SET (timescaledb.enable_columnstore = true);

CALL add_columnstore_policy(
    'tag_data',
    after => INTERVAL '7 days',
    if_not_exists => TRUE
);
