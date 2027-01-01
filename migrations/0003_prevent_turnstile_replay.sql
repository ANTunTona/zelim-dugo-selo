-- Siteverify's replay detection may be eventually consistent. Claim each
-- successful token hash once on our own database before accepting an action.
CREATE TABLE IF NOT EXISTS turnstile_redemptions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_turnstile_expiry ON turnstile_redemptions(expires_at);
