"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import {
  Project,
  ProjectStatus,
  Task,
  TaskStatus,
  projectsApi,
} from "@/lib/api";

const projectStatusLabels: Record<ProjectStatus, string> = {
  planning: "Planning",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
};

const taskStatusLabels: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
};

function isProjectStatus(value: string): value is ProjectStatus {
  return Object.hasOwn(projectStatusLabels, value);
}

function isTaskStatus(value: string): value is TaskStatus {
  return Object.hasOwn(taskStatusLabels, value);
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function projectProgress(tasks: Task[]): number {
  return tasks.length === 0
    ? 0
    : Math.round((tasks.filter((task) => task.status === "done").length / tasks.length) * 100);
}

export default function Dashboard() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const loadProjects = useCallback(async (): Promise<boolean> => {
    setError("");
    try {
      setProjects(await projectsApi.list());
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load projects.");
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function loadInitialProjects() {
      try {
        const result = await projectsApi.list();
        if (active) setProjects(result);
      } catch (caught) {
        if (active) {
          setError(caught instanceof Error ? caught.message : "Unable to load projects.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadInitialProjects();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 3000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const summary = useMemo(() => {
    const tasks = projects.flatMap((project) => project.tasks);
    return {
      activeProjects: projects.filter((project) => project.status === "active").length,
      openTasks: tasks.filter((task) => task.status !== "done").length,
      completedTasks: tasks.filter((task) => task.status === "done").length,
    };
  }, [projects]);

  async function perform(action: () => Promise<unknown>, successMessage: string): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      await action();
      const refreshed = await loadProjects();
      setNotice(refreshed ? successMessage : `${successMessage}, but the workspace could not refresh.`);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The operation could not be completed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const name = String(values.get("name") ?? "").trim();
    const description = String(values.get("description") ?? "").trim();
    if (!name) return;

    const created = await perform(
      () => projectsApi.create({ name, description: description || undefined }),
      "Project created",
    );
    if (!created) return;
    form.reset();
    setShowProjectForm(false);
  }

  async function createTask(event: FormEvent<HTMLFormElement>, projectId: number) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const title = String(values.get("title") ?? "").trim();
    const description = String(values.get("description") ?? "").trim();
    if (!title) return;

    const created = await perform(async () => {
      const { job_id: jobId } = await projectsApi.enqueueTask(projectId, {
        title,
        description: description || undefined,
      });

      for (let attempt = 0; attempt < 120; attempt += 1) {
        const job = await projectsApi.getTaskJob(jobId);
        if (job.status === "finished") return job.result;
        if (job.status === "failed") {
          throw new Error(job.error ?? "Background task failed.");
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
      }
      throw new Error("Task is still processing. Refresh the workspace in a moment.");
    }, "Task added");
    if (!created) return;
    form.reset();
  }

  async function changeProjectStatus(projectId: number, value: string) {
    if (!isProjectStatus(value)) return;
    await perform(
      () => projectsApi.update(projectId, { status: value }),
      "Project status updated",
    );
  }

  async function changeTaskStatus(taskId: number, value: string) {
    if (!isTaskStatus(value)) return;
    await perform(() => projectsApi.updateTask(taskId, { status: value }), "Task updated");
  }

  async function removeProject(project: Project) {
    if (!window.confirm(`Delete "${project.name}" and all its tasks?`)) return;
    await perform(() => projectsApi.remove(project.id), "Project deleted");
  }

  async function removeTask(task: Task) {
    if (!window.confirm(`Delete task "${task.title}"?`)) return;
    await perform(() => projectsApi.removeTask(task.id), "Task deleted");
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="Enterprise Platform home">
          <span className="brand-mark">E</span>
          <span>
            <strong>Enterprise</strong>
            <small>PROJECT OFFICE</small>
          </span>
        </Link>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          <a className="nav-item active" href="#overview">
            <span className="nav-icon">▦</span> Overview
          </a>
          <a className="nav-item" href="#projects">
            <span className="nav-icon">◫</span> Projects
            <span className="nav-count">{projects.length}</span>
          </a>
        </nav>
        <div className="sidebar-bottom">
          <div className="workspace-card">
            <span className="workspace-dot" />
            <div>
              <strong>Demo workspace</strong>
              <small>Project operations</small>
            </div>
          </div>
          <div className="profile">
            <div className="avatar">EP</div>
            <div className="profile-copy">
              <strong>Workspace admin</strong>
              <small>Demo account</small>
            </div>
            <span className="profile-menu" aria-hidden="true">···</span>
          </div>
        </div>
      </aside>

      <main className="main-content" id="overview">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> Overview</div>
          <div className="topbar-right">
            <span className="live-indicator"><i /> All systems operational</span>
            <div className="topbar-avatar" aria-label="Workspace admin">EP</div>
          </div>
        </header>

        <div className="page-content">
          <section className="welcome-row">
            <div>
              <p className="eyebrow">PROJECT OVERVIEW</p>
              <h1>Good morning, team <span aria-hidden="true">✦</span></h1>
              <p className="subtitle">Here&apos;s what&apos;s happening across your workspace.</p>
            </div>
            <button
              className="button button-primary"
              onClick={() => setShowProjectForm((visible) => !visible)}
              type="button"
            >
              <span aria-hidden="true">＋</span> New project
            </button>
          </section>

          {error && (
            <div className="alert alert-error" role="alert">
              <strong>Something went wrong</strong>
              <span>{error}</span>
              <button type="button" onClick={() => void loadProjects()}>Retry</button>
            </div>
          )}
          {notice && <div className="toast" role="status">{notice}</div>}

          {showProjectForm && (
            <form className="create-panel" onSubmit={createProject}>
              <div>
                <h2>Create a project</h2>
                <p>Set up a new initiative for your workspace.</p>
              </div>
              <label>
                Project name
                <input autoFocus maxLength={120} name="name" placeholder="e.g. Customer portal" required />
              </label>
              <label>
                Description <span className="optional">(optional)</span>
                <input maxLength={2000} name="description" placeholder="What are we working on?" />
              </label>
              <div className="form-actions">
                <button className="button button-quiet" onClick={() => setShowProjectForm(false)} type="button">
                  Cancel
                </button>
                <button className="button button-primary" disabled={busy} type="submit">
                  {busy ? "Creating…" : "Create project"}
                </button>
              </div>
            </form>
          )}

          <section className="stats-grid" aria-label="Workspace summary">
            <article className="stat-card">
              <div className="stat-top"><span>Total projects</span><span className="stat-icon violet">◫</span></div>
              <strong>{projects.length.toString().padStart(2, "0")}</strong>
              <small><span className="stat-caption">Across your workspace</span></small>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Active projects</span><span className="stat-icon blue">↗</span></div>
              <strong>{summary.activeProjects.toString().padStart(2, "0")}</strong>
              <small><span className="stat-caption">Currently in progress</span></small>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Open tasks</span><span className="stat-icon amber">☷</span></div>
              <strong>{summary.openTasks.toString().padStart(2, "0")}</strong>
              <small><span className="stat-caption">Across all projects</span></small>
            </article>
            <article className="stat-card">
              <div className="stat-top"><span>Completed tasks</span><span className="stat-icon green">✓</span></div>
              <strong>{summary.completedTasks.toString().padStart(2, "0")}</strong>
              <small><span className="stat-caption">Good work, team</span></small>
            </article>
          </section>

          <section className="projects-section" id="projects">
            <div className="section-heading">
              <div>
                <p className="eyebrow">DELIVERY</p>
                <h2>Projects <span className="heading-count">{projects.length}</span></h2>
              </div>
              <span className="section-meta">Live workspace data</span>
            </div>

            {loading ? (
              <div className="empty-state"><span className="spinner" /> Loading workspace…</div>
            ) : projects.length === 0 ? (
              <div className="empty-state">
                <span className="empty-icon">◫</span>
                <h3>Your workspace is ready</h3>
                <p>Create your first project to start organizing delivery.</p>
                <button className="button button-primary" onClick={() => setShowProjectForm(true)} type="button">
                  Create a project
                </button>
              </div>
            ) : (
              <div className="project-grid">
                {projects.map((project) => {
                  const progress = projectProgress(project.tasks);
                  return (
                    <article className="project-card" key={project.id}>
                      <div className="project-card-header">
                        <div className="project-identity">
                          <div className={`project-avatar avatar-${project.id % 5}`}>{initials(project.name)}</div>
                          <div className="project-title-wrap">
                            <h3>{project.name}</h3>
                            <p>{project.description || "No description provided"}</p>
                          </div>
                        </div>
                        <button
                          aria-label={`Delete ${project.name}`}
                          className="icon-button"
                          disabled={busy}
                          onClick={() => void removeProject(project)}
                          type="button"
                        >×</button>
                      </div>

                      <div className="project-meta">
                        <label className={`status-pill status-${project.status}`}>
                          <span className="status-dot" />
                          <select
                            aria-label={`${project.name} status`}
                            disabled={busy}
                            onChange={(event) => void changeProjectStatus(project.id, event.currentTarget.value)}
                            value={project.status}
                          >
                            {Object.entries(projectStatusLabels).map(([value, label]) => (
                              <option key={value} value={value}>{label}</option>
                            ))}
                          </select>
                        </label>
                        <span className="task-count">{project.tasks.length} tasks</span>
                      </div>

                      <div className="progress-block">
                        <div className="progress-label"><span>Progress</span><strong>{progress}%</strong></div>
                        <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
                      </div>

                      <div className="task-list">
                        {project.tasks.length === 0 ? (
                          <p className="no-tasks">No tasks yet. Add the first task below.</p>
                        ) : (
                          project.tasks.map((task) => (
                            <div className="task-row" key={task.id}>
                              <span className={`task-check task-${task.status}`}>
                                {task.status === "done" ? "✓" : task.status === "in_progress" ? "·" : ""}
                              </span>
                              <span className={task.status === "done" ? "task-title done" : "task-title"}>
                                {task.title}
                              </span>
                              <select
                                aria-label={`${task.title} status`}
                                className={`task-status task-status-${task.status}`}
                                disabled={busy}
                                onChange={(event) => void changeTaskStatus(task.id, event.currentTarget.value)}
                                value={task.status}
                              >
                                {Object.entries(taskStatusLabels).map(([value, label]) => (
                                  <option key={value} value={value}>{label}</option>
                                ))}
                              </select>
                              <button
                                aria-label={`Delete task ${task.title}`}
                                className="task-delete"
                                disabled={busy}
                                onClick={() => void removeTask(task)}
                                type="button"
                              >×</button>
                            </div>
                          ))
                        )}
                      </div>

                      <form className="quick-add" onSubmit={(event) => void createTask(event, project.id)}>
                        <input maxLength={160} name="title" placeholder="＋  Add a task…" required />
                        <button aria-label={`Add task to ${project.name}`} disabled={busy} type="submit">Add</button>
                      </form>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <footer className="footer">
            <span>Enterprise Platform <span className="footer-separator">·</span> Project operations</span>
            <span>Workspace data is shared in this demo environment</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
