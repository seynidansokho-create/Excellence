export type ProjectStatus = "planning" | "active" | "on_hold" | "completed";
export type TaskStatus = "todo" | "in_progress" | "done";

export type Task = {
  id: number;
  project_id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  created_at: string;
  updated_at: string;
};

export type Project = {
  id: number;
  name: string;
  description: string | null;
  status: ProjectStatus;
  created_at: string;
  updated_at: string;
  tasks: Task[];
};

export type ProjectInput = {
  name: string;
  description?: string;
  status?: ProjectStatus;
};

export type TaskInput = {
  title: string;
  description?: string;
  status?: TaskStatus;
};

export type TaskJob = {
  job_id: string;
  status: string;
  result: Task | null;
  error: string | null;
};

export type TaskJobAccepted = {
  job_id: string;
  status: string;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const detail =
      typeof payload === "object" &&
      payload !== null &&
      "detail" in payload &&
      typeof payload.detail === "string"
        ? payload.detail
        : `Request failed (${response.status})`;
    throw new Error(detail);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const projectsApi = {
  list: () => request<Project[]>("/projects"),
  create: (input: ProjectInput) =>
    request<Project>("/projects", { method: "POST", body: JSON.stringify(input) }),
  update: (id: number, input: Partial<ProjectInput>) =>
    request<Project>(`/projects/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  remove: (id: number) => request<void>(`/projects/${id}`, { method: "DELETE" }),
  createTask: (projectId: number, input: TaskInput) =>
    request<Task>(`/projects/${projectId}/tasks`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  enqueueTask: (projectId: number, input: TaskInput) =>
    request<TaskJobAccepted>(`/projects/${projectId}/tasks/async`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  getTaskJob: (jobId: string) => request<TaskJob>(`/projects/jobs/${jobId}`),
  updateTask: (taskId: number, input: Partial<TaskInput>) =>
    request<Task>(`/projects/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  removeTask: (taskId: number) =>
    request<void>(`/projects/tasks/${taskId}`, { method: "DELETE" }),
};
