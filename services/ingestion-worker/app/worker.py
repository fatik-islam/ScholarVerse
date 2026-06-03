from __future__ import annotations

from redis import Redis
from rq import Queue, Worker

from .config import settings


def get_queue() -> Queue:
    return Queue(settings.queue_name, connection=Redis.from_url(settings.redis_url))


def run_worker() -> None:
    connection = Redis.from_url(settings.redis_url)
    worker = Worker([settings.queue_name], connection=connection)
    worker.work(with_scheduler=True)


if __name__ == "__main__":
    run_worker()
