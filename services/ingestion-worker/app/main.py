from __future__ import annotations

import hmac
import socket
import struct
import time
import uuid
import zipfile
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from redis import Redis
from rq import Queue
from rq.registry import StartedJobRegistry
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .config import settings
from .models import IngestionJobPayload

app = FastAPI(title="ScholarVerse Ingestion API", version="0.2.0")

SOURCE_EXTENSIONS = {"DOCX": ".docx", "EPUB": ".epub", "PDF": ".pdf", "TXT": ".txt"}


def get_queue() -> Queue:
    return Queue(settings.queue_name, connection=Redis.from_url(settings.redis_url))


def cleanup_abandoned_uploads() -> int:
    target_dir = Path(settings.temp_dir)
    if not target_dir.exists():
        return 0

    queue = get_queue()
    queued_ids = set(queue.get_job_ids())
    queued_ids.update(
        StartedJobRegistry(queue.name, connection=queue.connection).get_job_ids()
    )
    protected_paths: set[Path] = set()
    for job_id in queued_ids:
        job = queue.fetch_job(job_id)
        payload = job.args[0] if job and job.args else None
        if isinstance(payload, dict) and isinstance(payload.get("file_path"), str):
            protected_paths.add(Path(payload["file_path"]).resolve())

    removed = 0
    cutoff = time.time() - settings.temp_retention_seconds
    for candidate in target_dir.iterdir():
        if (
            candidate.is_file()
            and candidate.resolve() not in protected_paths
            and candidate.stat().st_mtime < cutoff
        ):
            candidate.unlink(missing_ok=True)
            removed += 1
    return removed


def _consume_rate_limit(subject: str) -> bool:
    redis = Redis.from_url(settings.redis_url)
    bucket = int(time.time()) // settings.rate_window_seconds
    key = f"scholarverse:ingestion-rate:{bucket}:{subject}"
    count = redis.incr(key)
    if count == 1:
        redis.expire(key, settings.rate_window_seconds + 30)
    return count <= settings.rate_limit


class RequestTooLargeError(Exception):
    pass


class IngestionBoundaryMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] != "/ingestions" or scope["method"] != "POST":
            await self.app(scope, receive, send)
            return

        headers = {
            key.decode("latin-1").lower(): value.decode("latin-1")
            for key, value in scope.get("headers", [])
        }
        if not settings.service_token:
            await JSONResponse(
                {"detail": "Ingestion service credentials are not configured"},
                status_code=503,
            )(scope, receive, send)
            return

        expected = f"Bearer {settings.service_token}"
        received = headers.get("authorization", "")
        if not hmac.compare_digest(received, expected):
            await JSONResponse({"detail": "Unauthorized"}, status_code=401)(scope, receive, send)
            return

        client = scope.get("client")
        subject = client[0] if client else "unknown"
        if not _consume_rate_limit(subject):
            await JSONResponse(
                {"detail": "Ingestion rate limit exceeded"}, status_code=429
            )(scope, receive, send)
            return

        content_length = int(headers.get("content-length", "0") or 0)
        if content_length > settings.max_file_bytes:
            await JSONResponse({"detail": "Upload is too large"}, status_code=413)(
                scope, receive, send
            )
            return

        total_bytes = 0

        async def limited_receive() -> Message:
            nonlocal total_bytes
            message = await receive()
            if message["type"] == "http.request":
                total_bytes += len(message.get("body", b""))
                if total_bytes > settings.max_file_bytes:
                    raise RequestTooLargeError()
            return message

        try:
            await self.app(scope, limited_receive, send)
        except RequestTooLargeError:
            await JSONResponse({"detail": "Upload is too large"}, status_code=413)(
                scope, receive, send
            )


app.add_middleware(IngestionBoundaryMiddleware)


async def persist_upload(upload: UploadFile) -> Path:
    target_dir = Path(settings.temp_dir)
    target_dir.mkdir(parents=True, exist_ok=True)
    safe_name = Path(upload.filename or "source").name.replace("..", "-")
    target_path = target_dir / f"{uuid.uuid4()}-{safe_name}"
    written = 0

    with target_path.open("wb") as handle:
        while chunk := await upload.read(1024 * 1024):
            written += len(chunk)
            if written > settings.max_file_bytes:
                target_path.unlink(missing_ok=True)
                raise HTTPException(status_code=413, detail="Upload is too large")
            handle.write(chunk)

    return target_path


def _validate_file(path: Path, source_type: str) -> None:
    expected_suffix = SOURCE_EXTENSIONS.get(source_type)
    if not expected_suffix or path.suffix.lower() != expected_suffix:
        raise HTTPException(status_code=415, detail="File extension and source type do not match")

    with path.open("rb") as handle:
        header = handle.read(8192)

    if source_type == "PDF" and not header.startswith(b"%PDF-"):
        raise HTTPException(status_code=415, detail="Invalid PDF signature")

    if source_type in {"DOCX", "EPUB"}:
        if not header.startswith(b"PK") or not zipfile.is_zipfile(path):
            raise HTTPException(status_code=415, detail="Invalid archive signature")
        with zipfile.ZipFile(path) as archive:
            members = set(archive.namelist())
            expanded_size = sum(item.file_size for item in archive.infolist())
            if expanded_size > settings.max_file_bytes * 8:
                raise HTTPException(status_code=413, detail="Expanded archive is too large")
            if source_type == "DOCX" and not {
                "[Content_Types].xml",
                "word/document.xml",
            }.issubset(members):
                raise HTTPException(status_code=415, detail="Invalid DOCX structure")
            if source_type == "EPUB" and "mimetype" not in members:
                raise HTTPException(status_code=415, detail="Invalid EPUB structure")

    if source_type == "TXT" and (b"\x00" in header or not header.strip()):
        raise HTTPException(status_code=415, detail="Invalid text file")


def _scan_for_malware(path: Path) -> None:
    try:
        with socket.create_connection(
            (settings.clamav_host, settings.clamav_port), timeout=10
        ) as client:
            client.sendall(b"zINSTREAM\0")
            with path.open("rb") as handle:
                while chunk := handle.read(1024 * 1024):
                    client.sendall(struct.pack(">I", len(chunk)))
                    client.sendall(chunk)
            client.sendall(struct.pack(">I", 0))
            result = client.recv(4096).decode("utf-8", errors="replace")
    except OSError as error:
        if settings.malware_scan_required:
            raise HTTPException(status_code=503, detail="Malware scanner is unavailable") from error
        return

    if "FOUND" in result:
        raise HTTPException(status_code=422, detail="Upload failed malware screening")
    if "OK" not in result and settings.malware_scan_required:
        raise HTTPException(status_code=503, detail="Malware screening did not complete")


@app.get("/healthz")
def healthcheck() -> dict[str, int | str]:
    redis = Redis.from_url(settings.redis_url)
    redis.ping()
    return {
        "abandoned_files_removed": cleanup_abandoned_uploads(),
        "queued_jobs": get_queue().count,
        "service": "scholarverse-ingestion",
        "status": "ok",
    }


@app.post("/ingestions")
async def create_ingestion(
    file: UploadFile = File(...),
    title: str = Form(...),
    author: str = Form("Unknown author"),
    source_type: str = Form("PDF"),
    citation_style: str = Form("MLA"),
    discipline: str = Form("Humanities"),
    document_id: str = Form(...),
    ingestion_job_id: str = Form(...),
    workspace_id: str = Form(...),
    academic_domain: str | None = Form(None),
    academic_subdomain: str | None = Form(None),
    canonical_author: str | None = Form(None),
    canonical_work: str | None = Form(None),
    source_role: str | None = Form(None),
    trust_status: str | None = Form(None),
) -> dict[str, str]:
    cleanup_abandoned_uploads()

    try:
        uuid.UUID(document_id)
        uuid.UUID(ingestion_job_id)
        uuid.UUID(workspace_id)
    except ValueError as error:
        raise HTTPException(
            status_code=422, detail="Document, job, and workspace IDs must be UUIDs"
        ) from error

    normalized_type = source_type.upper()
    safe_original_name = Path(file.filename or f"source.{normalized_type.lower()}").name
    expected_suffix = SOURCE_EXTENSIONS.get(normalized_type)
    if not expected_suffix or Path(safe_original_name).suffix.lower() != expected_suffix:
        raise HTTPException(status_code=415, detail="File extension and source type do not match")

    stored_path = await persist_upload(file)
    try:
        _validate_file(stored_path, normalized_type)
        _scan_for_malware(stored_path)
    except Exception:
        stored_path.unlink(missing_ok=True)
        raise

    payload = IngestionJobPayload(
        academic_domain=academic_domain,
        academic_subdomain=academic_subdomain,
        author=author,
        callback_token=settings.callback_token or None,
        callback_url=settings.callback_url,
        canonical_author=canonical_author,
        canonical_work=canonical_work,
        citation_style=citation_style,
        delete_after_processing=True,
        discipline=discipline,
        document_id=document_id,
        file_name=safe_original_name,
        file_path=str(stored_path),
        ingestion_job_id=ingestion_job_id,
        source_role=source_role,
        source_type=normalized_type,
        title=title,
        trust_status=trust_status,
        workspace_id=workspace_id,
    )

    try:
        job = get_queue().enqueue(
            "app.pipeline.process_ingestion_job", payload.model_dump(mode="json")
        )
    except Exception:
        stored_path.unlink(missing_ok=True)
        raise

    return {"job_id": job.id, "status": "queued", "title": title}
