from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[2]
INGESTION_ROOT = REPO_ROOT / "services" / "ingestion-worker"

if str(INGESTION_ROOT) not in sys.path:
    sys.path.insert(0, str(INGESTION_ROOT))

from app.models import IngestionJobPayload  # noqa: E402
from app.pipeline import process_ingestion_job  # noqa: E402


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Run the ScholarVerse ingestion pipeline locally for one document."
    )
    parser.add_argument("--file", required=True)
    parser.add_argument("--title", required=True)
    parser.add_argument("--author", required=True)
    parser.add_argument("--source-type", required=True)
    parser.add_argument("--citation-style", default="MLA")
    parser.add_argument("--discipline", default="Humanities")
    parser.add_argument("--academic-domain")
    parser.add_argument("--academic-subdomain")
    parser.add_argument("--canonical-author")
    parser.add_argument("--canonical-work")
    parser.add_argument("--document-id", required=True)
    parser.add_argument("--ingestion-job-id", required=True)
    parser.add_argument("--source-role")
    parser.add_argument("--trust-status")
    parser.add_argument("--workspace-id", required=True)
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()

    payload = IngestionJobPayload(
        academic_domain=args.academic_domain,
        academic_subdomain=args.academic_subdomain,
        author=args.author,
        citation_style=args.citation_style,
        canonical_author=args.canonical_author,
        canonical_work=args.canonical_work,
        discipline=args.discipline,
        document_id=args.document_id,
        file_name=Path(args.file).name,
        file_path=str(Path(args.file).resolve()),
        ingestion_job_id=args.ingestion_job_id,
        source_role=args.source_role,
        source_type=args.source_type,
        title=args.title,
        trust_status=args.trust_status,
        workspace_id=args.workspace_id,
    )

    result = process_ingestion_job(payload.model_dump(mode="json"))
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
