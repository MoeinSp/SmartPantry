-- Phase 8: user preferences kept on the server, the same on every device.
-- Writes carry the version they were based on. A stale write still wins
-- (last-write-wins), and the overwritten values go to the ledger.

CREATE TABLE identity.user_prefs (
    user_id BIGINT PRIMARY KEY REFERENCES identity.users (user_id) ON DELETE CASCADE,
    prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
    version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE identity.pref_changes (
    change_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES identity.users (user_id) ON DELETE CASCADE,
    device VARCHAR(64),
    base_version INTEGER NOT NULL,
    new_version INTEGER NOT NULL,
    conflict BOOLEAN NOT NULL,
    changed JSONB NOT NULL,
    overwritten JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX pref_changes_user_idx ON identity.pref_changes (user_id, change_id DESC);
