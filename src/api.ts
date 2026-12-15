import type {
  Subtask,
  TagItem,
  Task,
  TaskCreateInput,
  TaskList,
  TaskSnapshot,
  TaskUpdateInput,
} from "./types";

import { ApiError } from "./errors";
import { localApi } from "./localApi";

export { ApiError };

/**
 * Data mode:
 *  - "local"  (default): everything lives in the browser's localStorage. No server needed.
 *  - "remote": talks to the FastAPI backend. Enabled by setting VITE_API_URL
 *              (or VITE_DATA_MODE=remote), or automatically in the AI Studio preview.
 */
const envUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim() ?? "";
const envMode = (import.meta.env.VITE_DATA_MODE as string | undefined)?.trim().toLowerCase();
const isPreviewHost =
  typeof window !== "undefined" && window.location.hostname.endsWith(".run.app");
const apiToken = (import.meta.env.VITE_API_TOKEN as string | undefined)?.trim() ?? "";

export const STORAGE_MODE: "local" | "remote" =
  envMode === "local" ? "local" : envMode === "remote" || envUrl !== "" || isPreviewHost ? "remote" : "local";

function resolveBaseUrl(): string {
  if (envUrl !== "") return envUrl.replace(/\/+$/, "");
  if (isPreviewHost) return "/api";
  return "http://localhost:8000";
}

const BASE_URL = resolveBaseUrl();

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const data = (await response.json()) as { detail?: string | Array<{ msg?: string }> };
      if (typeof data.detail === "string") {
        detail = data.detail;
      } else if (Array.isArray(data.detail) && data.detail[0]?.msg) {
        detail = data.detail[0].msg;
      }
    } catch {
      // Ignore JSON parse errors on error payloads
    }
    throw new ApiError(detail, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

const remoteApi = {
  async getTasks(params?: {
    list_id?: string;
    tag?: string;
    done?: boolean;
    q?: string;
  }): Promise<Task[]> {
    const search = new URLSearchParams();
    if (params?.list_id) search.set("list_id", params.list_id);
    if (params?.tag) search.set("tag", params.tag);
    if (params?.done !== undefined) search.set("done", String(params.done));
    if (params?.q) search.set("q", params.q);

    const all: Task[] = [];
    let offset = 0;
    const pageSize = 500;
    while (true) {
      const pageSearch = new URLSearchParams(search);
      pageSearch.set("limit", String(pageSize));
      pageSearch.set("offset", String(offset));
      const page = await request<Task[]>(`/tasks?${pageSearch.toString()}`);
      all.push(...page);
      if (page.length < pageSize) break;
      offset += pageSize;
    }
    return all;
  },

  createTask(payload: TaskCreateInput): Promise<Task> {
    return request<Task>("/tasks", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateTask(
    taskId: number,
    payload: TaskUpdateInput,
    idempotencyKey?: string,
  ): Promise<Task> {
    return request<Task>(`/tasks/${taskId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
    });
  },

  restoreTask(payload: TaskSnapshot): Promise<Task> {
    return request<Task>("/tasks/restore", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteTask(taskId: number): Promise<void> {
    return request<void>(`/tasks/${taskId}`, { method: "DELETE" });
  },

  reorderTasks(order: number[]): Promise<Task[]> {
    return request<Task[]>("/tasks/reorder", {
      method: "PUT",
      body: JSON.stringify({ order }),
    });
  },

  createSubtask(taskId: number, title: string): Promise<Subtask> {
    return request<Subtask>(`/tasks/${taskId}/subtasks`, {
      method: "POST",
      body: JSON.stringify({ title }),
    });
  },

  updateSubtask(subtaskId: number, payload: { title?: string; done?: boolean }): Promise<Subtask> {
    return request<Subtask>(`/subtasks/${subtaskId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  deleteSubtask(subtaskId: number): Promise<void> {
    return request<void>(`/subtasks/${subtaskId}`, { method: "DELETE" });
  },

  reorderSubtasks(taskId: number, order: number[]): Promise<Subtask[]> {
    return request<Subtask[]>(`/tasks/${taskId}/subtasks/reorder`, {
      method: "PUT",
      body: JSON.stringify({ order }),
    });
  },

  getLists(): Promise<TaskList[]> {
    return request<TaskList[]>("/lists");
  },

  createList(payload: { name: string; color: string }): Promise<TaskList> {
    return request<TaskList>("/lists", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateList(listId: number, payload: { name?: string; color?: string }): Promise<TaskList> {
    return request<TaskList>(`/lists/${listId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  deleteList(listId: number): Promise<void> {
    return request<void>(`/lists/${listId}`, { method: "DELETE" });
  },

  reorderLists(order: number[]): Promise<TaskList[]> {
    return request<TaskList[]>("/lists/reorder", {
      method: "PUT",
      body: JSON.stringify({ order }),
    });
  },

  getTags(): Promise<TagItem[]> {
    return request<TagItem[]>("/tags");
  },
};

export const api: typeof remoteApi = STORAGE_MODE === "local" ? localApi : remoteApi;
