ALTER TABLE app_users ADD COLUMN IF NOT EXISTS user_id TEXT;

UPDATE app_users
SET user_id = email
WHERE user_id IS NULL;

ALTER TABLE app_users ALTER COLUMN user_id SET NOT NULL;
DROP INDEX IF EXISTS app_users_email_lower_idx;
ALTER TABLE app_users DROP COLUMN IF EXISTS email;
ALTER TABLE app_users DROP COLUMN IF EXISTS title;
ALTER TABLE app_users DROP COLUMN IF EXISTS phone;

CREATE UNIQUE INDEX IF NOT EXISTS app_users_user_id_lower_idx
    ON app_users (LOWER(user_id));
