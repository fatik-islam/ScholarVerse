ALTER TABLE conversations
ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE INDEX IF NOT EXISTS conversations_workspace_profile_archived_updated_idx
  ON conversations (workspace_id, profile_id, archived_at, updated_at DESC);
