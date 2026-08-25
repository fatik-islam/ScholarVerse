from __future__ import annotations

import hashlib
import io
import logging
import re
from collections import Counter
from pathlib import Path
from typing import Any

import fitz
import pdfplumber
import pytesseract
import requests
from PIL import Image
from rapidfuzz import fuzz

from .config import settings
from .models import ChunkPayload, IngestionJobPayload, IngestionResult

logger = logging.getLogger("scholarverse.ingestion")

DOMAIN_KEYWORDS: dict[str, tuple[str, ...]] = {
    "legal": ("court", "judgment", "statute", "legal", "contract", "tort"),
    "linguistics": (
        "linguistics",
        "language",
        "grammar",
        "syntax",
        "semantics",
        "pragmatics",
        "sociolinguistics",
        "phonology",
    ),
    "literature": (
        "shakespeare",
        "macbeth",
        "hamlet",
        "tragedy",
        "drama",
        "heroism",
        "literature",
        "criticism",
        "character",
        "theme",
    ),
    "methodology": (
        "methodology",
        "research design",
        "qualitative",
        "quantitative",
        "mixed methods",
        "sampling",
        "data collection",
    ),
    "philosophy": ("ethics", "ontology", "philosophy", "epistemology", "metaphysics"),
    "scientific": ("experiment", "hypothesis", "clinical", "physics", "biology", "chemistry"),
    "social-science": ("society", "power", "identity", "gender", "sociology", "politics"),
}

KEYWORD_STOPWORDS = {
    "about",
    "after",
    "also",
    "been",
    "being",
    "could",
    "have",
    "into",
    "only",
    "than",
    "that",
    "their",
    "there",
    "these",
    "they",
    "this",
    "those",
    "through",
    "which",
    "while",
    "with",
}


def _extract_pdf_blocks(file_path: Path) -> list[dict[str, Any]]:
    document = fitz.open(file_path)
    blocks: list[dict[str, Any]] = []

    for page_index, page in enumerate(document, start=1):
        text = page.get_text().strip()

        if len(text) < 120:
            try:
                pixmap = page.get_pixmap(matrix=fitz.Matrix(2, 2))
                image = Image.open(io.BytesIO(pixmap.tobytes("png")))
                text = pytesseract.image_to_string(
                    image, lang=settings.ocr_languages
                ).strip()
            except Exception:  # noqa: BLE001 - OCR libraries expose heterogeneous failures
                text = ""

        if not text:
            with pdfplumber.open(file_path) as plumber_document:
                plumber_page = plumber_document.pages[page_index - 1]
                text = plumber_page.extract_text() or ""

        if text:
            blocks.append({"page": page_index, "text": text})

    return blocks


def _extract_docx_blocks(file_path: Path) -> list[dict[str, Any]]:
    from docx import Document

    document = Document(file_path)

    return [
        {"page": 1, "text": paragraph.text.strip()}
        for paragraph in document.paragraphs
        if paragraph.text.strip()
    ]


def _extract_epub_blocks(file_path: Path) -> list[dict[str, Any]]:
    from bs4 import BeautifulSoup
    from ebooklib import ITEM_DOCUMENT, epub

    book = epub.read_epub(str(file_path))
    blocks: list[dict[str, Any]] = []
    page_number = 1

    for item in book.get_items_of_type(ITEM_DOCUMENT):
        soup = BeautifulSoup(item.get_body_content(), "html.parser")
        text = soup.get_text("\n", strip=True)

        if text:
            blocks.append({"page": page_number, "text": text})
            page_number += 1

    return blocks


def _extract_txt_blocks(file_path: Path) -> list[dict[str, Any]]:
    text = file_path.read_text(encoding="utf-8", errors="ignore")

    return [{"page": 1, "text": block.strip()} for block in text.split("\n\n") if block.strip()]


def _extract_fallback_blocks(file_path: Path) -> list[dict[str, Any]]:
    from unstructured.partition.auto import partition

    parts = partition(filename=str(file_path))

    return [
        {"page": index + 1, "text": str(part).strip()}
        for index, part in enumerate(parts)
        if str(part).strip()
    ]


def extract_blocks(file_path: Path) -> list[dict[str, Any]]:
    suffix = file_path.suffix.lower()

    if suffix == ".pdf":
        return _extract_pdf_blocks(file_path)
    if suffix == ".docx":
        return _extract_docx_blocks(file_path)
    if suffix == ".epub":
        return _extract_epub_blocks(file_path)
    if suffix == ".txt":
        return _extract_txt_blocks(file_path)

    return _extract_fallback_blocks(file_path)


def _normalize_text(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip().lower()


def _looks_like_heading(value: str) -> bool:
    stripped = value.strip()

    return (
        3 <= len(stripped) <= 100
        and stripped == stripped.title()
        and stripped.count(".") <= 1
    )


def _estimate_tokens(value: str) -> int:
    return max(1, len(value.split()))


def extract_citations(text: str) -> list[str]:
    matches = re.findall(r"\(([A-Z][A-Za-z-]+,\s*\d{4}[a-z]?)\)", text)
    footnotes = re.findall(r"\[(\d+)\]", text)

    unique = []
    seen: set[str] = set()

    for candidate in [*matches, *footnotes]:
        if candidate not in seen:
            seen.add(candidate)
            unique.append(candidate)

    return unique


def _extract_keywords(text: str, limit: int = 12) -> list[str]:
    tokens = re.findall(r"[A-Za-z][A-Za-z-]{3,}", text.lower())
    counts = Counter(token for token in tokens if token not in KEYWORD_STOPWORDS)
    return [token for token, _ in counts.most_common(limit)]


def _extract_entities(title: str, author: str, text: str) -> list[str]:
    capitalized = re.findall(r"\b([A-Z][A-Za-z'’.-]+(?:\s+[A-Z][A-Za-z'’.-]+){0,4})\b", text)
    candidates = [title.strip(), author.strip(), *capitalized]
    entities: list[str] = []
    seen: set[str] = set()

    for candidate in candidates:
        value = candidate.strip()
        normalized = value.lower()

        if (
            not value
            or len(value) < 3
            or normalized in seen
            or normalized in {"act", "scene", "contents", "chapter"}
        ):
            continue

        seen.add(normalized)
        entities.append(value)

        if len(entities) >= 18:
            break

    return entities


def _infer_academic_domain(payload: IngestionJobPayload, text: str) -> str:
    if payload.academic_domain:
        return payload.academic_domain

    haystack = f"{payload.title} {payload.author} {payload.discipline} {text}".lower()
    best_domain = "other"
    best_score = 0

    for domain, keywords in DOMAIN_KEYWORDS.items():
        score = sum(2 if keyword in haystack and " " in keyword else 1 for keyword in keywords if keyword in haystack)

        if score > best_score:
            best_domain = domain
            best_score = score

    return best_domain


def _infer_source_role(payload: IngestionJobPayload, text: str, domain: str) -> str:
    if payload.source_role:
        return payload.source_role

    haystack = f"{payload.title} {payload.author} {text}".lower()

    if domain == "literature" and ("act i" in haystack or "scene i" in haystack or "dramatis personae" in haystack):
        return "primary_text"
    if any(keyword in haystack for keyword in ("criticism", "analysis", "review", "reading", "interpretation")):
        return "criticism"
    if domain == "methodology" or any(keyword in haystack for keyword in ("research design", "methodology", "mixed methods")):
        return "methodology"
    return "reference"


def _infer_subdomain(payload: IngestionJobPayload, domain: str) -> str | None:
    normalized = f"{payload.title} {payload.discipline}".lower()

    if domain == "literature":
        if "shakespeare" in normalized or "macbeth" in normalized:
            return "early-modern-drama"
        return "literary-studies"
    if domain == "linguistics":
        if "sociolinguistics" in normalized:
            return "sociolinguistics"
        if "grammar" in normalized:
            return "grammar"
        return "linguistics"
    if domain == "social-science" and "gender" in normalized:
        return "gender-studies"
    if domain == "methodology":
        return "research-methods"
    return None


def _build_document_profile(payload: IngestionJobPayload, blocks: list[dict[str, Any]]) -> dict[str, Any]:
    sample_text = "\n".join(block["text"] for block in blocks[:20])[:12000]
    academic_domain = _infer_academic_domain(payload, sample_text)
    source_role = _infer_source_role(payload, sample_text, academic_domain)
    academic_subdomain = payload.academic_subdomain or _infer_subdomain(payload, academic_domain)
    canonical_author = payload.canonical_author or payload.author
    canonical_work = payload.canonical_work or payload.title
    entities = _extract_entities(payload.title, payload.author, sample_text)
    keywords = _extract_keywords(sample_text)

    return {
        "academic_domain": academic_domain,
        "academic_subdomain": academic_subdomain,
        "canonical_author": canonical_author,
        "canonical_work": canonical_work,
        "entities": entities,
        "keywords": keywords,
        "source_role": source_role,
        "trust_status": payload.trust_status or "reviewing",
    }


def _chunk_metadata(profile: dict[str, Any], section_kind: str, act_scene: str | None) -> dict[str, Any]:
    return {
        "academic_domain": profile["academic_domain"],
        "academic_subdomain": profile["academic_subdomain"],
        "canonical_author": profile["canonical_author"],
        "canonical_work": profile["canonical_work"],
        "entities": profile["entities"],
        "keywords": profile["keywords"],
        "section_kind": section_kind,
        "act_scene": act_scene,
        "source_role": profile["source_role"],
        "trust_status": profile["trust_status"],
    }


def _append_chunk(
    chunks: list[ChunkPayload],
    seen_hashes: set[str],
    recent_texts: list[str],
    duplicate_counter: list[int],
    *,
    content: str,
    page_start: int,
    page_end: int,
    section_path: list[str],
    chapter_title: str | None,
    metadata: dict[str, Any],
) -> None:
    normalized = _normalize_text(content)
    digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()

    if digest in seen_hashes or any(
        fuzz.ratio(normalized, previous) > 96 for previous in recent_texts[-5:]
    ):
        duplicate_counter[0] += 1
        return

    seen_hashes.add(digest)
    recent_texts.append(normalized)
    chunks.append(
        ChunkPayload(
            chapter_title=chapter_title,
            chunk_index=len(chunks),
            content=content.strip(),
            footnotes=extract_citations(content),
            metadata=metadata,
            page_end=page_end,
            page_start=page_start,
            section_path=section_path or ["Unlabeled section"],
            source_locator=act_scene if (act_scene := metadata.get("act_scene")) else f"pp. {page_start}-{page_end}",
            token_count=_estimate_tokens(content),
        )
    )


def _chunk_drama(blocks: list[dict[str, Any]], profile: dict[str, Any]) -> tuple[list[ChunkPayload], int]:
    chunks: list[ChunkPayload] = []
    duplicate_counter = [0]
    seen_hashes: set[str] = set()
    recent_texts: list[str] = []
    current_act = "Act I"
    current_scene = "Scene I"
    current_speaker: str | None = None
    current_lines: list[str] = []
    current_page_start = 1

    def flush(page_end: int) -> None:
        nonlocal current_lines, current_speaker, current_page_start

        if not current_lines:
            return

        content = "\n".join(current_lines).strip()

        if not content:
            current_lines = []
            return

        act_scene = f"{current_act}, {current_scene}"
        section_path = [current_act, current_scene]

        if current_speaker:
            section_path.append(current_speaker)

        metadata = _chunk_metadata(profile, "dramatic-speech", act_scene)
        _append_chunk(
            chunks,
            seen_hashes,
            recent_texts,
            duplicate_counter,
            content=content,
            page_start=current_page_start,
            page_end=page_end,
            section_path=section_path,
            chapter_title=current_scene,
            metadata=metadata,
        )
        current_lines = []

    for block in blocks:
        page = int(block["page"])

        for raw_line in block["text"].splitlines():
            line = raw_line.strip()

            if not line:
                continue

            if re.fullmatch(r"ACT\s+[IVXLC]+", line, flags=re.IGNORECASE):
                flush(page)
                current_act = line.title()
                current_scene = current_scene if current_scene.startswith("Scene") else "Scene I"
                current_speaker = None
                current_page_start = page
                continue

            if re.fullmatch(r"Scene\s+[IVXLC]+\.?.*", line, flags=re.IGNORECASE):
                flush(page)
                current_scene = re.sub(r"\s+", " ", line).replace("..", ".")
                current_speaker = None
                current_page_start = page
                continue

            if re.fullmatch(r"[A-Z][A-Z\s.'’-]{2,}", line) and len(line.split()) <= 4:
                if current_lines and _estimate_tokens("\n".join(current_lines)) >= 120:
                    flush(page)
                current_speaker = line.title()
                if not current_lines:
                    current_page_start = page
                current_lines.append(line.title())
                continue

            if not current_lines:
                current_page_start = page

            current_lines.append(line)

            if _estimate_tokens("\n".join(current_lines)) >= 220:
                flush(page)

    if current_lines:
        flush(int(blocks[-1]["page"]))

    return chunks, duplicate_counter[0]


def _chunk_prose(blocks: list[dict[str, Any]], profile: dict[str, Any]) -> tuple[list[ChunkPayload], int]:
    chunks: list[ChunkPayload] = []
    duplicate_counter = [0]
    seen_hashes: set[str] = set()
    recent_texts: list[str] = []
    current_parts: list[str] = []
    current_section: list[str] = []
    current_page = 1
    target_words = 520 if profile["source_role"] == "criticism" else 420 if profile["academic_domain"] == "methodology" else 340
    section_kind = "critical-prose" if profile["source_role"] == "criticism" else "prose"
    overlap_words = 60

    def flush(page_end: int, *, retain_overlap: bool = True) -> None:
        nonlocal current_parts, current_page

        if not current_parts:
            return

        content = "\n".join(current_parts).strip()

        if not content:
            current_parts = []
            return

        metadata = _chunk_metadata(profile, section_kind, None)
        metadata["character_count"] = len(content)
        _append_chunk(
            chunks,
            seen_hashes,
            recent_texts,
            duplicate_counter,
            content=content,
            page_start=current_page,
            page_end=page_end,
            section_path=current_section or ["Unlabeled section"],
            chapter_title=current_section[0] if current_section else None,
            metadata=metadata,
        )
        words = content.split()
        current_parts = (
            [" ".join(words[-overlap_words:])]
            if retain_overlap and len(words) > overlap_words
            else []
        )

    for block in blocks:
        text = block["text"].strip()
        page = int(block["page"])

        if _looks_like_heading(text):
            if current_parts:
                flush(page, retain_overlap=False)
            current_section = [text]
            current_page = page
            continue

        if not current_parts:
            current_page = page

        current_parts.append(text)

        if _estimate_tokens("\n".join(current_parts)) >= target_words:
            flush(page)

    if current_parts:
        flush(int(blocks[-1]["page"]), retain_overlap=False)

    return chunks, duplicate_counter[0]


def semantic_chunk(
    blocks: list[dict[str, Any]], profile: dict[str, Any]
) -> tuple[list[ChunkPayload], int]:
    if profile["source_role"] == "primary_text" and any(
        "act i" in block["text"].lower() or "scene i" in block["text"].lower()
        for block in blocks[:8]
    ):
        return _chunk_drama(blocks, profile)

    return _chunk_prose(blocks, profile)


def notify_callback(payload: IngestionJobPayload, result: IngestionResult) -> None:
    if not payload.callback_url:
        return

    if not settings.callback_url or str(payload.callback_url).rstrip("/") != str(
        settings.callback_url
    ).rstrip("/"):
        raise ValueError("Callback destination is not approved")
    if not settings.callback_token or payload.callback_token != settings.callback_token:
        raise ValueError("Callback credentials are not configured")

    headers = {}
    if payload.callback_token:
        headers["Authorization"] = f"Bearer {payload.callback_token}"

    requests.post(
        str(payload.callback_url),
        headers=headers,
        json=result.model_dump(mode="json"),
        timeout=settings.callback_timeout_seconds,
        allow_redirects=False,
    ).raise_for_status()


def process_ingestion_job(payload_data: dict[str, Any]) -> dict[str, Any]:
    payload = IngestionJobPayload(**payload_data)
    file_path = Path(payload.file_path)

    try:
        blocks = extract_blocks(file_path)
        profile = _build_document_profile(payload, blocks)
        chunks, duplicate_chunks = semantic_chunk(blocks, profile)
        combined_text = "\n".join(chunk.content for chunk in chunks)
        citations = extract_citations(combined_text)
        result = IngestionResult(
            chunk_count=len(chunks),
            chunks=chunks,
            citations=citations,
            document_id=payload.document_id,
            duplicate_chunks=duplicate_chunks,
            ingestion_job_id=payload.ingestion_job_id,
            job_id=file_path.stem,
            metadata={
                "abstract_excerpt": chunks[0].content[:480] if chunks else "",
                "academic_domain": profile["academic_domain"],
                "academic_subdomain": profile["academic_subdomain"],
                "author": payload.author,
                "canonical_author": profile["canonical_author"],
                "canonical_work": profile["canonical_work"],
                "discipline": payload.discipline,
                "entities": profile["entities"],
                "keywords": profile["keywords"],
                "source_role": profile["source_role"],
                "source_type": payload.source_type,
                "title": payload.title,
                "trust_status": profile["trust_status"],
            },
            page_count=int(blocks[-1]["page"]) if blocks else 0,
            status="completed",
            title=payload.title,
            workspace_id=payload.workspace_id,
        )
        notify_callback(payload, result)
        return result.model_dump(mode="json")
    except Exception as error:  # noqa: BLE001
        result = IngestionResult(
            chunk_count=0,
            chunks=[],
            citations=[],
            document_id=payload.document_id,
            duplicate_chunks=0,
            error=str(error),
            ingestion_job_id=payload.ingestion_job_id,
            job_id=file_path.stem,
            metadata={"title": payload.title},
            page_count=0,
            status="failed",
            title=payload.title,
            workspace_id=payload.workspace_id,
        )
        try:
            notify_callback(payload, result)
        except Exception as callback_error:
            logger.exception("Failed to deliver ingestion failure callback", exc_info=callback_error)
        return result.model_dump(mode="json")
    finally:
        if payload.delete_after_processing:
            managed_root = Path(settings.temp_dir).resolve()
            resolved_file = file_path.resolve()
            if resolved_file.parent == managed_root:
                resolved_file.unlink(missing_ok=True)
