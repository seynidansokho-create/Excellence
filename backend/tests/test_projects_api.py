def test_project_and_task_lifecycle(client):
    project_response = client.post(
        "/api/v1/projects",
        json={"name": "  Platform modernization  ", "description": "Q3 delivery"},
    )
    assert project_response.status_code == 201
    project = project_response.json()
    assert project["name"] == "Platform modernization"
    assert project["status"] == "planning"
    assert project["tasks"] == []

    task_response = client.post(
        f"/api/v1/projects/{project['id']}/tasks",
        json={"title": "Design API", "status": "in_progress"},
    )
    assert task_response.status_code == 201
    task = task_response.json()
    assert task["project_id"] == project["id"]

    task_update = client.patch(f"/api/v1/projects/tasks/{task['id']}", json={"status": "done"})
    assert task_update.status_code == 200
    assert task_update.json()["status"] == "done"

    detail = client.get(f"/api/v1/projects/{project['id']}")
    assert detail.status_code == 200
    assert detail.json()["tasks"][0]["title"] == "Design API"

    delete_response = client.delete(f"/api/v1/projects/{project['id']}")
    assert delete_response.status_code == 204
    assert client.get(f"/api/v1/projects/{project['id']}").status_code == 404
    assert (
        client.patch(f"/api/v1/projects/tasks/{task['id']}", json={"status": "todo"}).status_code
        == 404
    )


def test_project_validation_and_missing_parent(client):
    invalid_project = client.post("/api/v1/projects", json={"name": "   "})
    assert invalid_project.status_code == 422

    missing_parent_task = client.post("/api/v1/projects/999/tasks", json={"title": "Orphan"})
    assert missing_parent_task.status_code == 404


def test_list_projects_and_task_updates(client):
    client.post("/api/v1/projects", json={"name": "Delivery"})
    response = client.get("/api/v1/projects")
    assert response.status_code == 200
    assert [project["name"] for project in response.json()] == ["Delivery"]


def test_project_list_is_cached_and_invalidated_by_task_changes(client, fake_redis):
    project = client.post("/api/v1/projects", json={"name": "Cached project"}).json()

    first_response = client.get("/api/v1/projects")
    assert first_response.status_code == 200
    assert fake_redis.exists("projects:list:v1") == 1

    task_response = client.post(
        f"/api/v1/projects/{project['id']}/tasks",
        json={"title": "Invalidate project cache"},
    )
    assert task_response.status_code == 201
    assert fake_redis.exists("projects:list:v1") == 0
    projects = client.get("/api/v1/projects").json()
    assert projects[0]["tasks"][0]["title"] == "Invalidate project cache"


def test_async_task_is_enqueued_and_status_is_available(client):
    project = client.post("/api/v1/projects", json={"name": "Async project"}).json()
    accepted = client.post(
        f"/api/v1/projects/{project['id']}/tasks/async",
        json={"title": "Queued work"},
    )
    assert accepted.status_code == 202
    job = accepted.json()
    assert job["status"] == "queued"

    status_response = client.get(f"/api/v1/projects/jobs/{job['job_id']}")
    assert status_response.status_code == 200
    assert status_response.json()["status"] == "queued"


def test_health_check_reports_database_and_redis(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok", "redis": "ok"}
