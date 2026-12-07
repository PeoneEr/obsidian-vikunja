import { requestUrl } from "obsidian";
import { VikunjaProject, VikunjaTask } from "./types";

export interface CreateTaskPayload {
  title: string;
  description?: string;
  done?: boolean;
  due_date?: string | null;
  priority?: number;
}

export interface UpdateTaskPayload {
  title?: string;
  description?: string;
  done?: boolean;
  due_date?: string | null;
  priority?: number;
  project_id?: number;
}

export class VikunjaApiClient {
  private serverUrl: string;
  private apiToken: string;

  constructor(serverUrl: string, apiToken: string) {
    this.serverUrl = VikunjaApiClient.normalizeUrl(serverUrl);
    this.apiToken = apiToken.trim();
  }

  static normalizeUrl(url: string): string {
    let trimmed = url.trim();
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      trimmed = `https://${trimmed}`;
    }
    return trimmed.replace(/\/+$/, "");
  }

  updateCredentials(serverUrl: string, apiToken: string): void {
    this.serverUrl = VikunjaApiClient.normalizeUrl(serverUrl);
    this.apiToken = apiToken.trim();
  }

  get baseWebUrl(): string {
    return this.serverUrl;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<{ json: T; headers: Record<string, string> }> {
    if (!this.serverUrl) {
      throw new Error("Не указан URL сервера Vikunja");
    }
    if (!this.apiToken) {
      throw new Error("Не указан API-токен Vikunja");
    }

    const res = await requestUrl({
      url: `${this.serverUrl}/api/v1${path}`,
      method,
      headers: {
        Authorization: `Bearer ${this.apiToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      throw: false,
    });

    if (res.status < 200 || res.status >= 300) {
      const msg =
        (res.json && typeof res.json === "object" && "message" in res.json
          ? String((res.json as Record<string, unknown>).message)
          : res.text) || `HTTP ${res.status}`;
      throw new Error(`Vikunja API (${res.status}): ${msg}`);
    }

    return { json: res.json as T, headers: res.headers ?? {} };
  }

  async testConnection(): Promise<VikunjaProject[]> {
    return this.fetchProjects();
  }

  async fetchProjects(): Promise<VikunjaProject[]> {
    const { json } = await this.request<VikunjaProject[]>("GET", "/projects");
    return Array.isArray(json) ? json : [];
  }

  static resolveInboxProjectId(projects: VikunjaProject[]): number {
    const inbox = projects.find((p) => {
      const title = p.title.trim().toLowerCase();
      const ident = (p.identifier ?? "").trim().toLowerCase();
      return title === "inbox" || ident === "inbox" || title === "входящие";
    });
    return inbox?.id ?? projects[0]?.id ?? 1;
  }

  private static parseTotalPages(headers: Record<string, string>): number {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === "x-pagination-total-pages") {
        const parsed = parseInt(String(v), 10);
        if (!Number.isNaN(parsed) && parsed > 0) {
          return parsed;
        }
      }
    }
    return 1;
  }

  async fetchAllTasks(): Promise<VikunjaTask[]> {
    const all: VikunjaTask[] = [];
    let page = 1;
    let totalPages = 1;

    do {
      const { json, headers } = await this.request<VikunjaTask[]>(
        "GET",
        `/tasks/all?page=${page}&per_page=100`
      );
      if (Array.isArray(json)) {
        all.push(...json);
      }
      if (page === 1) {
        totalPages = VikunjaApiClient.parseTotalPages(headers);
      }
      if (!Array.isArray(json) || json.length === 0) {
        break;
      }
      page += 1;
    } while (page <= totalPages && page <= 50);

    return all;
  }

  async createTask(projectId: number, payload: CreateTaskPayload): Promise<VikunjaTask> {
    const { json } = await this.request<VikunjaTask>(
      "PUT",
      `/projects/${projectId}/tasks`,
      payload
    );
    return json;
  }

  async updateTask(taskId: number, payload: UpdateTaskPayload): Promise<VikunjaTask> {
    const { json } = await this.request<VikunjaTask>("POST", `/tasks/${taskId}`, payload);
    return json;
  }

  async deleteTask(taskId: number): Promise<void> {
    await this.request<unknown>("DELETE", `/tasks/${taskId}`);
  }
}
