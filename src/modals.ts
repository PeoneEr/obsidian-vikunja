import { App, MarkdownView, Modal, Notice, Setting } from "obsidian";
import { VikunjaApiClient } from "./api";
import {
  combineDateTimeToIso,
  formatTaskLine,
  injectObsidianBacklink,
  splitIsoDueDate,
} from "./parser";
import { VikunjaPluginSettings, VikunjaProject } from "./types";

export class QuickAddTaskModal extends Modal {
  private api: VikunjaApiClient;
  private settings: VikunjaPluginSettings;
  private projects: VikunjaProject[];
  private onCreated: () => Promise<void>;

  private title = "";
  private projectId: number;
  private dueDate = "";
  private dueTime = "";
  private priority = 0;
  private insertIntoActiveNote = true;

  constructor(
    app: App,
    api: VikunjaApiClient,
    settings: VikunjaPluginSettings,
    projects: VikunjaProject[],
    onCreated: () => Promise<void>
  ) {
    super(app);
    this.api = api;
    this.settings = settings;
    this.projects = projects;
    this.onCreated = onCreated;
    this.projectId =
      settings.defaultProjectId > 0
        ? settings.defaultProjectId
        : VikunjaApiClient.resolveInboxProjectId(projects);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("vikunja-quick-add-modal");
    contentEl.createEl("h3", { text: "Быстрая задача в Vikunja" });

    let titleInputEl: HTMLInputElement | null = null;

    new Setting(contentEl).setName("Задача").addText((text) => {
      titleInputEl = text.inputEl;
      text.setPlaceholder("Например: Купить молоко").onChange((v) => {
        this.title = v;
      });
      text.inputEl.addEventListener("keydown", (ev: KeyboardEvent) => {
        if (ev.key === "Enter" && !ev.shiftKey) {
          ev.preventDefault();
          void this.submit();
        }
      });
    });

    if (this.projects.length > 0) {
      new Setting(contentEl).setName("Проект").addDropdown((drop) => {
        for (const p of this.projects) {
          drop.addOption(String(p.id), p.title);
        }
        drop.setValue(String(this.projectId));
        drop.onChange((v) => {
          this.projectId = parseInt(v, 10) || this.projectId;
        });
      });
    }

    new Setting(contentEl).setName("Дата (YYYY-MM-DD)").addText((text) => {
      text.setPlaceholder("2026-12-08").onChange((v) => {
        this.dueDate = v.trim();
      });
    });

    new Setting(contentEl).setName("Время (HH:mm)").addText((text) => {
      text.setPlaceholder("19:00").onChange((v) => {
        this.dueTime = v.trim();
      });
    });

    new Setting(contentEl).setName("Приоритет").addDropdown((drop) => {
      drop.addOption("0", "Обычный");
      drop.addOption("1", "Низкий 🔽");
      drop.addOption("3", "Средний 🔼");
      drop.addOption("4", "Высокий ⏫");
      drop.addOption("5", "Критичный 🔺");
      drop.setValue("0");
      drop.onChange((v) => {
        this.priority = parseInt(v, 10) || 0;
      });
    });

    const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (activeView) {
      new Setting(contentEl)
        .setName("Вставить строку в текущую заметку")
        .addToggle((toggle) => {
          toggle.setValue(this.insertIntoActiveNote).onChange((v) => {
            this.insertIntoActiveNote = v;
          });
        });
    } else {
      this.insertIntoActiveNote = false;
    }

    const actions = contentEl.createDiv({ cls: "vikunja-quick-add-actions" });
    const cancelBtn = actions.createEl("button", { text: "Отмена" });
    cancelBtn.onclick = () => this.close();

    const submitBtn = actions.createEl("button", { text: "Создать", cls: "mod-cta" });
    submitBtn.onclick = () => void this.submit();

    window.setTimeout(() => titleInputEl?.focus(), 20);
  }

  private async submit(): Promise<void> {
    const cleanTitle = this.title.trim();
    if (!cleanTitle) {
      new Notice("Введите название задачи");
      return;
    }

    try {
      this.api.updateCredentials(this.settings.serverUrl, this.settings.apiToken);
      const activeFile = this.app.workspace.getActiveFile();
      const description =
        this.settings.addObsidianBacklink && activeFile
          ? injectObsidianBacklink("", this.app.vault.getName(), activeFile.path)
          : "";

      const dueIso = this.dueDate ? combineDateTimeToIso(this.dueDate, this.dueTime || null) : null;
      const created = await this.api.createTask(this.projectId, {
        title: cleanTitle,
        due_date: dueIso ?? undefined,
        priority: this.priority,
        description: description || undefined,
      });

      const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (this.insertIntoActiveNote && activeView?.editor) {
        const due = splitIsoDueDate(created.due_date);
        const line = formatTaskLine({
          done: false,
          title: created.title,
          vikunjaId: created.id,
          priority: created.priority ?? this.priority,
          dueDate: this.dueDate || due.dueDate,
          dueTime: (this.dueTime || due.dueTime) ?? null,
          syncTag: this.settings.syncTag,
          showTaskLink: this.settings.showTaskLink,
          serverUrl: this.api.baseWebUrl,
        });
        activeView.editor.replaceSelection(`${line}\n`);
      }

      new Notice(`Задача создана в Vikunja: ${created.title}`);
      this.close();
      await this.onCreated();
    } catch (err) {
      new Notice(`Ошибка Vikunja: ${String(err)}`);
    }
  }
}
