import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import VikunjaSyncPlugin from "./main";
import { VikunjaProject } from "./types";

export class VikunjaSettingTab extends PluginSettingTab {
  plugin: VikunjaSyncPlugin;
  private cachedProjects: VikunjaProject[] = [];

  constructor(app: App, plugin: VikunjaSyncPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("Подключение").setHeading();

    new Setting(containerEl)
      .setName("URL сервера Vikunja")
      .setDesc("Например: https://vikunja.example.com")
      .addText((text) =>
        text
          .setPlaceholder("https://vikunja.example.com")
          .setValue(this.plugin.settings.serverUrl)
          .onChange(async (value) => {
            this.plugin.settings.serverUrl = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("API-токен (tk_...)")
      .setDesc("Персональный токен из настроек Vikunja.")
      .addText((text) => {
        text.inputEl.type = "password";
        text
          .setPlaceholder("tk_...")
          .setValue(this.plugin.settings.apiToken)
          .onChange(async (value) => {
            this.plugin.settings.apiToken = value.trim();
            await this.plugin.saveSettings();
          });
      });

    const testSetting = new Setting(containerEl)
      .setName("Проверка подключения")
      .setDesc("Проверить доступ к API и загрузить список проектов.");
    const statusEl = containerEl.createDiv({ cls: "vikunja-settings-status" });
    testSetting.addButton((btn) =>
      btn.setButtonText("Проверить и обновить проекты").setCta().onClick(async () => {
        statusEl.removeClass("is-error");
        statusEl.setText("Подключение...");
        try {
          this.plugin.api.updateCredentials(
            this.plugin.settings.serverUrl,
            this.plugin.settings.apiToken
          );
          const projects = await this.plugin.api.testConnection();
          this.cachedProjects = projects;
          statusEl.setText(`OK: найдено проектов — ${projects.length}`);
          new Notice(`Vikunja: подключено (${projects.length} проектов)`);
          this.display();
        } catch (err) {
          statusEl.addClass("is-error");
          statusEl.setText(`Ошибка: ${String(err)}`);
        }
      })
    );

    if (this.cachedProjects.length > 0) {
      new Setting(containerEl)
        .setName("Проект по умолчанию")
        .setDesc("Куда отправлять новые задачи без #project/...")
        .addDropdown((drop) => {
          drop.addOption("0", "Inbox (автоопределение)");
          for (const p of this.cachedProjects) {
            drop.addOption(String(p.id), p.title);
          }
          drop.setValue(String(this.plugin.settings.defaultProjectId));
          drop.onChange(async (val) => {
            this.plugin.settings.defaultProjectId = parseInt(val, 10) || 0;
            await this.plugin.saveSettings();
          });
        });
    }

    new Setting(containerEl).setName("Синхронизация").setHeading();

    new Setting(containerEl)
      .setName("Тег синхронизации")
      .setDesc("Строки с этим тегом (как #ticktick в TickTickSync) автоматически попадают в Vikunja.")
      .addText((text) =>
        text
          .setPlaceholder("#vikunja")
          .setValue(this.plugin.settings.syncTag)
          .onChange(async (val) => {
            this.plugin.settings.syncTag = val.trim() || "#vikunja";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Синхронизировать все чекбоксы хранилища")
      .setDesc("Если выключено — только задачи с тегом синхронизации или %%[vikunja_id:: ...]%%.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.fullVaultSync).onChange(async (val) => {
          this.plugin.settings.fullVaultSync = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Интервал автосинхронизации (сек)")
      .setDesc("0 — отключить таймер.")
      .addText((text) =>
        text
          .setPlaceholder("300")
          .setValue(String(this.plugin.settings.syncIntervalSeconds))
          .onChange(async (val) => {
            const parsed = parseInt(val, 10);
            this.plugin.settings.syncIntervalSeconds = Number.isNaN(parsed) ? 300 : Math.max(0, parsed);
            await this.plugin.saveSettings();
            this.plugin.restartSyncTimer();
          })
      );

    new Setting(containerEl)
      .setName("Автосинхронизация при изменении заметок")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.syncOnFileSave).onChange(async (val) => {
          this.plugin.settings.syncOnFileSave = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Загружать новые задачи из Vikunja")
      .setDesc("Новые задачи, созданные в приложении/через Siri, появятся в Obsidian.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.pullNewTasksFromVikunja).onChange(async (val) => {
          this.plugin.settings.pullNewTasksFromVikunja = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Папка для задач из Vikunja")
      .addText((text) =>
        text
          .setPlaceholder("Vikunja")
          .setValue(this.plugin.settings.tasksFolder)
          .onChange(async (val) => {
            this.plugin.settings.tasksFolder = val.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Отдельный файл на каждый проект")
      .setDesc("Если выключено — все новые задачи из Vikunja складываются в один файл.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.filePerProject).onChange(async (val) => {
          this.plugin.settings.filePerProject = val;
          await this.plugin.saveSettings();
          this.display();
        })
      );

    if (!this.plugin.settings.filePerProject) {
      new Setting(containerEl)
        .setName("Имя единого файла задач")
        .addText((text) =>
          text
            .setPlaceholder("Vikunja Tasks.md")
            .setValue(this.plugin.settings.singleFileName)
            .onChange(async (val) => {
              this.plugin.settings.singleFileName = val.trim() || "Vikunja Tasks.md";
              await this.plugin.saveSettings();
            })
        );
    }

    new Setting(containerEl)
      .setName("Показывать ссылку [🔗] на задачу")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showTaskLink).onChange(async (val) => {
          this.plugin.settings.showTaskLink = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Добавлять обратную ссылку obsidian:// в описание задачи")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.addObsidianBacklink).onChange(async (val) => {
          this.plugin.settings.addObsidianBacklink = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Исключённые папки (через запятую)")
      .addText((text) =>
        text
          .setPlaceholder("Templates, .trash")
          .setValue(this.plugin.settings.excludedFolders)
          .onChange(async (val) => {
            this.plugin.settings.excludedFolders = val;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Синхронизация вручную")
      .addButton((btn) =>
        btn.setButtonText("Синхронизировать сейчас").onClick(async () => {
          await this.plugin.runSync(true);
        })
      );
  }
}
