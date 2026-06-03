import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

import { createClient } from "@insforge/sdk";

const WORKSPACE_SLUG = "scholarverse-global-corpus";
const STORAGE_BUCKET = "scholarverse-documents";
const DEFAULT_DISCIPLINE = "Linguistics";
const ALLOWED_EXTENSIONS = new Set([".pdf", ".docx", ".epub", ".txt"]);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv) {
  const parsed = {
    manifest: null,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];

    if (value === "--manifest") {
      parsed.manifest = argv[index + 1] ?? null;
      index += 1;
      continue;
    }
  }

  if (!parsed.manifest) {
    fail(
      "Usage: node scripts/import-global-corpus.mjs --manifest /absolute/path/to/manifest.json",
    );
  }

  return parsed;
}

function loadProjectConfig() {
  const configPath = path.resolve(process.cwd(), "../.insforge/project.json");

  if (!existsSync(configPath)) {
    fail(`Missing InsForge project config at ${configPath}`);
  }

  return JSON.parse(readFileSync(configPath, "utf-8"));
}

function createAdminClient(projectConfig) {
  return createClient({
    anonKey: process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY || undefined,
    baseUrl: process.env.NEXT_PUBLIC_INSFORGE_URL || projectConfig.oss_host,
    headers: {
      "x-api-key": process.env.INSFORGE_API_KEY || projectConfig.api_key,
    },
    isServerMode: true,
  });
}

function sanitizeFileName(fileName) {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, "-");
}

function inferSourceType(filePath) {
  const extension = path.extname(filePath).toLowerCase();

  if (extension === ".docx") {
    return "DOCX";
  }

  if (extension === ".epub") {
    return "EPUB";
  }

  if (extension === ".txt") {
    return "TXT";
  }

  return "PDF";
}

function readManifest(manifestPath) {
  const absolutePath = path.resolve(manifestPath);

  if (!existsSync(absolutePath)) {
    fail(`Manifest not found: ${absolutePath}`);
  }

  const payload = JSON.parse(readFileSync(absolutePath, "utf-8"));

  if (!Array.isArray(payload) || payload.length === 0) {
    fail("Manifest must be a non-empty JSON array.");
  }

  return payload.map((entry, index) => {
    if (!entry || typeof entry !== "object") {
      fail(`Manifest entry ${index + 1} is not an object.`);
    }

    const filePath = String(entry.path || "").trim();
    const title = String(entry.title || "").trim();
    const author = String(entry.author || "").trim();
    const sourceType = String(entry.sourceType || inferSourceType(filePath)).trim();
    const citationStyle = String(entry.citationStyle || "MLA").trim();
    const discipline = String(entry.discipline || DEFAULT_DISCIPLINE).trim();
    const academicDomain = String(entry.academicDomain || "").trim() || null;
    const academicSubdomain = String(entry.academicSubdomain || "").trim() || null;
    const canonicalAuthor = String(entry.canonicalAuthor || author).trim() || author;
    const canonicalWork = String(entry.canonicalWork || title).trim() || title;
    const sourceRole = String(entry.sourceRole || "").trim() || null;
    const trustStatus = String(entry.trustStatus || "verified").trim();
    const absoluteFilePath = path.resolve(filePath);
    const extension = path.extname(absoluteFilePath).toLowerCase();

    if (!filePath || !title || !author) {
      fail(`Manifest entry ${index + 1} must include path, title, and author.`);
    }

    if (!ALLOWED_EXTENSIONS.has(extension)) {
      fail(`Unsupported file type for ${absoluteFilePath}`);
    }

    if (!existsSync(absoluteFilePath)) {
      fail(`Source file not found: ${absoluteFilePath}`);
    }

    return {
      absoluteFilePath,
      author,
      academicDomain,
      academicSubdomain,
      canonicalAuthor,
      canonicalWork,
      citationStyle,
      discipline,
      sourceType,
      sourceRole,
      title,
      trustStatus,
    };
  });
}

function chunkArray(values, size) {
  const output = [];

  for (let index = 0; index < values.length; index += size) {
    output.push(values.slice(index, index + size));
  }

  return output;
}

function runExtractor(entry, workspaceId, documentId, ingestionJobId) {
  const scriptPath = path.resolve(process.cwd(), "scripts/extract-ingestion.py");
  const venvPython = path.resolve(process.cwd(), "../.venv-scholarverse-ingestion/bin/python");
  const pythonBinary = existsSync(venvPython) ? venvPython : "python3";
  const args = [
    scriptPath,
    "--file",
    entry.absoluteFilePath,
    "--title",
    entry.title,
    "--author",
    entry.author,
    "--source-type",
    entry.sourceType,
    "--citation-style",
    entry.citationStyle,
    "--discipline",
    entry.discipline,
    "--academic-domain",
    entry.academicDomain ?? "",
    "--academic-subdomain",
    entry.academicSubdomain ?? "",
    "--canonical-author",
    entry.canonicalAuthor,
    "--canonical-work",
    entry.canonicalWork,
    "--document-id",
    documentId,
    "--ingestion-job-id",
    ingestionJobId,
    "--source-role",
    entry.sourceRole ?? "",
    "--workspace-id",
    workspaceId,
    "--trust-status",
    entry.trustStatus,
  ];
  const run = spawnSync(pythonBinary, args, {
    encoding: "utf-8",
    maxBuffer: 1024 * 1024 * 32,
  });

  if (run.status !== 0) {
    throw new Error(run.stderr || run.stdout || "Ingestion extractor failed.");
  }

  return JSON.parse(run.stdout);
}

function buildPreviewMetadata(result, existingMetadata = {}) {
  const firstChunk = result.chunks[0];

  return {
    ...existingMetadata,
    academic_domain: result.metadata?.academic_domain ?? existingMetadata.academic_domain,
    academic_subdomain:
      result.metadata?.academic_subdomain ?? existingMetadata.academic_subdomain,
    abstract_excerpt: result.metadata?.abstract_excerpt ?? "",
    author: result.metadata?.author ?? undefined,
    canonical_author: result.metadata?.canonical_author ?? existingMetadata.canonical_author,
    canonical_work: result.metadata?.canonical_work ?? existingMetadata.canonical_work,
    citation_candidates: result.citations ?? [],
    citation_style: existingMetadata.citation_style ?? "MLA",
    discipline: result.metadata?.discipline ?? undefined,
    entities: result.metadata?.entities ?? [],
    keywords: result.metadata?.keywords ?? [],
    preview_page_end: firstChunk?.page_end ?? 1,
    preview_page_start: firstChunk?.page_start ?? 1,
    preview_quote: firstChunk?.content?.slice(0, 280) ?? "",
    preview_section:
      firstChunk?.chapter_title ??
      firstChunk?.section_path?.join(" / ") ??
      "Indexed segment",
    source_role: result.metadata?.source_role ?? existingMetadata.source_role,
    source_type: result.metadata?.source_type ?? undefined,
    title: result.metadata?.title ?? undefined,
    trust_status: result.metadata?.trust_status ?? existingMetadata.trust_status,
  };
}

async function resolveWorkspaceContext(admin) {
  const workspace = await admin.database
    .from("workspaces")
    .select("id, slug, name")
    .eq("slug", WORKSPACE_SLUG)
    .maybeSingle();

  const resolvedWorkspace =
    !workspace.error && workspace.data
      ? workspace.data
      : (
          await admin.database
            .from("workspaces")
            .select("id, slug, name")
            .eq("name", "ScholarVerse Core Corpus")
            .maybeSingle()
        ).data;

  if (!resolvedWorkspace?.id) {
    throw new Error("Global ScholarVerse workspace was not found.");
  }

  const adminMember = await admin.database
    .from("workspace_members")
    .select("profile_id, role")
    .eq("workspace_id", resolvedWorkspace.id)
    .in("role", ["owner", "admin"])
    .order("role", { ascending: true })
    .limit(1)
    .single();

  if (adminMember.error || !adminMember.data?.profile_id) {
    throw new Error("No admin member was found for the global corpus.");
  }

  return {
    profileId: adminMember.data.profile_id,
    workspaceId: resolvedWorkspace.id,
  };
}

async function insertChunks(admin, workspaceId, documentId, chunks) {
  const inserted = [];

  for (const batch of chunkArray(chunks, 100)) {
    const response = await admin.database
      .from("document_chunks")
      .insert(
        batch.map((chunk) => ({
          chapter_title: chunk.chapter_title ?? null,
          chunk_index: chunk.chunk_index,
          content: chunk.content,
          document_id: documentId,
          footnotes: chunk.footnotes ?? [],
          metadata: chunk.metadata ?? {},
          page_end: chunk.page_end,
          page_start: chunk.page_start,
          section_path: chunk.section_path ?? [],
          source_locator: chunk.source_locator,
          token_count: chunk.token_count ?? 0,
          workspace_id: workspaceId,
        })),
      )
      .select("id");

    if (response.error) {
      throw new Error(`Chunk insert failed: ${response.error.message}`);
    }

    inserted.push(...(response.data ?? []));
  }

  return inserted.length;
}

async function main() {
  const { manifest } = parseArgs(process.argv.slice(2));
  const entries = readManifest(manifest);
  const projectConfig = loadProjectConfig();
  const admin = createAdminClient(projectConfig);
  const { profileId, workspaceId } = await resolveWorkspaceContext(admin);
  const summary = [];

  for (const entry of entries) {
    const buffer = readFileSync(entry.absoluteFilePath);
    const checksum = createHash("sha256").update(buffer).digest("hex");
    const existing = await admin.database
      .from("documents")
      .select("id, title")
      .eq("checksum", checksum)
      .maybeSingle();

    if (existing.error) {
      throw new Error(`Checksum lookup failed for ${entry.title}: ${existing.error.message}`);
    }

    if (existing.data?.id) {
      summary.push({
        document: entry.title,
        status: "skipped",
        reason: `already exists as ${existing.data.title}`,
      });
      continue;
    }

    const documentId = randomUUID();
    const ingestionJobId = randomUUID();
    const storagePath = `workspaces/${workspaceId}/documents/${documentId}/${sanitizeFileName(
      path.basename(entry.absoluteFilePath),
    )}`;
    const file = new File([buffer], path.basename(entry.absoluteFilePath), {
      type: "application/pdf",
    });
    const upload = await admin.storage.from(STORAGE_BUCKET).upload(storagePath, file);

    if (upload.error) {
      throw new Error(`Storage upload failed for ${entry.title}: ${upload.error.message}`);
    }

    const documentInsert = await admin.database
      .from("documents")
      .insert({
        author: entry.author,
        academic_domain: entry.academicDomain,
        academic_subdomain: entry.academicSubdomain,
        canonical_author: entry.canonicalAuthor,
        canonical_work: entry.canonicalWork,
        checksum,
        discipline: entry.discipline,
        id: documentId,
        ingestion_status: "processing",
        metadata: {
          academic_domain: entry.academicDomain,
          academic_subdomain: entry.academicSubdomain,
          canonical_author: entry.canonicalAuthor,
          canonical_work: entry.canonicalWork,
          citation_style: entry.citationStyle,
          imported_via: "bulk-import-script",
          original_file_name: path.basename(entry.absoluteFilePath),
          source_role: entry.sourceRole,
        },
        source_role: entry.sourceRole,
        source_type: entry.sourceType,
        storage_bucket: STORAGE_BUCKET,
        storage_path: storagePath,
        title: entry.title,
        trust_status: entry.trustStatus,
        uploaded_by: profileId,
        workspace_id: workspaceId,
      });

    if (documentInsert.error) {
      throw new Error(`Document insert failed for ${entry.title}: ${documentInsert.error.message}`);
    }

    const jobInsert = await admin.database.from("ingestion_jobs").insert({
      document_id: documentId,
      id: ingestionJobId,
      payload: {
        author: entry.author,
        academic_domain: entry.academicDomain,
        academic_subdomain: entry.academicSubdomain,
        canonical_author: entry.canonicalAuthor,
        canonical_work: entry.canonicalWork,
        citation_style: entry.citationStyle,
        file_name: path.basename(entry.absoluteFilePath),
        imported_via: "bulk-import-script",
        source_role: entry.sourceRole,
        source_type: entry.sourceType,
        title: entry.title,
        trust_status: entry.trustStatus,
      },
      requested_by: profileId,
      stage: "processing",
      started_at: new Date().toISOString(),
      status: "processing",
      workspace_id: workspaceId,
    });

    if (jobInsert.error) {
      throw new Error(`Job insert failed for ${entry.title}: ${jobInsert.error.message}`);
    }

    try {
      const result = runExtractor(entry, workspaceId, documentId, ingestionJobId);

      if (result.status !== "completed") {
        throw new Error(result.error || "Local extraction returned a failed status.");
      }

      if (!Array.isArray(result.chunks) || result.chunks.length === 0) {
        throw new Error(
          "No searchable text was extracted from this file. OCR or a different source copy is required.",
        );
      }

      const insertedCount = await insertChunks(admin, workspaceId, documentId, result.chunks);
      const documentUpdate = await admin.database
        .from("documents")
        .update({
          abstract: result.metadata?.abstract_excerpt || null,
          ingestion_status: "ready",
          metadata: buildPreviewMetadata(result, {
            academic_domain: entry.academicDomain,
            academic_subdomain: entry.academicSubdomain,
            canonical_author: entry.canonicalAuthor,
            canonical_work: entry.canonicalWork,
            citation_style: entry.citationStyle,
            imported_via: "bulk-import-script",
            original_file_name: path.basename(entry.absoluteFilePath),
            source_role: entry.sourceRole,
          }),
          page_count: result.page_count ?? 0,
          source_role: entry.sourceRole,
          trust_status: entry.trustStatus,
        })
        .eq("id", documentId);

      if (documentUpdate.error) {
        throw new Error(`Document finalize failed: ${documentUpdate.error.message}`);
      }

      const jobUpdate = await admin.database
        .from("ingestion_jobs")
        .update({
          finished_at: new Date().toISOString(),
          stage: "completed",
          status: "ready",
        })
        .eq("id", ingestionJobId);

      if (jobUpdate.error) {
        throw new Error(`Job finalize failed: ${jobUpdate.error.message}`);
      }

      summary.push({
        chunks: insertedCount,
        document: entry.title,
        pages: result.page_count ?? 0,
        status: "imported",
      });
    } catch (error) {
      await admin.database
        .from("documents")
        .update({
          ingestion_status: "failed",
          metadata: {
            citation_style: entry.citationStyle,
            imported_via: "bulk-import-script",
            last_error: error instanceof Error ? error.message : "Unknown import failure",
            original_file_name: path.basename(entry.absoluteFilePath),
          },
        })
        .eq("id", documentId);
      await admin.database
        .from("ingestion_jobs")
        .update({
          error_message: error instanceof Error ? error.message : "Unknown import failure",
          finished_at: new Date().toISOString(),
          stage: "failed",
          status: "failed",
        })
        .eq("id", ingestionJobId);

      summary.push({
        document: entry.title,
        reason: error instanceof Error ? error.message : "Unknown import failure",
        status: "failed",
      });
    }
  }

  console.log(JSON.stringify(summary, null, 2));
}

await main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
