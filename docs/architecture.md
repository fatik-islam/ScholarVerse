# Architecture

## Primary flow

1. A researcher uploads a PDF, DOCX, EPUB, or TXT source in the web app.
2. The web route validates the upload and forwards it to the ingestion API.
3. The ingestion API stores the file in a temporary workspace and enqueues a Redis job.
4. The worker performs:
   - text extraction
   - OCR fallback for sparse/scanned PDF pages
   - metadata and citation pattern extraction
   - semantic chunking with overlap
   - duplicate suppression
5. The worker returns chunk payloads to one server-configured, credentialed callback endpoint.
6. The application validates the job/document/workspace binding and atomically replaces chunk metadata, embeddings, and source references in InsForge/PostgreSQL.
7. During chat, a database RPC shortlists scoped chunks with pgvector + full text search; the application reranks that bounded candidate set and injects the evidence into the self-hosted model prompt.
8. The user sees streaming output plus source citations, page locators, and uncertainty markers.

## Data surfaces

- `documents`
  Source metadata and file pointers.
- `document_chunks`
  Page-scoped semantic segments with lexical search vectors.
- `chunk_embeddings`
  Model-specific vector rows that allow embedding model swaps.
- `conversations`, `messages`, `message_citations`
  Research history and traceable claim support.
- `retrieval_events`
  Audit trail for latency, hit counts, and reranking.
- `hallucination_reports`
  Admin review queue for unsupported claims.

## Self-hosted model strategy

- Primary chat model: Qwen 2.5/3, Llama 3.1/3.3, Mixtral, or DeepSeek served through vLLM.
- Embeddings: BGE-M3 by default, with room for Nomic or E5 variants through the model-specific `chunk_embeddings` rows.
- API contract: internal OpenAI-compatible endpoints only.

## Operational notes

- The web layer can stay on Vercel while the worker and model stack run on separate container hosts.
- Redis is required for asynchronous ingestion at any meaningful concurrency level.
- The default ingestion container runs the API and RQ worker together so they share managed temporary storage. The optional scale-out worker profile must mount the same persistent volume. Only files owned by that volume are deleted after processing; operator-owned batch-import sources are preserved.
- Uploads require a service token, strict extension/MIME/signature agreement, expanded-archive limits, and ClamAV screening. Callback destinations are not caller-controlled.
- pgvector is the MVP retrieval store; the schema is structured so a future Qdrant or Weaviate adapter can be added without rewriting the user-facing workspace.
