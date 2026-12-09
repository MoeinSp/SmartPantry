-- Sign-in with a mobile number and a one-time SMS code, next to email + password.
-- An account has an email, a phone, or both. Only a SHA-256 of each code is
-- kept, with an expiry and a count of wrong guesses.

ALTER TABLE identity.users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE identity.users ADD COLUMN phone VARCHAR(16) UNIQUE;
ALTER TABLE identity.users
    ADD CONSTRAINT users_email_or_phone CHECK (email IS NOT NULL OR phone IS NOT NULL);

CREATE TABLE identity.phone_codes (
    phone VARCHAR(16) PRIMARY KEY,
    code_hash CHAR(64) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts INT NOT NULL DEFAULT 0
);
