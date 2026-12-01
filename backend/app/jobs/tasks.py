from typing import Any

from app.core.redis import get_redis
from app.db.session import SessionLocal
from app.models.project import Project
from app.models.task import Task


def create_task(project_id: int, payload: dict[str, Any]) -> dict[str, object]:
    with SessionLocal() as session:
        project = session.get(Project, project_id)
        if project is None:
            raise ValueError(f"Project {project_id} no longer exists")

        task = Task(project_id=project_id, **payload)
        session.add(task)
        session.commit()
        session.refresh(task)
        result = {
            "id": task.id,
            "project_id": task.project_id,
            "title": task.title,
            "description": task.description,
            "status": task.status.value,
            "created_at": task.created_at.isoformat(),
            "updated_at": task.updated_at.isoformat(),
        }
    get_redis().delete("projects:list:v1")
    return result
