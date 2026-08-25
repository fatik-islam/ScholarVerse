from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field, HttpUrl


class ChunkPayload(BaseModel):
    chapter_title: str | None = None
    chunk_index: int
    content: str
    footnotes: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
    page_end: int
    page_start: int
    section_path: list[str] = Field(default_factory=list)
    source_locator: str
    token_count: int


class IngestionJobPayload(BaseModel):
    academic_domain: str | None = None
    academic_subdomain: str | None = None
    author: str
    callback_token: str | None = None
    callback_url: HttpUrl | None = None
    canonical_author: str | None = None
    canonical_work: str | None = None
    citation_style: str = "MLA"
    discipline: str = "Humanities"
    document_id: str
    file_name: str
    file_path: str
    ingestion_job_id: str
    source_role: str | None = None
    source_type: str = "PDF"
    title: str
    trust_status: str | None = None
    workspace_id: str = "demo"
    delete_after_processing: bool = False


class IngestionResult(BaseModel):
    chunk_count: int
    chunks: list[ChunkPayload] = Field(default_factory=list)
    citations: list[str] = Field(default_factory=list)
    document_id: str
    duplicate_chunks: int = 0
    error: str | None = None
    ingestion_job_id: str
    job_id: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    page_count: int = 0
    status: str
    title: str
    workspace_id: str
