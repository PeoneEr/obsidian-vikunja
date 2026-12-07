import { Editor, MarkdownFileInfo, MarkdownView, Notice, Plugin, TAbstractFile, TFile } from "obsidian";
import { VikunjaApiClient } from "./api";
import { QuickAddTaskModal } from "./modals";
import { formatTaskLine, parseTaskLine } from "./parser";
import { VikunjaSettingTab } from "./settings";
import { VikunjaSyncEngine } from "./sync";
import { DEFAULT_SETTINGS, VikunjaPluginSettings, VikunjaProject } from "./types";

export default class VikunjaSyncPlugin extends Plugin {
  settings!: VikunjaPluginSettings;
  api!: VikunjaApiClient;
  syncEngine!: VikunjaSyncEngine;

  private statusBarItem!: HTMLElement;
  private syncTimerId: number | null = null;
  private fileSaveDebounceId: number | null = null;
  private suppressedWrites = new Map<string, number>();

  async onload(): Promise<void> {
    await this.loadSettings();

    this.api = new VikunjaApiClient(this.settings.serverUrl, this.settings.apiToken);
    this.syncEngine = new VikunjaSyncEngine(
      this.app,
      this.api,
      () => this.settings,
      () => this.saveSettings(),
      (path) => {
        this.suppressedWrites.set(path, Date.now());
      }
    );

    this.statusBarItem = this.addStatusBarItem();
    this.statusBarItem.addClass("vikunja-status-bar");
    this.statusBarItem.setText("Vikunja: готов");
    this.statusBarItem.onclick = () => {
      void this.runSync(true);
    };

    this.addRibbonIcon("check-square", "Синхронизировать с Vikunja", () => {
      void this.runSync(true);
    });

    this.addSettingTab(new VikunjaSettingTab(this.app, this));

    this.addCommand({
      id: "vikunja-sync-now",
      name: "Синхронизировать с Vikunja сейчас",
      callback: () => {
        void this.runSync(true);
      },
    });

    this.addCommand({
      id: "vikunja-quick-add",
      name: "Быстрая задача в Vikunja",
      callback: () => {
        void this.openQuickAddModal();
      },
    });

    this.addCommand({
      id: "vikunja-push-current-line",
      name: "Отправить текущую строку как задачу в Vikunja",
      editorCallback: (editor: Editor, view: MarkdownView | MarkdownFileInfo) => {
        void this.pushCurrentLine(editor, view);
      },
    });

    this.registerEvent(
      this.app.vault.on("modify", (file: TAbstractFile) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        if (!this.settings.syncOnFileSave || !this.settings.apiToken) return;

        const suppressedAt = this.suppressedWrites.get(file.path);
        if (suppressedAt && Date.now() - suppressedAt < 3000) {
          return;
        }

        if (this.fileSaveDebounceId !== null) {
          window.clearTimeout(this.fileSaveDebounceId);
        }
        this.fileSaveDebounceId = window.setTimeout(() => {
          void this.runSync(false);
        }, 4000);
      })
    );

    this.restartSyncTimer();
  }

  onunload(): void {
    if (this.syncTimerId !== null) {
      window.clearInterval(this.syncTimerId);
    }
    if (this.fileSaveDebounceId !== null) {
      window.clearTimeout(this.fileSaveDebounceId);
    }
  }

  async loadSettings(): Promise<void> {
    const loaded = (await this.loadData()) as Partial<VikunjaPluginSettings> | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded ?? {});
    if (!this.settings.lastSyncedTasks) {
      this.settings.lastSyncedTasks = {};
    }
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  restartSyncTimer(): void {
    if (this.syncTimerId !== null) {
      window.clearInterval(this.syncTimerId);
      this.syncTimerId = null;
    }
    if (this.settings.syncIntervalSeconds > 0) {
      const ms = this.settings.syncIntervalSeconds * 1000;
      this.syncTimerId = this.registerInterval(
        window.setInterval(() => {
          if (this.settings.apiToken) {
            void this.runSync(false);
          }
        }, ms)
      );
    }
  }

  async runSync(manual: boolean): Promise<void> {
    if (!this.settings.apiToken) {
      if (manual) {
        new Notice("Укажите API-токен в настройках плагина Vikunja Sync");
      }
      return;
    }

    this.statusBarItem.setText("Vikunja: синк...");
    const report = await this.syncEngine.syncNow();
    if (report.errors.length > 0) {
      this.statusBarItem.setText(`Vikunja: ошибки (${report.errors.length})`);
      if (manual) {
        new Notice(`Vikunja синк с ошибками: ${report.errors[0]}`);
      }
      return;
    }

    const total =
      report.createdRemote + report.updatedRemote + report.createdLocal + report.updatedLocal;
    this.statusBarItem.setText(
      total > 0 ? `Vikunja: синк +${total}` : "Vikunja: актуально"
    );
    if (manual) {
      new Notice(
        `Vikunja: ↑${report.createdRemote}/${report.updatedRemote} ↓${report.createdLocal}/${report.updatedLocal}`
      );
    }
  }

  private async openQuickAddModal(): Promise<void> {
    let projects: VikunjaProject[] = [];
    if (this.settings.apiToken) {
      this.api.updateCredentials(this.settings.serverUrl, this.settings.apiToken);
      try {
        projects = await this.api.fetchProjects();
      } catch {
        projects = [];
      }
    }
    new QuickAddTaskModal(this.app, this.api, this.settings, projects, async () => {
      await this.runSync(false);
    }).open();
  }

  private async pushCurrentLine(editor: Editor, view: MarkdownView | MarkdownFileInfo): Promise<void> {
    const cursor = editor.getCursor();
    const rawLine = editor.getLine(cursor.line);
    const parsed = parseTaskLine(rawLine, cursor.line, this.settings.syncTag);
    if (!parsed) {
      new Notice("Текущая строка не является задачей Markdown (- [ ] ...)");
      return;
    }
    if (parsed.vikunjaId !== null) {
      await this.runSync(true);
      return;
    }

    const updated = formatTaskLine({
      indent: parsed.indent,
      bullet: parsed.bullet,
      done: parsed.done,
      title: parsed.title,
      vikunjaId: 0,
      priority: parsed.priority,
      dueDate: parsed.dueDate,
      dueTime: parsed.dueTime,
      syncTag: this.settings.syncTag,
      showTaskLink: false,
      serverUrl: this.settings.serverUrl,
    }).replace("%%[vikunja_id:: 0]%%", "").trim();

    if (view.file) {
      editor.setLine(cursor.line, updated);
    }
    await this.runSync(true);
  }
}
