CREATE TABLE IF NOT EXISTS proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  support_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  moderated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_proposals_status
ON proposals(status);

CREATE INDEX IF NOT EXISTS idx_proposals_created_at
ON proposals(created_at);

CREATE INDEX IF NOT EXISTS idx_proposals_category
ON proposals(category);
-- Existing support_count values remain unchanged. New votes are deduplicated.
CREATE TABLE IF NOT EXISTS proposal_supports (
  proposal_id INTEGER NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  voter_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (proposal_id, voter_hash)
);

-- Inserting a unique vote and updating its visible counter is one atomic
-- SQLite statement. Repeated/concurrent INSERT OR IGNORE cannot add votes.
CREATE TRIGGER IF NOT EXISTS count_proposal_support
AFTER INSERT ON proposal_supports
BEGIN
  UPDATE proposals
  SET support_count = support_count + 1
  WHERE id = NEW.proposal_id;
END;
-- Siteverify's replay detection may be eventually consistent. Claim each
-- successful token hash once on our own database before accepting an action.
CREATE TABLE IF NOT EXISTS turnstile_redemptions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_turnstile_expiry ON turnstile_redemptions(expires_at);
