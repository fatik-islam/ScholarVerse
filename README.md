# ScholarVerse

ScholarVerse is a self-hosted academic research platform for literature, linguistics, and humanities work. The stack in this repo is built around evidence-first retrieval, citation traceability, asynchronous document intelligence, and open-source inference endpoints instead of proprietary hosted AI APIs.

Production: [scholarverse.syedfatikislam.com](https://scholarverse.syedfatikislam.com/)

## What is here

- `scholarverse-web/`
  Next.js 16 App Router frontend and server routes.
- `migrations/`
  InsForge/PostgreSQL schema with pgvector-backed RAG tables, policies, and retrieval SQL.
- `services/ingestion-worker/`
  FastAPI + Redis Queue ingestion service for OCR, metadata extraction, chunking, and callback delivery.
- `docker-compose.yml`
  Local orchestration for the web app, Redis, vLLM, optional Ollama, and the ingestion services.
- `docs/architecture.md`
  Production deployment notes and system flow.
- `scholarverse-web/training/`
  Fine-tuning dataset export and supervised training helpers.

## Core platform design

1. `scholarverse-web` handles the research workspace, streaming responses, admin surface, and upload entrypoint.
2. InsForge owns authentication, PostgreSQL, pgvector persistence, storage buckets, and chat/document metadata once the project is linked.
3. A self-hosted OpenAI-compatible endpoint, preferably vLLM, serves the primary research model and embedding model.
4. The ingestion worker performs OCR, parsing, semantic segmentation, duplicate detection, and callback delivery asynchronously through Redis-backed jobs.
5. Retrieval happens before generation. The app is designed to pass page-scoped source excerpts into the generation step and surface citations back to the user interface.

## Local development

1. Copy `.env.example` to `.env` and fill the InsForge and model settings.
2. Install the web app dependencies:

   ```bash
   cd scholarverse-web
   npm install
   ```

3. Run the web app:

   ```bash
   npm run dev
   ```

4. Generate long random values for `INGESTION_SERVICE_TOKEN`, `INGESTION_CALLBACK_TOKEN`, and `RATE_LIMIT_SALT`, then start the worker stack when you want document ingestion or self-hosted inference:

   ```bash
   docker compose up redis clamav vllm ingestion-api
   ```

5. Apply the database schema to your linked InsForge project:

   ```bash
   npx @insforge/cli whoami --json
   npx @insforge/cli current --json
   npx @insforge/cli db migrations up --all
   ```

## Fine-tuning workflow

ScholarVerse now includes a practical prompt-to-training path:

1. Export grounded chat examples from the live corpus and saved conversations:

   ```bash
   cd scholarverse-web
   npm run finetune:export -- --output training/datasets/scholarverse-sft.jsonl
   ```

2. Train a ScholarVerse-specific model adapter:

   ```bash
   uv run training/train_scholarverse_sft.py \
     --dataset training/datasets/scholarverse-sft.jsonl \
     --model Qwen/Qwen2.5-32B-Instruct \
     --output-dir training/output/scholarverse-qwen-sft
   ```

3. Serve the tuned checkpoint from infrastructure you control and point `SELF_HOSTED_CHAT_MODEL` at it.

## Deployment model

- Frontend: [scholarverse.syedfatikislam.com](https://scholarverse.syedfatikislam.com/), deployed from `scholarverse-web/` through InsForge-managed hosting
- Backend primitives: InsForge
- Self-hosted inference: dedicated GPU server running vLLM
- Async ingestion: containerized FastAPI + RQ worker on a compute service
- Redis: managed or self-hosted Redis for queueing

## Current runtime behavior

ScholarVerse requires a configured InsForge project for authenticated application data. If the optional model endpoint is unavailable, grounded chat falls back to deterministic evidence synthesis; document ingestion remains disabled until its authenticated API, Redis queue, shared temporary volume, malware scanner, and callback credentials are configured.

Production rollout, backup, rollback, secret rotation, and cleanup procedures are documented in `docs/operations.md`.
