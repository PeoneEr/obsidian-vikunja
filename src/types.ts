export interface VikunjaProject {
  id: number;
  title: string;
  identifier?: string;
  is_archived?: boolean;
  parent_project_id?: number;
}

export interface VikunjaTaskRelationStub {
  id: number;
}

export interface VikunjaTask {
  id: number;
  title: string;
  description: string;
  done: boolean;
  done_at?: string | null;
  due_date?: string | null;
  priority: number;
  project_id: number;
  updated?: string;
  created?: string;
  related_tasks?: Record<string, VikunjaTaskRelationStub[]>;
}

export interface TaskSyncSnapshot {
  title: string;
  done: boolean;
  dueDate: string | null;
  priority: number;
  projectId: number;
  parentId?: number | null;
  filePath: string;
  updatedAt: string;
}

export interface VikunjaPluginSettings {
  serverUrl: string;
  apiToken: string;
  syncIntervalSeconds: number;
  syncTag: string;
  fullVaultSync: boolean;
  defaultProjectId: number;
  tasksFolder: string;
  filePerProject: boolean;
  singleFileName: string;
  showTaskLink: boolean;
  addObsidianBacklink: boolean;
  syncOnFileSave: boolean;
  excludedFolders: string;
  pullNewTasksFromVikunja: boolean;
  lastSyncedTasks: Record<string, TaskSyncSnapshot>;
}

export const DEFAULT_SETTINGS: VikunjaPluginSettings = {
  serverUrl: "",
  apiToken: "",
  syncIntervalSeconds: 300,
  syncTag: "#vikunja",
  fullVaultSync: false,
  defaultProjectId: 0,
  tasksFolder: "Vikunja",
  filePerProject: true,
  singleFileName: "Vikunja Tasks.md",
  showTaskLink: true,
  addObsidianBacklink: true,
  syncOnFileSave: true,
  excludedFolders: "Templates, .trash",
  pullNewTasksFromVikunja: true,
  lastSyncedTasks: {},
};

export interface ParsedTaskLine {
  lineIndex: number;
  rawLine: string;
  indent: string;
  bullet: string;
  done: boolean;
  title: string;
  vikunjaId: number | null;
  dueDate: string | null; // YYYY-MM-DD
  dueTime: string | null; // HH:mm
  doneDate: string | null; // YYYY-MM-DD
  priority: number;
  tags: string[];
  projectHint: string | null;
  hasSyncTag: boolean;
}

export interface SyncReport {
  createdRemote: number;
  updatedRemote: number;
  updatedLocal: number;
  createdLocal: number;
  errors: string[];
}
