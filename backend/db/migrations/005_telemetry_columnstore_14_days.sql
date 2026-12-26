CALL remove_columnstore_policy('tag_data', if_exists => TRUE);

CALL add_columnstore_policy(
    'tag_data',
    after => INTERVAL '14 days',
    if_not_exists => TRUE
);
