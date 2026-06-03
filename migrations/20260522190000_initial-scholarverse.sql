CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

DO $$
BEGIN
  CREATE TYPE scholarverse_workspace_role AS ENUM ('owner', 'admin', 'researcher', 'student');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE scholarverse_academic_level AS ENUM ('undergraduate', 'graduate', 'mphil', 'phd', 'faculty');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE scholarverse_document_status AS ENUM ('queued', 'processing', 'ready', 'failed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE scholarverse_message_role AS ENUM ('system', 'user', 'assistant');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION scholarverse_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  display_name text,
  academic_level scholarverse_academic_level NOT NULL DEFAULT 'graduate',
  institution text,
  discipline text,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  focus_area text NOT NULL,
  created_by uuid REFERENCES profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  role scholarverse_workspace_role NOT NULL DEFAULT 'student',
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (workspace_id, profile_id)
);

CREATE TABLE IF NOT EXISTS documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  title text NOT NULL,
  author text NOT NULL,
  source_type text NOT NULL,
  discipline text NOT NULL,
  abstract text,
  language_code text DEFAULT 'en',
  publication_year integer,
  page_count integer NOT NULL DEFAULT 0,
  checksum text UNIQUE,
  storage_bucket text,
  storage_path text,
  ingestion_status scholarverse_document_status NOT NULL DEFAULT 'queued',
  trust_status text NOT NULL DEFAULT 'reviewing',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  uploaded_by uuid REFERENCES profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS document_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  section_path text[] NOT NULL DEFAULT '{}'::text[],
  chapter_title text,
  page_start integer NOT NULL,
  page_end integer NOT NULL,
  token_count integer NOT NULL DEFAULT 0,
  content text NOT NULL,
  source_locator text NOT NULL,
  footnotes jsonb NOT NULL DEFAULT '[]'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_vector tsvector,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (document_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS chunk_embeddings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chunk_id uuid NOT NULL REFERENCES document_chunks (id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  embedding_model text NOT NULL,
  embedding vector NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (chunk_id, embedding_model)
);

CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  title text NOT NULL,
  mode text NOT NULL DEFAULT 'graduate',
  citation_style text NOT NULL DEFAULT 'MLA',
  selected_document_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  role scholarverse_message_role NOT NULL,
  content text NOT NULL,
  structured_sections jsonb NOT NULL DEFAULT '[]'::jsonb,
  model_name text,
  prompt_tokens integer,
  completion_tokens integer,
  latency_ms integer,
  retrieval_context jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS message_citations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  chunk_id uuid NOT NULL REFERENCES document_chunks (id) ON DELETE CASCADE,
  citation_text text NOT NULL,
  page_start integer NOT NULL,
  page_end integer NOT NULL,
  quote text NOT NULL,
  locator text NOT NULL,
  confidence numeric(5,4) NOT NULL DEFAULT 1,
  style_map jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS research_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  document_id uuid REFERENCES documents (id) ON DELETE SET NULL,
  title text NOT NULL,
  body text NOT NULL,
  tags text[] NOT NULL DEFAULT '{}'::text[],
  pinned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS annotations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  document_id uuid REFERENCES documents (id) ON DELETE CASCADE,
  chunk_id uuid REFERENCES document_chunks (id) ON DELETE CASCADE,
  page_number integer,
  selected_text text NOT NULL,
  comment text,
  color text NOT NULL DEFAULT 'amber',
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS ingestion_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES workspaces (id) ON DELETE CASCADE,
  document_id uuid REFERENCES documents (id) ON DELETE CASCADE,
  requested_by uuid REFERENCES profiles (id) ON DELETE SET NULL,
  status scholarverse_document_status NOT NULL DEFAULT 'queued',
  stage text NOT NULL DEFAULT 'queued',
  attempt_count integer NOT NULL DEFAULT 0,
  error_message text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS retrieval_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES conversations (id) ON DELETE CASCADE,
  message_id uuid REFERENCES messages (id) ON DELETE CASCADE,
  query_text text NOT NULL,
  mode text NOT NULL,
  query_embedding_model text,
  rerank_model text,
  hit_count integer NOT NULL DEFAULT 0,
  latency_ms integer,
  top_chunks jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS hallucination_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  reviewer_id uuid REFERENCES profiles (id) ON DELETE SET NULL,
  severity text NOT NULL DEFAULT 'warning',
  finding text NOT NULL,
  resolution_status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'stripe',
  plan_code text NOT NULL,
  status text NOT NULL DEFAULT 'trialing',
  seats integer NOT NULL DEFAULT 1,
  renews_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS citation_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  format text NOT NULL,
  storage_path text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE OR REPLACE FUNCTION scholarverse_update_chunk_search_vector()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.search_vector :=
    setweight(to_tsvector('english', COALESCE(NEW.chapter_title, '')), 'A') ||
    setweight(to_tsvector('english', COALESCE(array_to_string(NEW.section_path, ' '), '')), 'A') ||
    setweight(to_tsvector('english', COALESCE(NEW.content, '')), 'B');
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION scholarverse_is_workspace_member(target_workspace uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM workspace_members
    WHERE workspace_id = target_workspace
      AND profile_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION scholarverse_has_workspace_role(
  target_workspace uuid,
  accepted_roles scholarverse_workspace_role[]
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM workspace_members
    WHERE workspace_id = target_workspace
      AND profile_id = auth.uid()
      AND role = ANY (accepted_roles)
  );
$$;

CREATE OR REPLACE FUNCTION scholarverse_match_chunks(
  query_embedding vector,
  query_text text,
  requested_workspace uuid,
  requested_document_ids uuid[] DEFAULT NULL,
  requested_embedding_model text DEFAULT 'BAAI/bge-m3',
  match_count integer DEFAULT 8
)
RETURNS TABLE (
  chunk_id uuid,
  document_id uuid,
  document_title text,
  section_label text,
  page_start integer,
  page_end integer,
  excerpt text,
  semantic_score double precision,
  lexical_score double precision,
  hybrid_score double precision
)
LANGUAGE sql
STABLE
AS $$
WITH semantic AS (
  SELECT
    dc.id AS chunk_id,
    dc.document_id,
    d.title AS document_title,
    COALESCE(dc.chapter_title, array_to_string(dc.section_path, ' / '), 'Segment') AS section_label,
    dc.page_start,
    dc.page_end,
    dc.content AS excerpt,
    CASE
      WHEN requested_embedding_model = 'nomic-embed-text-v1.5'
        THEN 1 - (ce.embedding::vector(768) <=> query_embedding::vector(768))
      ELSE 1 - (ce.embedding::vector(1024) <=> query_embedding::vector(1024))
    END AS semantic_score
  FROM chunk_embeddings ce
  JOIN document_chunks dc ON dc.id = ce.chunk_id
  JOIN documents d ON d.id = dc.document_id
  WHERE ce.embedding_model = requested_embedding_model
    AND dc.workspace_id = requested_workspace
    AND (requested_document_ids IS NULL OR dc.document_id = ANY (requested_document_ids))
  ORDER BY semantic_score DESC
  LIMIT GREATEST(match_count * 3, 18)
),
lexical AS (
  SELECT
    dc.id AS chunk_id,
    dc.document_id,
    d.title AS document_title,
    COALESCE(dc.chapter_title, array_to_string(dc.section_path, ' / '), 'Segment') AS section_label,
    dc.page_start,
    dc.page_end,
    dc.content AS excerpt,
    ts_rank_cd(
      dc.search_vector,
      websearch_to_tsquery('english', query_text)
    ) AS lexical_score
  FROM document_chunks dc
  JOIN documents d ON d.id = dc.document_id
  WHERE dc.workspace_id = requested_workspace
    AND COALESCE(NULLIF(btrim(query_text), ''), '') <> ''
    AND dc.search_vector @@ websearch_to_tsquery('english', query_text)
    AND (requested_document_ids IS NULL OR dc.document_id = ANY (requested_document_ids))
  ORDER BY lexical_score DESC
  LIMIT GREATEST(match_count * 3, 18)
),
combined AS (
  SELECT
    COALESCE(s.chunk_id, l.chunk_id) AS chunk_id,
    COALESCE(s.document_id, l.document_id) AS document_id,
    COALESCE(s.document_title, l.document_title) AS document_title,
    COALESCE(s.section_label, l.section_label) AS section_label,
    COALESCE(s.page_start, l.page_start) AS page_start,
    COALESCE(s.page_end, l.page_end) AS page_end,
    COALESCE(s.excerpt, l.excerpt) AS excerpt,
    COALESCE(s.semantic_score, 0) AS semantic_score,
    COALESCE(l.lexical_score, 0) AS lexical_score
  FROM semantic s
  FULL OUTER JOIN lexical l USING (chunk_id)
)
SELECT
  chunk_id,
  document_id,
  document_title,
  section_label,
  page_start,
  page_end,
  excerpt,
  semantic_score,
  lexical_score,
  (semantic_score * 0.72) + (lexical_score * 0.28) AS hybrid_score
FROM combined
ORDER BY hybrid_score DESC
LIMIT match_count;
$$;

CREATE INDEX IF NOT EXISTS workspace_members_profile_idx
  ON workspace_members (profile_id);

CREATE INDEX IF NOT EXISTS documents_workspace_status_idx
  ON documents (workspace_id, ingestion_status);

CREATE INDEX IF NOT EXISTS document_chunks_workspace_document_idx
  ON document_chunks (workspace_id, document_id, chunk_index);

CREATE INDEX IF NOT EXISTS document_chunks_search_idx
  ON document_chunks
  USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS chunk_embeddings_bge_m3_hnsw
  ON chunk_embeddings
  USING HNSW ((embedding::vector(1024)) vector_cosine_ops)
  WHERE embedding_model = 'BAAI/bge-m3';

CREATE INDEX IF NOT EXISTS chunk_embeddings_nomic_hnsw
  ON chunk_embeddings
  USING HNSW ((embedding::vector(768)) vector_cosine_ops)
  WHERE embedding_model = 'nomic-embed-text-v1.5';

CREATE INDEX IF NOT EXISTS conversations_workspace_profile_idx
  ON conversations (workspace_id, profile_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS messages_conversation_created_idx
  ON messages (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ingestion_jobs_status_idx
  ON ingestion_jobs (status, created_at DESC);

CREATE INDEX IF NOT EXISTS retrieval_events_workspace_created_idx
  ON retrieval_events (workspace_id, created_at DESC);

CREATE TRIGGER profiles_updated_at
BEFORE UPDATE ON profiles
FOR EACH ROW
EXECUTE FUNCTION scholarverse_set_updated_at();

CREATE TRIGGER workspaces_updated_at
BEFORE UPDATE ON workspaces
FOR EACH ROW
EXECUTE FUNCTION scholarverse_set_updated_at();

CREATE TRIGGER documents_updated_at
BEFORE UPDATE ON documents
FOR EACH ROW
EXECUTE FUNCTION scholarverse_set_updated_at();

CREATE TRIGGER conversations_updated_at
BEFORE UPDATE ON conversations
FOR EACH ROW
EXECUTE FUNCTION scholarverse_set_updated_at();

CREATE TRIGGER research_notes_updated_at
BEFORE UPDATE ON research_notes
FOR EACH ROW
EXECUTE FUNCTION scholarverse_set_updated_at();

CREATE TRIGGER document_chunks_search_vector
BEFORE INSERT OR UPDATE ON document_chunks
FOR EACH ROW
EXECUTE FUNCTION scholarverse_update_chunk_search_vector();

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE chunk_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_citations ENABLE ROW LEVEL SECURITY;
ALTER TABLE research_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE annotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ingestion_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE retrieval_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE hallucination_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE citation_exports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "workspace members can view workspaces"
  ON workspaces FOR SELECT
  USING (scholarverse_is_workspace_member(id));

CREATE POLICY "workspace admins manage workspaces"
  ON workspaces FOR UPDATE
  USING (scholarverse_has_workspace_role(id, ARRAY['owner', 'admin']::scholarverse_workspace_role[]));

CREATE POLICY "workspace members can view membership"
  ON workspace_members FOR SELECT
  USING (scholarverse_is_workspace_member(workspace_id));

CREATE POLICY "workspace admins manage membership"
  ON workspace_members FOR ALL
  USING (scholarverse_has_workspace_role(workspace_id, ARRAY['owner', 'admin']::scholarverse_workspace_role[]))
  WITH CHECK (scholarverse_has_workspace_role(workspace_id, ARRAY['owner', 'admin']::scholarverse_workspace_role[]));

CREATE POLICY "workspace members can view documents"
  ON documents FOR SELECT
  USING (scholarverse_is_workspace_member(workspace_id));

CREATE POLICY "workspace researchers can write documents"
  ON documents FOR ALL
  USING (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin', 'researcher']::scholarverse_workspace_role[]
    )
  )
  WITH CHECK (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin', 'researcher']::scholarverse_workspace_role[]
    )
  );

CREATE POLICY "workspace members can view chunks"
  ON document_chunks FOR SELECT
  USING (scholarverse_is_workspace_member(workspace_id));

CREATE POLICY "workspace researchers can write chunks"
  ON document_chunks FOR ALL
  USING (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin', 'researcher']::scholarverse_workspace_role[]
    )
  )
  WITH CHECK (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin', 'researcher']::scholarverse_workspace_role[]
    )
  );

CREATE POLICY "workspace members can view embeddings"
  ON chunk_embeddings FOR SELECT
  USING (scholarverse_is_workspace_member(workspace_id));

CREATE POLICY "workspace researchers can write embeddings"
  ON chunk_embeddings FOR ALL
  USING (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin', 'researcher']::scholarverse_workspace_role[]
    )
  )
  WITH CHECK (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin', 'researcher']::scholarverse_workspace_role[]
    )
  );

CREATE POLICY "owners see own conversations"
  ON conversations FOR SELECT
  USING (profile_id = auth.uid());

CREATE POLICY "owners manage own conversations"
  ON conversations FOR ALL
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

CREATE POLICY "conversation members see messages"
  ON messages FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM conversations
      WHERE conversations.id = messages.conversation_id
        AND conversations.profile_id = auth.uid()
    )
  );

CREATE POLICY "conversation members write messages"
  ON messages FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM conversations
      WHERE conversations.id = messages.conversation_id
        AND conversations.profile_id = auth.uid()
    )
  );

CREATE POLICY "conversation members see citations"
  ON message_citations FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM messages
      JOIN conversations ON conversations.id = messages.conversation_id
      WHERE messages.id = message_citations.message_id
        AND conversations.profile_id = auth.uid()
    )
  );

CREATE POLICY "workspace members manage notes"
  ON research_notes FOR ALL
  USING (
    scholarverse_is_workspace_member(workspace_id) AND profile_id = auth.uid()
  )
  WITH CHECK (
    scholarverse_is_workspace_member(workspace_id) AND profile_id = auth.uid()
  );

CREATE POLICY "workspace members manage annotations"
  ON annotations FOR ALL
  USING (
    scholarverse_is_workspace_member(workspace_id) AND profile_id = auth.uid()
  )
  WITH CHECK (
    scholarverse_is_workspace_member(workspace_id) AND profile_id = auth.uid()
  );

CREATE POLICY "workspace researchers see ingestion jobs"
  ON ingestion_jobs FOR SELECT
  USING (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin', 'researcher']::scholarverse_workspace_role[]
    )
  );

CREATE POLICY "workspace researchers manage ingestion jobs"
  ON ingestion_jobs FOR ALL
  USING (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin', 'researcher']::scholarverse_workspace_role[]
    )
  )
  WITH CHECK (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin', 'researcher']::scholarverse_workspace_role[]
    )
  );

CREATE POLICY "workspace researchers view retrieval events"
  ON retrieval_events FOR SELECT
  USING (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin', 'researcher']::scholarverse_workspace_role[]
    )
  );

CREATE POLICY "workspace admins manage reports"
  ON hallucination_reports FOR ALL
  USING (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin']::scholarverse_workspace_role[]
    )
  )
  WITH CHECK (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin']::scholarverse_workspace_role[]
    )
  );

CREATE POLICY "workspace admins manage subscriptions"
  ON subscriptions FOR ALL
  USING (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin']::scholarverse_workspace_role[]
    )
  )
  WITH CHECK (
    scholarverse_has_workspace_role(
      workspace_id,
      ARRAY['owner', 'admin']::scholarverse_workspace_role[]
    )
  );

CREATE POLICY "workspace members manage own citation exports"
  ON citation_exports FOR ALL
  USING (
    scholarverse_is_workspace_member(workspace_id) AND profile_id = auth.uid()
  )
  WITH CHECK (
    scholarverse_is_workspace_member(workspace_id) AND profile_id = auth.uid()
  );
