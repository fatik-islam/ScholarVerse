from __future__ import annotations

import uuid
from pathlib import Path

from fastapi import FastAPI, File, Form, UploadFile
from redis import Redis
from rq import Queue

from .config import settings
from .models import IngestionJobPayload

app = FastAPI(title="ScholarVerse Ingestion API", version="0.1.0")


def get_queue() -> Queue:
    return Queue(settings.queue_name, connection=Redis.from_url(settings.redis_url))


def persist_upload(upload: UploadFile) -> Path:
    target_dir = Path(settings.temp_dir)
    target_dir.mkdir(parents=True, exist_ok=True)
    target_path = target_dir / f"{uuid.uuid4()}-{upload.filename}"

    with target_path.open("wb") as handle:
        handle.write(upload.file.read())

    return target_path


@app.get("/healthz")
def healthcheck() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/ingestions")
def create_ingestion(
    file: UploadFile = File(...),
    title: str = Form(...),
    author: str = Form("Unknown author"),
    source_type: str = Form("PDF"),
    citation_style: str = Form("MLA"),
    discipline: str = Form("Humanities"),
    document_id: str = Form(...),
    ingestion_job_id: str = Form(...),
    workspace_id: str = Form("demo"),
    callback_url: str | None = Form(None),
    callback_token: str | None = Form(None),
) -> dict[str, str]:
    stored_path = persist_upload(file)
    payload = IngestionJobPayload(
        author=author,
        callback_token=callback_token,
        callback_url=callback_url,
        citation_style=citation_style,
        discipline=discipline,
        document_id=document_id,
        file_name=file.filename or stored_path.name,
        file_path=str(stored_path),
        ingestion_job_id=ingestion_job_id,
        source_type=source_type,
        title=title,
        workspace_id=workspace_id,
    )
    job = get_queue().enqueue("app.pipeline.process_ingestion_job", payload.model_dump(mode="json"))

    return {
        "job_id": job.id,
        "status": "queued",
        "title": title,
    }
