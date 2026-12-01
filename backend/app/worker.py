import logging

from rq import Queue, Worker

from app.core.redis import get_redis
from app.jobs.queue import TASK_QUEUE_NAME

logging.basicConfig(level=logging.INFO)


def main() -> None:
    connection = get_redis()
    worker = Worker(
        [Queue(TASK_QUEUE_NAME, connection=connection)],
        connection=connection,
        name="enterprise-worker",
    )
    worker.work(with_scheduler=True)


if __name__ == "__main__":
    main()
