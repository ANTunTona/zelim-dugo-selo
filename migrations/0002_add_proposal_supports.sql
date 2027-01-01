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
