CREATE TABLE IF NOT EXISTS rate_limit_counters (
  scope text NOT NULL,
  subject_hash text NOT NULL,
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (scope, subject_hash)
);

ALTER TABLE rate_limit_counters ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION scholarverse_consume_rate_limit(
  requested_scope text,
  requested_subject_hash text,
  requested_limit integer,
  requested_window_seconds integer
)
RETURNS TABLE (allowed boolean, remaining integer, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  now_at timestamptz := timezone('utc', now());
  current_count integer;
  current_window timestamptz;
BEGIN
  IF requested_limit < 1 OR requested_window_seconds < 1
    OR length(requested_scope) > 80 OR length(requested_subject_hash) > 128 THEN
    RAISE EXCEPTION 'Invalid rate limit request';
  END IF;

  INSERT INTO rate_limit_counters AS counters (
    scope,
    subject_hash,
    window_started_at,
    request_count,
    updated_at
  )
  VALUES (requested_scope, requested_subject_hash, now_at, 1, now_at)
  ON CONFLICT (scope, subject_hash) DO UPDATE
  SET request_count = CASE
        WHEN counters.window_started_at <= now_at - make_interval(secs => requested_window_seconds)
          THEN 1
        ELSE counters.request_count + 1
      END,
      window_started_at = CASE
        WHEN counters.window_started_at <= now_at - make_interval(secs => requested_window_seconds)
          THEN now_at
        ELSE counters.window_started_at
      END,
      updated_at = now_at
  RETURNING request_count, window_started_at
  INTO current_count, current_window;

  RETURN QUERY SELECT
    current_count <= requested_limit,
    GREATEST(requested_limit - current_count, 0),
    CASE
      WHEN current_count <= requested_limit THEN 0
      ELSE GREATEST(
        1,
        CEIL(EXTRACT(EPOCH FROM (
          current_window + make_interval(secs => requested_window_seconds) - now_at
        )))::integer
      )
    END;
END;
$$;

CREATE OR REPLACE FUNCTION scholarverse_search_chunks(
  requested_workspace uuid,
  requested_document_ids uuid[] DEFAULT NULL,
  requested_domains text[] DEFAULT NULL,
  query_text text DEFAULT '',
  query_embedding vector DEFAULT NULL,
  requested_embedding_model text DEFAULT 'BAAI/bge-m3',
  match_count integer DEFAULT 80
)
RETURNS TABLE (
  id uuid,
  document_id uuid,
  chunk_index integer,
  chapter_title text,
  content text,
  metadata jsonb,
  page_end integer,
  page_start integer,
  section_path text[],
  source_locator text,
  lexical_score double precision,
  vector_score double precision
)
LANGUAGE sql
STABLE
AS $$
  WITH lexical AS (
    SELECT
      dc.id,
      ts_rank_cd(dc.search_vector, websearch_to_tsquery('english', query_text))::double precision AS score
    FROM document_chunks dc
    JOIN documents d ON d.id = dc.document_id
    WHERE dc.workspace_id = requested_workspace
      AND d.ingestion_status = 'ready'
      AND (requested_document_ids IS NULL OR dc.document_id = ANY(requested_document_ids))
      AND (requested_domains IS NULL OR d.academic_domain = ANY(requested_domains))
      AND NULLIF(btrim(query_text), '') IS NOT NULL
      AND dc.search_vector @@ websearch_to_tsquery('english', query_text)
    ORDER BY score DESC
    LIMIT LEAST(GREATEST(match_count, 1), 200)
  ),
  semantic AS (
    SELECT
      dc.id,
      ((1 - (ce.embedding <=> query_embedding)) / 2)::double precision AS score
    FROM chunk_embeddings ce
    JOIN document_chunks dc ON dc.id = ce.chunk_id
    JOIN documents d ON d.id = dc.document_id
    WHERE query_embedding IS NOT NULL
      AND ce.embedding_model = requested_embedding_model
      AND vector_dims(ce.embedding) = vector_dims(query_embedding)
      AND dc.workspace_id = requested_workspace
      AND d.ingestion_status = 'ready'
      AND (requested_document_ids IS NULL OR dc.document_id = ANY(requested_document_ids))
      AND (requested_domains IS NULL OR d.academic_domain = ANY(requested_domains))
    ORDER BY ce.embedding <=> query_embedding
    LIMIT LEAST(GREATEST(match_count, 1), 200)
  ),
  candidates AS (
    SELECT lexical.id FROM lexical
    UNION
    SELECT semantic.id FROM semantic
  )
  SELECT
    dc.id,
    dc.document_id,
    dc.chunk_index,
    dc.chapter_title,
    dc.content,
    dc.metadata,
    dc.page_end,
    dc.page_start,
    dc.section_path,
    dc.source_locator,
    COALESCE(lexical.score, 0),
    COALESCE(semantic.score, 0)
  FROM candidates
  JOIN document_chunks dc ON dc.id = candidates.id
  LEFT JOIN lexical ON lexical.id = dc.id
  LEFT JOIN semantic ON semantic.id = dc.id
  ORDER BY GREATEST(COALESCE(lexical.score, 0), COALESCE(semantic.score, 0)) DESC
  LIMIT LEAST(GREATEST(match_count, 1), 200);
$$;

CREATE OR REPLACE FUNCTION scholarverse_commit_ingestion(
  requested_document_id uuid,
  requested_ingestion_job_id uuid,
  requested_workspace_id uuid,
  requested_chunks jsonb,
  requested_metadata jsonb,
  requested_citations jsonb,
  requested_page_count integer,
  requested_embedding_model text
)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  chunk jsonb;
  chunk_id uuid;
  first_chunk jsonb;
  existing_metadata jsonb;
  inserted_count integer := 0;
  embedding_count integer := 0;
BEGIN
  SELECT d.metadata
  INTO existing_metadata
  FROM documents d
  WHERE d.id = requested_document_id
    AND d.workspace_id = requested_workspace_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document does not belong to the requested workspace';
  END IF;

  PERFORM 1
  FROM ingestion_jobs j
  WHERE j.id = requested_ingestion_job_id
    AND j.document_id = requested_document_id
    AND j.workspace_id = requested_workspace_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ingestion job does not belong to the document and workspace';
  END IF;

  IF jsonb_typeof(requested_chunks) <> 'array' OR jsonb_array_length(requested_chunks) > 10000 THEN
    RAISE EXCEPTION 'Invalid chunk collection';
  END IF;

  first_chunk := requested_chunks->0;
  DELETE FROM document_chunks WHERE document_id = requested_document_id;

  FOR chunk IN SELECT value FROM jsonb_array_elements(requested_chunks)
  LOOP
    INSERT INTO document_chunks (
      chapter_title,
      chunk_index,
      content,
      document_id,
      footnotes,
      metadata,
      page_end,
      page_start,
      section_path,
      source_locator,
      token_count,
      workspace_id
    ) VALUES (
      NULLIF(chunk->>'chapter_title', ''),
      (chunk->>'chunk_index')::integer,
      chunk->>'content',
      requested_document_id,
      COALESCE(chunk->'footnotes', '[]'::jsonb),
      COALESCE(chunk->'metadata', '{}'::jsonb),
      (chunk->>'page_end')::integer,
      (chunk->>'page_start')::integer,
      ARRAY(SELECT jsonb_array_elements_text(COALESCE(chunk->'section_path', '[]'::jsonb))),
      chunk->>'source_locator',
      (chunk->>'token_count')::integer,
      requested_workspace_id
    ) RETURNING document_chunks.id INTO chunk_id;

    inserted_count := inserted_count + 1;

    IF NULLIF(chunk->>'embedding', '') IS NOT NULL THEN
      INSERT INTO chunk_embeddings (chunk_id, embedding, embedding_model, workspace_id)
      VALUES (
        chunk_id,
        (chunk->>'embedding')::vector,
        requested_embedding_model,
        requested_workspace_id
      );
      embedding_count := embedding_count + 1;
    END IF;
  END LOOP;

  UPDATE documents
  SET academic_domain = COALESCE(NULLIF(requested_metadata->>'academic_domain', ''), 'other'),
      academic_subdomain = NULLIF(requested_metadata->>'academic_subdomain', ''),
      abstract = NULLIF(requested_metadata->>'abstract_excerpt', ''),
      canonical_author = NULLIF(requested_metadata->>'canonical_author', ''),
      canonical_work = NULLIF(requested_metadata->>'canonical_work', ''),
      ingestion_status = 'ready',
      metadata = COALESCE(existing_metadata, '{}'::jsonb)
        || requested_metadata
        || jsonb_build_object(
          'citation_candidates', COALESCE(requested_citations, '[]'::jsonb),
          'preview_page_end', COALESCE((first_chunk->>'page_end')::integer, 1),
          'preview_page_start', COALESCE((first_chunk->>'page_start')::integer, 1),
          'preview_quote', left(COALESCE(first_chunk->>'content', ''), 280),
          'preview_section', COALESCE(
            NULLIF(first_chunk->>'chapter_title', ''),
            array_to_string(ARRAY(
              SELECT jsonb_array_elements_text(COALESCE(first_chunk->'section_path', '[]'::jsonb))
            ), ' / '),
            'Indexed segment'
          )
        ),
      page_count = GREATEST(requested_page_count, 0),
      source_role = COALESCE(NULLIF(requested_metadata->>'source_role', ''), 'reference'),
      trust_status = COALESCE(NULLIF(requested_metadata->>'trust_status', ''), 'reviewing')
  WHERE id = requested_document_id;

  UPDATE ingestion_jobs
  SET error_message = NULL,
      finished_at = timezone('utc', now()),
      stage = 'completed',
      status = 'ready'
  WHERE id = requested_ingestion_job_id;

  RETURN jsonb_build_object(
    'chunks_persisted', inserted_count,
    'embeddings_persisted', embedding_count
  );
END;
$$;

CREATE INDEX IF NOT EXISTS rate_limit_counters_updated_idx
  ON rate_limit_counters (updated_at);

CREATE INDEX IF NOT EXISTS document_chunks_workspace_document_idx
  ON document_chunks (workspace_id, document_id, chunk_index);

REVOKE ALL ON TABLE rate_limit_counters FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION scholarverse_consume_rate_limit(text, text, integer, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION scholarverse_search_chunks(uuid, uuid[], text[], text, vector, text, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION scholarverse_commit_ingestion(uuid, uuid, uuid, jsonb, jsonb, jsonb, integer, text)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION scholarverse_consume_rate_limit(text, text, integer, integer)
  TO project_admin;
GRANT EXECUTE ON FUNCTION scholarverse_search_chunks(uuid, uuid[], text[], text, vector, text, integer)
  TO project_admin;
GRANT EXECUTE ON FUNCTION scholarverse_commit_ingestion(uuid, uuid, uuid, jsonb, jsonb, jsonb, integer, text)
  TO project_admin;
