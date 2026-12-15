import { TFile } from "obsidian";
import { VikunjaApiClient } from "../api";
import { VikunjaSyncEngine } from "../sync";
import { DEFAULT_SETTINGS, VikunjaPluginSettings, VikunjaProject, VikunjaTask } from "../types";

class InMemoryVault {
  private files = new Map<string, { file: TFile; content: string }>();
  private folders = new Set<string>();

  addFile(path: string, content: string): TFile {
    const tf = new TFile();
    tf.path = path;
    tf.name = path.split("/").pop() ?? path;
    tf.basename = tf.name.replace(/\.md$/, "");
    this.files.set(path, { file: tf, content });
    return tf;
  }

  getContent(path: string): string | undefined {
    return this.files.get(path)?.content;
  }

  getName(): string {
    return "Personal";
  }

  getMarkdownFiles(): TFile[] {
    return Array.from(this.files.values()).map((entry) => entry.file);
  }

  async read(file: TFile): Promise<string> {
    const entry = this.files.get(file.path);
    if (!entry) throw new Error(`Missing file ${file.path}`);
    return entry.content;
  }

  async modify(file: TFile, data: string): Promise<void> {
    const entry = this.files.get(file.path);
    if (!entry) throw new Error(`Missing file ${file.path}`);
    entry.content = data;
  }

  async create(path: string, data: string): Promise<TFile> {
    return this.addFile(path, data);
  }

  async createFolder(path: string): Promise<void> {
    this.folders.add(path);
  }

  getAbstractFileByPath(path: string): TFile | object | null {
    if (this.files.has(path)) return this.files.get(path)!.file;
    if (this.folders.has(path)) return { path };
    return null;
  }
}

describe("VikunjaSyncEngine", () => {
  const projects: VikunjaProject[] = [
    { id: 1, title: "Inbox", identifier: "inbox" },
    { id: 2, title: "Работа", identifier: "work" },
  ];

  function makeSettings(overrides: Partial<VikunjaPluginSettings> = {}): VikunjaPluginSettings {
    return {
      ...DEFAULT_SETTINGS,
      apiToken: "tk_test_123",
      lastSyncedTasks: {},
      ...overrides,
    };
  }

  test("pushes new #vikunja task from note and pulls new remote tasks", async () => {
    const vault = new InMemoryVault();
    vault.addFile("Daily.md", "# План\n- [ ] Новая задача из заметки ⏫ 📅 2026-12-10 #vikunja\n");

    const remoteTasks: VikunjaTask[] = [
      {
        id: 500,
        title: "Задача из iPhone",
        description: "",
        done: false,
        due_date: null,
        priority: 2,
        project_id: 1,
      },
    ];

    const api = new VikunjaApiClient("https://vikunja.example.com", "tk_test_123");
    api.fetchProjects = jest.fn().mockResolvedValue(projects);
    api.fetchAllTasks = jest.fn().mockResolvedValue(remoteTasks);
    api.createTask = jest.fn().mockImplementation(async (projectId, payload) => ({
      id: 501,
      title: payload.title,
      description: payload.description ?? "",
      done: false,
      due_date: payload.due_date ?? null,
      priority: payload.priority ?? 0,
      project_id: projectId,
    }));
    api.updateTask = jest.fn();

    const settings = makeSettings();
    const saveSettings = jest.fn().mockResolvedValue(undefined);
    const engine = new VikunjaSyncEngine({ vault } as any, api, () => settings, saveSettings);

    const report = await engine.syncNow();
    expect(report.errors).toEqual([]);
    expect(report.createdRemote).toBe(1);
    expect(report.createdLocal).toBe(1);

    expect(vault.getContent("Daily.md")).toContain("%%[vikunja_id:: 501]%%");
    expect(vault.getContent("Vikunja/Inbox.md")).toContain("Задача из iPhone");
    expect(vault.getContent("Vikunja/Inbox.md")).toContain("%%[vikunja_id:: 500]%%");
  });

  test("syncs local checkbox close to remote and remote completion back to Obsidian", async () => {
    const vault = new InMemoryVault();
    vault.addFile(
      "Work.md",
      [
        "- [x] Закрыта в Obsidian #vikunja %%[vikunja_id:: 10]%%",
        "- [ ] Закрыта в Vikunja #vikunja %%[vikunja_id:: 11]%%",
      ].join("\n")
    );

    const settings = makeSettings({
      pullNewTasksFromVikunja: false,
      lastSyncedTasks: {
        "10": {
          title: "Закрыта в Obsidian",
          done: false,
          dueDate: null,
          priority: 0,
          projectId: 2,
          filePath: "Work.md",
          updatedAt: "2026-12-07T00:00:00Z",
        },
        "11": {
          title: "Закрыта в Vikunja",
          done: false,
          dueDate: null,
          priority: 0,
          projectId: 2,
          filePath: "Work.md",
          updatedAt: "2026-12-07T00:00:00Z",
        },
      },
    });

    const api = new VikunjaApiClient("https://vikunja.example.com", "tk_test_123");
    api.fetchProjects = jest.fn().mockResolvedValue(projects);
    api.fetchAllTasks = jest.fn().mockResolvedValue([
      {
        id: 10,
        title: "Закрыта в Obsidian",
        description: "",
        done: false,
        priority: 0,
        project_id: 2,
      },
      {
        id: 11,
        title: "Закрыта в Vikunja",
        description: "",
        done: true,
        priority: 0,
        project_id: 2,
      },
    ]);
    api.updateTask = jest.fn().mockImplementation(async (id, payload) => ({
      id,
      title: payload.title ?? "Закрыта в Obsidian",
      description: "",
      done: Boolean(payload.done),
      priority: payload.priority ?? 0,
      project_id: 2,
    }));

    const saveSettings = jest.fn().mockResolvedValue(undefined);
    const engine = new VikunjaSyncEngine({ vault } as any, api, () => settings, saveSettings);

    const report = await engine.syncNow();
    expect(report.errors).toEqual([]);
    expect(report.updatedRemote).toBe(1);
    expect(report.updatedLocal).toBe(1);

    expect(api.updateTask).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ done: true, title: "Закрыта в Obsidian" })
    );
    const updatedContent = vault.getContent("Work.md")!;
    expect(updatedContent).toContain("- [x] Закрыта в Vikunja");
    expect(updatedContent).toContain("✅");
  });

  test("pushes indented subtasks without #vikunja under synced parent and links parenttask relation", async () => {
    const vault = new InMemoryVault();
    vault.addFile(
      "Plan.md",
      [
        "# План",
        "- [ ] Запустить релиз #project/Работа #vikunja",
        "  - [ ] Прогнать тесты",
        "    - [ ] Проверить линтер",
        "- [ ] Обычный чекбокс без тега",
      ].join("\n")
    );

    const api = new VikunjaApiClient("https://vikunja.example.com", "tk_test_123");
    api.fetchProjects = jest.fn().mockResolvedValue(projects);
    api.fetchAllTasks = jest.fn().mockResolvedValue([]);
    let nextId = 100;
    api.createTask = jest.fn().mockImplementation(async (projectId, payload) => ({
      id: nextId++,
      title: payload.title,
      description: payload.description ?? "",
      done: Boolean(payload.done),
      due_date: payload.due_date ?? null,
      priority: payload.priority ?? 0,
      project_id: projectId,
    }));
    api.addTaskRelation = jest.fn().mockResolvedValue(undefined);
    api.updateTask = jest.fn();

    const settings = makeSettings({ pullNewTasksFromVikunja: false });
    const saveSettings = jest.fn().mockResolvedValue(undefined);
    const engine = new VikunjaSyncEngine({ vault } as any, api, () => settings, saveSettings);

    const report = await engine.syncNow();
    expect(report.errors).toEqual([]);
    expect(report.createdRemote).toBe(3);

    expect(api.createTask).toHaveBeenNthCalledWith(
      1,
      2,
      expect.objectContaining({ title: "Запустить релиз" })
    );
    expect(api.createTask).toHaveBeenNthCalledWith(
      2,
      2,
      expect.objectContaining({ title: "Прогнать тесты" })
    );
    expect(api.createTask).toHaveBeenNthCalledWith(
      3,
      2,
      expect.objectContaining({ title: "Проверить линтер" })
    );
    expect(api.addTaskRelation).toHaveBeenCalledTimes(2);
    expect(api.addTaskRelation).toHaveBeenNthCalledWith(1, 101, 100, "parenttask");
    expect(api.addTaskRelation).toHaveBeenNthCalledWith(2, 102, 101, "parenttask");

    const content = vault.getContent("Plan.md")!;
    const lines = content.split("\n");
    expect(lines[1]).toMatch(/^- \[ \] Запустить релиз .*%%\[vikunja_id:: 100\]%%$/);
    expect(lines[2]).toMatch(/^ {2}- \[ \] Прогнать тесты .*%%\[vikunja_id:: 101\]%%$/);
    expect(lines[3]).toMatch(/^ {4}- \[ \] Проверить линтер .*%%\[vikunja_id:: 102\]%%$/);
    expect(lines[4]).toBe("- [ ] Обычный чекбокс без тега");
  });

  test("pulls remote subtasks indented under existing and newly pulled parents", async () => {
    const vault = new InMemoryVault();
    vault.addFile(
      "Notes.md",
      [
        "- [ ] Существующий родитель #vikunja %%[vikunja_id:: 10]%%",
        "  - [ ] Уже есть локально %%[vikunja_id:: 11]%%",
        "- [ ] Следующая задача",
      ].join("\n")
    );

    const remoteTasks: VikunjaTask[] = [
      {
        id: 10,
        title: "Существующий родитель",
        description: "",
        done: false,
        priority: 0,
        project_id: 1,
      },
      {
        id: 11,
        title: "Уже есть локально",
        description: "",
        done: false,
        priority: 0,
        project_id: 1,
        related_tasks: { parenttask: [{ id: 10 }] },
      },
      {
        id: 12,
        title: "Новый сабтаск из Cima",
        description: "",
        done: false,
        priority: 0,
        project_id: 1,
        related_tasks: { parenttask: [{ id: 10 }] },
      },
      {
        id: 20,
        title: "Новый родитель из Vikunja",
        description: "",
        done: false,
        priority: 0,
        project_id: 2,
      },
      {
        id: 21,
        title: "Его сабтаск",
        description: "",
        done: false,
        priority: 0,
        project_id: 2,
        related_tasks: { parenttask: [{ id: 20 }] },
      },
    ];

    const api = new VikunjaApiClient("https://vikunja.example.com", "tk_test_123");
    api.fetchProjects = jest.fn().mockResolvedValue(projects);
    api.fetchAllTasks = jest.fn().mockResolvedValue(remoteTasks);
    api.addTaskRelation = jest.fn().mockResolvedValue(undefined);
    api.updateTask = jest.fn();

    const settings = makeSettings({
      lastSyncedTasks: {
        "10": {
          title: "Существующий родитель",
          done: false,
          dueDate: null,
          priority: 0,
          projectId: 1,
          filePath: "Notes.md",
          updatedAt: "2026-12-10T00:00:00Z",
        },
        "11": {
          title: "Уже есть локально",
          done: false,
          dueDate: null,
          priority: 0,
          projectId: 1,
          parentId: 10,
          filePath: "Notes.md",
          updatedAt: "2026-12-10T00:00:00Z",
        },
      },
    });

    const saveSettings = jest.fn().mockResolvedValue(undefined);
    const engine = new VikunjaSyncEngine({ vault } as any, api, () => settings, saveSettings);

    const report = await engine.syncNow();
    expect(report.errors).toEqual([]);
    expect(report.createdLocal).toBe(3);

    const notesLines = vault.getContent("Notes.md")!.split("\n");
    expect(notesLines[0]).toContain("%%[vikunja_id:: 10]%%");
    expect(notesLines[1]).toContain("%%[vikunja_id:: 11]%%");
    expect(notesLines[2]).toMatch(/^ {2}- \[ \] Новый сабтаск из Cima .*%%\[vikunja_id:: 12\]%%$/);
    expect(notesLines[3]).toBe("- [ ] Следующая задача");

    const workLines = vault.getContent("Vikunja/Работа.md")!.trim().split("\n");
    expect(workLines[0]).toBe("# Работа");
    expect(workLines[2]).toMatch(/^- \[ \] Новый родитель из Vikunja .*%%\[vikunja_id:: 20\]%%$/);
    expect(workLines[3]).toMatch(/^ {2}- \[ \] Его сабтаск .*%%\[vikunja_id:: 21\]%%$/);
  });
});
