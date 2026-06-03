ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS academic_domain text NOT NULL DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS academic_subdomain text,
  ADD COLUMN IF NOT EXISTS source_role text NOT NULL DEFAULT 'reference',
  ADD COLUMN IF NOT EXISTS canonical_author text,
  ADD COLUMN IF NOT EXISTS canonical_work text;

ALTER TABLE retrieval_events
  ADD COLUMN IF NOT EXISTS query_domain text,
  ADD COLUMN IF NOT EXISTS domain_confidence double precision,
  ADD COLUMN IF NOT EXISTS query_entities jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS entity_overlap double precision,
  ADD COLUMN IF NOT EXISTS alignment_score double precision,
  ADD COLUMN IF NOT EXISTS answerability_status text,
  ADD COLUMN IF NOT EXISTS abstained boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reranker_used boolean NOT NULL DEFAULT false;

UPDATE documents
SET canonical_author = COALESCE(NULLIF(canonical_author, ''), author),
    canonical_work = COALESCE(NULLIF(canonical_work, ''), title);

UPDATE documents
SET academic_domain = CASE
    WHEN lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%macbeth%'
      OR lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%shakespeare%'
      OR lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%literature%'
      THEN 'literature'
    WHEN lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%linguistic%'
      OR lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%grammar%'
      OR lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%language%'
      OR lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%sociolinguistics%'
      THEN 'linguistics'
    WHEN lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%method%'
      OR lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%research design%'
      OR lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%qualitative%'
      OR lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%quantitative%'
      THEN 'methodology'
    WHEN lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%gender%'
      OR lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%power%'
      OR lower(title || ' ' || discipline || ' ' || COALESCE(metadata::text, '')) LIKE '%society%'
      THEN 'social-science'
    ELSE COALESCE(NULLIF(metadata->>'academic_domain', ''), academic_domain, 'other')
  END,
  academic_subdomain = COALESCE(
    NULLIF(metadata->>'academic_subdomain', ''),
    academic_subdomain
  ),
  source_role = CASE
    WHEN lower(title || ' ' || COALESCE(metadata::text, '')) LIKE '%macbeth%'
      OR lower(title || ' ' || COALESCE(metadata::text, '')) LIKE '%shakespeare%'
      THEN 'primary_text'
    WHEN lower(title || ' ' || COALESCE(metadata::text, '')) LIKE '%criticism%'
      OR lower(title || ' ' || COALESCE(metadata::text, '')) LIKE '%analysis%'
      THEN 'criticism'
    WHEN academic_domain = 'methodology'
      THEN 'methodology'
    ELSE COALESCE(NULLIF(metadata->>'source_role', ''), source_role, 'reference')
  END;

CREATE INDEX IF NOT EXISTS documents_workspace_domain_status_idx
  ON documents (workspace_id, academic_domain, ingestion_status);

CREATE INDEX IF NOT EXISTS documents_workspace_source_role_idx
  ON documents (workspace_id, source_role);

CREATE INDEX IF NOT EXISTS retrieval_events_workspace_domain_created_idx
  ON retrieval_events (workspace_id, query_domain, created_at DESC);
