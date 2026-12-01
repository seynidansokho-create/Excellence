from rq import Queue, Worker

from app.core.redis import get_redis
from app.jobs.queue import TASK_QUEUE_NAME


def main() -> None:
    connection = get_redis()
    connection.ping()
    queue = Queue(TASK_QUEUE_NAME, connection=connection)
    workers = Worker.all(connection=connection, queue=queue)
    if not any(worker.get_state() != "dead" for worker in workers):
        raise SystemExit("No live worker is registered")


if __name__ == "__main__":
    main()
