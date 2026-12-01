from typing import Annotated

from fastapi import Depends
from redis import Redis
from rq import Queue

from app.core.redis import get_redis

TASK_QUEUE_NAME = "enterprise-tasks"


def get_task_queue(redis: Annotated[Redis, Depends(get_redis)]) -> Queue:
    return Queue(TASK_QUEUE_NAME, connection=redis)
