import json
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import TypeAdapter
from redis import Redis
from rq import Queue
from rq.exceptions import NoSuchJobError
from rq.job import Job
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.core.redis import get_redis
from app.db.session import get_session
from app.jobs.queue import get_task_queue
from app.jobs.tasks import create_task as create_task_job
from app.models.project import Project
from app.models.task import Task
from app.schemas.project import ProjectCreate, ProjectRead, ProjectUpdate
from app.schemas.task import (
    TaskCreate,
    TaskJobAccepted,
    TaskJobRead,
    TaskRead,
    TaskUpdate,
)

router = APIRouter(prefix="/projects", tags=["projects"])
CACHE_KEY_PROJECTS = "projects:list:v1"
PROJECT_LIST_CACHE_TTL = get_settings().project_cache_ttl_seconds
PROJECT_LIST_ADAPTER = TypeAdapter(list[ProjectRead])


@router.get("", response_model=list[ProjectRead])
def list_projects(
    session: Annotated[Session, Depends(get_session)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> list[ProjectRead]:
    cached = redis.get(CACHE_KEY_PROJECTS)
    if cached is not None:
        return PROJECT_LIST_ADAPTER.validate_json(cached)

    statement = (
        select(Project).options(selectinload(Project.tasks)).order_by(Project.created_at.desc())
    )
    projects = list(session.scalars(statement).all())
    redis.set(
        CACHE_KEY_PROJECTS,
        json.dumps(
            [ProjectRead.model_validate(project).model_dump(mode="json") for project in projects]
        ),
        ex=PROJECT_LIST_CACHE_TTL,
    )
    return PROJECT_LIST_ADAPTER.validate_python(projects)


@router.post("", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate,
    session: Annotated[Session, Depends(get_session)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> Project:
    project = Project(**payload.model_dump())
    session.add(project)
    session.commit()
    session.refresh(project)
    redis.delete(CACHE_KEY_PROJECTS)
    return project


@router.get("/{project_id}", response_model=ProjectRead)
def get_project(project_id: int, session: Annotated[Session, Depends(get_session)]) -> Project:
    project = session.scalar(
        select(Project).options(selectinload(Project.tasks)).where(Project.id == project_id)
    )
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return project


@router.patch("/{project_id}", response_model=ProjectRead)
def update_project(
    project_id: int,
    payload: ProjectUpdate,
    session: Annotated[Session, Depends(get_session)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> Project:
    project = session.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(project, field, value)
    session.commit()
    redis.delete(CACHE_KEY_PROJECTS)
    return get_project(project_id, session)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project_id: int,
    session: Annotated[Session, Depends(get_session)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> Response:
    project = session.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    session.delete(project)
    session.commit()
    redis.delete(CACHE_KEY_PROJECTS)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{project_id}/tasks",
    response_model=TaskRead,
    status_code=status.HTTP_201_CREATED,
)
def create_task(
    project_id: int,
    payload: TaskCreate,
    session: Annotated[Session, Depends(get_session)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> Task:
    if session.get(Project, project_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    task = Task(project_id=project_id, **payload.model_dump())
    session.add(task)
    session.commit()
    session.refresh(task)
    redis.delete(CACHE_KEY_PROJECTS)
    return task


@router.post(
    "/{project_id}/tasks/async",
    response_model=TaskJobAccepted,
    status_code=status.HTTP_202_ACCEPTED,
)
def enqueue_task(
    project_id: int,
    payload: TaskCreate,
    session: Annotated[Session, Depends(get_session)],
    queue: Annotated[Queue, Depends(get_task_queue)],
) -> TaskJobAccepted:
    if session.get(Project, project_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    job = queue.enqueue(
        create_task_job,
        project_id,
        payload.model_dump(mode="json"),
        result_ttl=3600,
        failure_ttl=86400,
    )
    return TaskJobAccepted(job_id=job.id, status="queued")


@router.get("/jobs/{job_id}", response_model=TaskJobRead)
def get_task_job(job_id: str, redis: Annotated[Redis, Depends(get_redis)]) -> TaskJobRead:
    try:
        job = Job.fetch(job_id, connection=redis)
    except NoSuchJobError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Job not found"
        ) from error

    job_status = job.get_status(refresh=True)
    if job_status is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
    result = TaskRead.model_validate(job.result) if job_status.value == "finished" else None
    error = "Background task failed; check worker logs." if job_status.value == "failed" else None
    return TaskJobRead(job_id=job.id, status=job_status.value, result=result, error=error)


@router.patch("/tasks/{task_id}", response_model=TaskRead)
def update_task(
    task_id: int,
    payload: TaskUpdate,
    session: Annotated[Session, Depends(get_session)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> Task:
    task = session.get(Task, task_id)
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(task, field, value)
    session.commit()
    session.refresh(task)
    redis.delete(CACHE_KEY_PROJECTS)
    return task


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(
    task_id: int,
    session: Annotated[Session, Depends(get_session)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> Response:
    task = session.get(Task, task_id)
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    session.delete(task)
    session.commit()
    redis.delete(CACHE_KEY_PROJECTS)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
