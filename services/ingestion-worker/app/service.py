from __future__ import annotations

import subprocess
import sys

import uvicorn

from .config import settings


def run() -> None:
    worker: subprocess.Popen[bytes] | None = None
    if settings.run_embedded_worker:
        worker = subprocess.Popen([sys.executable, "-m", "app.worker"])

    try:
        uvicorn.run("app.main:app", host="0.0.0.0", port=8787)
    finally:
        if worker and worker.poll() is None:
            worker.terminate()
            try:
                worker.wait(timeout=10)
            except subprocess.TimeoutExpired:
                worker.kill()


if __name__ == "__main__":
    run()
