import { App, TFile } from "obsidian";
import { VikunjaApiClient } from "./api";
import {
  combineDateTimeToIso,
  formatTaskLine,
  getParentTaskId,
  indentWidth,
  injectObsidianBacklink,
  normalizeRemoteTaskComparable,
  parseTaskLine,
  resolveProjectIdFromHint,
  splitIsoDueDate,
  todayYYYYMMDD,
} from "./parser";
import {
  SyncReport,
  TaskSyncSnapshot,
  VikunjaPluginSettings,
  VikunjaProject,
  VikunjaTask,
} from "./types";

export class VikunjaSyncEngine {
  private app: App;
  private api: VikunjaApiClient;
  private getSettings: () => VikunjaPluginSettings;
  private saveSettings: () => Promise<void>;
  private onWritePath: (path: string) => void;
  private syncing = false;

  constructor(
    app: App,
    api: VikunjaApiClient,
    getSettings: () => VikunjaPluginSettings,
    saveSettings: () => Promise<void>,
    onWritePath: (path: string) => void = () => {}
  ) {
    this.app = app;
    this.api = api;
    this.getSettings = getSettings;
    this.saveSettings = saveSettings;
    this.onWritePath = onWritePath;
  }

  get isSyncing(): boolean {
    return this.syncing;
  }

  async syncNow(): Promise<SyncReport> {
    if (this.syncing) {
      return { createdRemote: 0, updatedRemote: 0, updatedLocal: 0, createdLocal: 0, errors: [] };
    }
    this.syncing = true;
    const report: SyncReport = {
      createdRemote: 0,
      updatedRemote: 0,
      updatedLocal: 0,
      createdLocal: 0,
      errors: [],
    };

    try {
      const settings = this.getSettings();
      this.api.updateCredentials(settings.serverUrl, settings.apiToken);

      const projects = await this.api.fetchProjects();
      const remoteTasks = await this.api.fetchAllTasks();
      const remoteById = new Map<number, VikunjaTask>(remoteTasks.map((t) => [t.id, t]));
      const projectById = new Map<number, VikunjaProject>(projects.map((p) => [p.id, p]));

      const fallbackProjectId =
        settings.defaultProjectId > 0 && projectById.has(settings.defaultProjectId)
          ? settings.defaultProjectId
          : VikunjaApiClient.resolveInboxProjectId(projects);

      const excluded = settings.excludedFolders
        .split(",")
        .map((s) => s.trim().replace(/\/+$/, ""))
        .filter(Boolean);

      const seenTaskIds = new Set<number>();
      const taskLocations = new Map<number, { filePath: string; lineIndex: number; indent: string }>();
      const files = this.app.vault.getMarkdownFiles();
      const vaultName = this.app.vault.getName();

      for (const file of files) {
        if (excluded.some((prefix) => file.path === prefix || file.path.startsWith(`${prefix}/`))) {
          continue;
        }

        let content: string;
        try {
          content = await this.app.vault.read(file);
        } catch (err) {
          report.errors.push(`${file.path}: ${String(err)}`);
          continue;
        }

        const lines = content.split("\n");
        let fileModified = false;
        const parentStack: Array<{ indentWidth: number; taskId: number; projectId: number }> = [];

        for (let i = 0; i < lines.length; i++) {
          const parsed = parseTaskLine(lines[i], i, settings.syncTag);
          if (!parsed) {
            if (lines[i].trim() !== "") {
              const leadingWs = lines[i].match(/^(\s*)/)?.[1] ?? "";
              const lineWidth = indentWidth(leadingWs);
              while (
                parentStack.length > 0 &&
                parentStack[parentStack.length - 1].indentWidth >= lineWidth
              ) {
                parentStack.pop();
              }
            }
            continue;
          }

          const currentIndentWidth = indentWidth(parsed.indent);
          while (
            parentStack.length > 0 &&
            parentStack[parentStack.length - 1].indentWidth >= currentIndentWidth
          ) {
            parentStack.pop();
          }
          const parentEntry =
            parentStack.length > 0 ? parentStack[parentStack.length - 1] : null;

          if (parsed.vikunjaId === null) {
            if (!parsed.hasSyncTag && !settings.fullVaultSync && !parentEntry) {
              continue;
            }

            try {
              const targetProjectId = resolveProjectIdFromHint(
                parsed.projectHint,
                projects,
                parentEntry ? parentEntry.projectId : fallbackProjectId
              );
              const description = settings.addObsidianBacklink
                ? injectObsidianBacklink("", vaultName, file.path)
                : "";
              const created = await this.api.createTask(targetProjectId, {
                title: parsed.title,
                done: parsed.done,
                due_date: parsed.dueDate
                  ? combineDateTimeToIso(parsed.dueDate, parsed.dueTime)
                  : undefined,
                priority: parsed.priority,
                description: description || undefined,
              });

              if (parentEntry) {
                await this.api.addTaskRelation(created.id, parentEntry.taskId, "parenttask");
              }

              seenTaskIds.add(created.id);
              taskLocations.set(created.id, {
                filePath: file.path,
                lineIndex: i,
                indent: parsed.indent,
              });
              parentStack.push({
                indentWidth: currentIndentWidth,
                taskId: created.id,
                projectId: targetProjectId,
              });

              const remoteDue = splitIsoDueDate(created.due_date);
              const updatedLine = formatTaskLine({
                indent: parsed.indent,
                bullet: parsed.bullet,
                done: parsed.done,
                title: created.title,
                vikunjaId: created.id,
                priority: created.priority ?? parsed.priority,
                dueDate: parsed.dueDate ?? remoteDue.dueDate,
                dueTime: parsed.dueTime ?? remoteDue.dueTime,
                doneDate: parsed.done ? parsed.doneDate ?? todayYYYYMMDD() : null,
                syncTag: parsed.hasSyncTag ? settings.syncTag : undefined,
                showTaskLink: settings.showTaskLink,
                serverUrl: this.api.baseWebUrl,
              });

              if (updatedLine !== lines[i]) {
                lines[i] = updatedLine;
                fileModified = true;
              }

              settings.lastSyncedTasks[String(created.id)] = this.makeSnapshot(
                created,
                file.path,
                parentEntry?.taskId ?? null
              );
              report.createdRemote += 1;
            } catch (err) {
              report.errors.push(`Create "${parsed.title}": ${String(err)}`);
            }
            continue;
          }

          const taskId = parsed.vikunjaId;
          seenTaskIds.add(taskId);
          taskLocations.set(taskId, {
            filePath: file.path,
            lineIndex: i,
            indent: parsed.indent,
          });
          const remote = remoteById.get(taskId);
          if (!remote) {
            continue;
          }

          parentStack.push({
            indentWidth: currentIndentWidth,
            taskId,
            projectId: remote.project_id,
          });

          const existingRemoteParentId = getParentTaskId(remote);
          const effectiveParentId = parentEntry?.taskId ?? existingRemoteParentId;
          if (parentEntry && existingRemoteParentId !== parentEntry.taskId) {
            try {
              await this.api.addTaskRelation(taskId, parentEntry.taskId, "parenttask");
            } catch (err) {
              report.errors.push(`Relation #${taskId} -> #${parentEntry.taskId}: ${String(err)}`);
            }
          }

          const snap = settings.lastSyncedTasks[String(taskId)];
          const localDue = combineLocalDueKey(parsed.dueDate, parsed.dueTime);
          const remoteComp = normalizeRemoteTaskComparable(remote);
          const remoteDue = combineLocalDueKey(remoteComp.dueDate, remoteComp.dueTime);

          const localMatchesRemote =
            parsed.title === remoteComp.title &&
            parsed.done === remoteComp.done &&
            localDue === remoteDue &&
            parsed.priority === remoteComp.priority;

          if (localMatchesRemote) {
            settings.lastSyncedTasks[String(taskId)] = this.makeSnapshot(
              remote,
              file.path,
              effectiveParentId
            );
            continue;
          }

          const localChanged = snap
            ? parsed.title !== snap.title ||
              parsed.done !== snap.done ||
              localDue !== snap.dueDate ||
              parsed.priority !== snap.priority
            : parsed.done !== remoteComp.done || localDue !== remoteDue;

          const remoteChanged = snap
            ? remoteComp.title !== snap.title ||
              remoteComp.done !== snap.done ||
              remoteDue !== snap.dueDate ||
              remoteComp.priority !== snap.priority
            : true;

          const pushLocal =
            (localChanged && !remoteChanged) ||
            (localChanged && remoteChanged && !(remoteComp.done && !parsed.done));

          try {
            if (pushLocal) {
              const targetDescription = settings.addObsidianBacklink
                ? injectObsidianBacklink(remote.description ?? "", vaultName, file.path)
                : remote.description;

              const updatedRemote = await this.api.updateTask(taskId, {
                title: parsed.title,
                done: parsed.done,
                due_date: combineDateTimeToIso(parsed.dueDate, parsed.dueTime),
                priority: parsed.priority,
                description:
                  targetDescription !== remote.description ? targetDescription : undefined,
              });

              const syncedLine = formatTaskLine({
                indent: parsed.indent,
                bullet: parsed.bullet,
                done: updatedRemote.done,
                title: updatedRemote.title,
                vikunjaId: updatedRemote.id,
                priority: updatedRemote.priority ?? parsed.priority,
                dueDate: parsed.dueDate,
                dueTime: parsed.dueTime,
                doneDate: updatedRemote.done ? parsed.doneDate ?? todayYYYYMMDD() : null,
                syncTag: parsed.hasSyncTag ? settings.syncTag : undefined,
                showTaskLink: settings.showTaskLink,
                serverUrl: this.api.baseWebUrl,
              });
              if (syncedLine !== lines[i]) {
                lines[i] = syncedLine;
                fileModified = true;
              }
              settings.lastSyncedTasks[String(taskId)] = this.makeSnapshot(
                updatedRemote,
                file.path,
                effectiveParentId
              );
              report.updatedRemote += 1;
            } else {
              const updatedLine = formatTaskLine({
                indent: parsed.indent,
                bullet: parsed.bullet,
                done: remoteComp.done,
                title: remoteComp.title,
                vikunjaId: remote.id,
                priority: remoteComp.priority,
                dueDate: remoteComp.dueDate,
                dueTime: remoteComp.dueTime,
                doneDate: remoteComp.done ? parsed.doneDate ?? todayYYYYMMDD() : null,
                syncTag: parsed.hasSyncTag ? settings.syncTag : undefined,
                showTaskLink: settings.showTaskLink,
                serverUrl: this.api.baseWebUrl,
              });
              if (updatedLine !== lines[i]) {
                lines[i] = updatedLine;
                fileModified = true;
                report.updatedLocal += 1;
              }
              settings.lastSyncedTasks[String(taskId)] = this.makeSnapshot(
                remote,
                file.path,
                effectiveParentId
              );
            }
          } catch (err) {
            report.errors.push(`Task #${taskId}: ${String(err)}`);
          }
        }

        if (fileModified) {
          this.onWritePath(file.path);
          await this.app.vault.modify(file, lines.join("\n"));
        }
      }

      if (settings.pullNewTasksFromVikunja) {
        const parentByTaskId = new Map<number, number>();
        for (const remote of remoteTasks) {
          const pid = getParentTaskId(remote);
          if (pid !== null) {
            parentByTaskId.set(remote.id, pid);
          }
          const subs = remote.related_tasks?.subtask;
          if (Array.isArray(subs)) {
            for (const sub of subs) {
              if (typeof sub?.id === "number" && !parentByTaskId.has(sub.id)) {
                parentByTaskId.set(sub.id, remote.id);
              }
            }
          }
        }

        const unseenOpenChildren = new Map<number, VikunjaTask[]>();
        for (const remote of remoteTasks) {
          if (remote.done || seenTaskIds.has(remote.id)) continue;
          const pid = parentByTaskId.get(remote.id);
          if (pid === undefined) continue;
          const parentExistsInVault = taskLocations.has(pid);
          const parentIsOpenRemote = remoteById.has(pid) && !remoteById.get(pid)!.done;
          if (parentExistsInVault || parentIsOpenRemote) {
            const list = unseenOpenChildren.get(pid) ?? [];
            list.push(remote);
            unseenOpenChildren.set(pid, list);
          }
        }

        const handledPullIds = new Set<number>();
        const renderSubtree = (
          task: VikunjaTask,
          indent: string
        ): { lines: string[]; tasks: VikunjaTask[] } => {
          if (handledPullIds.has(task.id)) {
            return { lines: [], tasks: [] };
          }
          handledPullIds.add(task.id);
          const due = splitIsoDueDate(task.due_date);
          const formatted = formatTaskLine({
            indent,
            done: false,
            title: task.title,
            vikunjaId: task.id,
            priority: task.priority ?? 0,
            dueDate: due.dueDate,
            dueTime: due.dueTime,
            syncTag: settings.syncTag,
            showTaskLink: settings.showTaskLink,
            serverUrl: this.api.baseWebUrl,
          });
          const outLines: string[] = [formatted];
          const outTasks: VikunjaTask[] = [task];
          const children = unseenOpenChildren.get(task.id) ?? [];
          for (const child of children) {
            const sub = renderSubtree(child, `${indent}  `);
            outLines.push(...sub.lines);
            outTasks.push(...sub.tasks);
          }
          return { lines: outLines, tasks: outTasks };
        };

        // Case A: insert unseen open subtasks directly under already-synced parents in existing files
        const insertionsByFile = new Map<
          string,
          Array<{ lineIndex: number; parentIndentWidth: number; lines: string[]; tasks: VikunjaTask[] }>
        >();
        for (const [parentId, loc] of taskLocations.entries()) {
          const children = unseenOpenChildren.get(parentId);
          if (!children || children.length === 0) continue;
          const childIndent = `${loc.indent}  `;
          const collectedLines: string[] = [];
          const collectedTasks: VikunjaTask[] = [];
          for (const child of children) {
            const sub = renderSubtree(child, childIndent);
            collectedLines.push(...sub.lines);
            collectedTasks.push(...sub.tasks);
          }
          if (collectedLines.length === 0) continue;
          const fileInsertions = insertionsByFile.get(loc.filePath) ?? [];
          fileInsertions.push({
            lineIndex: loc.lineIndex,
            parentIndentWidth: indentWidth(loc.indent),
            lines: collectedLines,
            tasks: collectedTasks,
          });
          insertionsByFile.set(loc.filePath, fileInsertions);
        }

        for (const [path, insertions] of insertionsByFile.entries()) {
          const existing = this.app.vault.getAbstractFileByPath(path);
          if (!(existing instanceof TFile)) continue;
          const oldText = await this.app.vault.read(existing);
          const fileLines = oldText.split("\n");
          insertions.sort((a, b) => b.lineIndex - a.lineIndex);
          for (const ins of insertions) {
            let insertAt = ins.lineIndex + 1;
            while (insertAt < fileLines.length) {
              const nextLine = fileLines[insertAt];
              if (nextLine.trim() === "") break;
              const nextLeading = nextLine.match(/^(\s*)/)?.[1] ?? "";
              if (indentWidth(nextLeading) <= ins.parentIndentWidth) break;
              insertAt += 1;
            }
            fileLines.splice(insertAt, 0, ...ins.lines);
          }
          this.onWritePath(path);
          await this.app.vault.modify(existing, fileLines.join("\n"));

          for (const ins of insertions) {
            for (const task of ins.tasks) {
              settings.lastSyncedTasks[String(task.id)] = this.makeSnapshot(
                task,
                path,
                parentByTaskId.get(task.id) ?? null
              );
              report.createdLocal += 1;
            }
          }
        }

        // Case B: pull remaining unseen open root tasks (and their unseen open subtrees)
        const additionsByFile = new Map<
          string,
          { header: string; lines: string[]; tasks: VikunjaTask[] }
        >();

        for (const remote of remoteTasks) {
          if (remote.done || seenTaskIds.has(remote.id) || handledPullIds.has(remote.id)) continue;

          const pid = parentByTaskId.get(remote.id);
          if (pid !== undefined) {
            const parentRemote = remoteById.get(pid);
            if (parentRemote && !parentRemote.done && !seenTaskIds.has(pid)) {
              // Will be emitted under its parent
              continue;
            }
          }

          const project = projectById.get(remote.project_id);
          const projectTitle = project?.title ?? "Inbox";
          const targetPath = this.resolveTargetFilePath(settings, projectTitle);
          const rendered = renderSubtree(remote, "");
          if (rendered.lines.length === 0) continue;

          const bucket = additionsByFile.get(targetPath) ?? {
            header: settings.filePerProject ? `# ${projectTitle}\n\n` : "# Задачи Vikunja\n\n",
            lines: [],
            tasks: [],
          };
          bucket.lines.push(...rendered.lines);
          bucket.tasks.push(...rendered.tasks);
          additionsByFile.set(targetPath, bucket);
        }

        for (const [path, bucket] of additionsByFile.entries()) {
          await this.ensureParentFolder(path);
          const existing = this.app.vault.getAbstractFileByPath(path);
          if (existing instanceof TFile) {
            const oldText = await this.app.vault.read(existing);
            const sep = oldText.endsWith("\n") || oldText === "" ? "" : "\n";
            this.onWritePath(path);
            await this.app.vault.modify(existing, `${oldText}${sep}${bucket.lines.join("\n")}\n`);
          } else if (!existing) {
            this.onWritePath(path);
            await this.app.vault.create(path, `${bucket.header}${bucket.lines.join("\n")}\n`);
          }

          for (const task of bucket.tasks) {
            settings.lastSyncedTasks[String(task.id)] = this.makeSnapshot(
              task,
              path,
              parentByTaskId.get(task.id) ?? null
            );
            report.createdLocal += 1;
          }
        }
      }

      await this.saveSettings();
    } catch (err) {
      report.errors.push(String(err));
    } finally {
      this.syncing = false;
    }

    return report;
  }

  private resolveTargetFilePath(settings: VikunjaPluginSettings, projectTitle: string): string {
    const folder = settings.tasksFolder.trim().replace(/^\/+|\/+$/g, "");
    const safeProject = sanitizeFileName(projectTitle) || "Inbox";
    const fileName = settings.filePerProject
      ? `${safeProject}.md`
      : settings.singleFileName.trim().endsWith(".md")
        ? settings.singleFileName.trim()
        : `${settings.singleFileName.trim() || "Vikunja Tasks"}.md`;
    return folder ? `${folder}/${fileName}` : fileName;
  }

  private async ensureParentFolder(filePath: string): Promise<void> {
    const parts = filePath.split("/");
    parts.pop();
    if (parts.length === 0) return;

    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      const existing = this.app.vault.getAbstractFileByPath(current);
      if (!existing) {
        await this.app.vault.createFolder(current);
      }
    }
  }

  private makeSnapshot(
    task: VikunjaTask,
    filePath: string,
    parentId: number | null = null
  ): TaskSyncSnapshot {
    const comp = normalizeRemoteTaskComparable(task);
    return {
      title: comp.title,
      done: comp.done,
      dueDate: combineLocalDueKey(comp.dueDate, comp.dueTime),
      priority: comp.priority,
      projectId: task.project_id,
      parentId,
      filePath,
      updatedAt: task.updated ?? new Date().toISOString(),
    };
  }
}

function combineLocalDueKey(dueDate: string | null, dueTime: string | null): string | null {
  if (!dueDate) return null;
  return dueTime ? `${dueDate}T${dueTime}` : dueDate;
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "-").trim();
}
