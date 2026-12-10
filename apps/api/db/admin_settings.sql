-- Settings the admin panel can change without a redeploy (the assistant's
-- model connection). Plain key/value text; the panel never returns secrets whole.

CREATE SCHEMA IF NOT EXISTS admin;

CREATE TABLE admin.settings (
    key VARCHAR(64) PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
