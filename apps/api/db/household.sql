-- Phase 8: households. A user belongs to at most one household; the owner
-- invites others with a short code (or a link that carries it). Guests are
-- read-only members.

CREATE SCHEMA IF NOT EXISTS household;

CREATE TABLE household.households (
    household_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    created_by BIGINT NOT NULL REFERENCES identity.users (user_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE household.members (
    household_id BIGINT NOT NULL REFERENCES household.households (household_id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES identity.users (user_id) ON DELETE CASCADE,
    role VARCHAR(8) NOT NULL CHECK (role IN ('owner', 'member', 'guest')),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (household_id, user_id),
    UNIQUE (user_id)
);

-- Exactly one owner per household.
CREATE UNIQUE INDEX members_one_owner_idx ON household.members (household_id) WHERE role = 'owner';

CREATE TABLE household.invites (
    invite_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    household_id BIGINT NOT NULL REFERENCES household.households (household_id) ON DELETE CASCADE,
    code VARCHAR(16) NOT NULL UNIQUE,
    role VARCHAR(8) NOT NULL CHECK (role IN ('member', 'guest')),
    created_by BIGINT NOT NULL REFERENCES identity.users (user_id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    max_uses INTEGER NOT NULL DEFAULT 1 CHECK (max_uses BETWEEN 1 AND 20),
    uses INTEGER NOT NULL DEFAULT 0 CHECK (uses >= 0),
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (uses <= max_uses)
);

CREATE INDEX invites_household_idx ON household.invites (household_id);
