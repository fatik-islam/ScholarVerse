DO $$
DECLARE
  global_workspace_id uuid;
BEGIN
  INSERT INTO profiles (id, display_name, academic_level, discipline)
  SELECT
    users.id,
    split_part(users.email, '@', 1),
    'graduate'::scholarverse_academic_level,
    'Humanities'
  FROM auth.users AS users
  WHERE users.email IS NOT NULL
  ON CONFLICT (id) DO UPDATE
    SET display_name = COALESCE(profiles.display_name, EXCLUDED.display_name),
        discipline = COALESCE(profiles.discipline, EXCLUDED.discipline);

  INSERT INTO workspaces (slug, name, focus_area, created_by)
  VALUES (
    'scholarverse-global-corpus',
    'ScholarVerse Core Corpus',
    'Humanities',
    NULL
  )
  ON CONFLICT (slug) DO UPDATE
    SET name = EXCLUDED.name,
        focus_area = EXCLUDED.focus_area
  RETURNING id INTO global_workspace_id;

  IF global_workspace_id IS NULL THEN
    SELECT id
    INTO global_workspace_id
    FROM workspaces
    WHERE slug = 'scholarverse-global-corpus'
    LIMIT 1;
  END IF;

  INSERT INTO workspace_members (workspace_id, profile_id, role)
  SELECT
    global_workspace_id,
    profiles.id,
    CASE
      WHEN lower(users.email) = 'syedfatikislamm@gmail.com'
        THEN 'admin'::scholarverse_workspace_role
      ELSE 'student'::scholarverse_workspace_role
    END
  FROM profiles
  JOIN auth.users AS users
    ON users.id = profiles.id
  ON CONFLICT (workspace_id, profile_id) DO NOTHING;

  UPDATE workspace_members AS members
  SET role = 'admin'::scholarverse_workspace_role
  FROM auth.users AS users
  WHERE members.profile_id = users.id
    AND members.workspace_id = global_workspace_id
    AND lower(users.email) = 'syedfatikislamm@gmail.com';

  UPDATE documents
  SET workspace_id = global_workspace_id
  WHERE workspace_id IS DISTINCT FROM global_workspace_id;

  UPDATE document_chunks
  SET workspace_id = global_workspace_id
  WHERE workspace_id IS DISTINCT FROM global_workspace_id;

  UPDATE chunk_embeddings
  SET workspace_id = global_workspace_id
  WHERE workspace_id IS DISTINCT FROM global_workspace_id;

  UPDATE conversations
  SET workspace_id = global_workspace_id,
      selected_document_ids = '{}'::uuid[]
  WHERE workspace_id IS DISTINCT FROM global_workspace_id;

  UPDATE research_notes
  SET workspace_id = global_workspace_id
  WHERE workspace_id IS DISTINCT FROM global_workspace_id;

  UPDATE annotations
  SET workspace_id = global_workspace_id
  WHERE workspace_id IS DISTINCT FROM global_workspace_id;

  UPDATE ingestion_jobs
  SET workspace_id = global_workspace_id
  WHERE workspace_id IS DISTINCT FROM global_workspace_id;

  UPDATE retrieval_events
  SET workspace_id = global_workspace_id
  WHERE workspace_id IS DISTINCT FROM global_workspace_id;

  UPDATE hallucination_reports
  SET workspace_id = global_workspace_id
  WHERE workspace_id IS DISTINCT FROM global_workspace_id;

  UPDATE subscriptions
  SET workspace_id = global_workspace_id
  WHERE workspace_id IS DISTINCT FROM global_workspace_id;

  UPDATE citation_exports
  SET workspace_id = global_workspace_id
  WHERE workspace_id IS DISTINCT FROM global_workspace_id;
END $$;
