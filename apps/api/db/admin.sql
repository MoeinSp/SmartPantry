-- Admin panel: accounts marked is_admin may use /api/admin. Nobody is an admin
-- by default; the first one is set by hand in the database.

ALTER TABLE identity.users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT FALSE;
