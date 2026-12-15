import { ParsedTaskLine, VikunjaProject, VikunjaTask } from "./types";

const TASK_LINE_RE = /^(\s*)([-*])\s+\[([ xX])\]\s+(.*)$/;
const VIKUNJA_ID_RE = /%%\[vikunja_id::\s*(\d+)\]%%/g;
const LINK_RE = /\[🔗\]\((https?:\/\/[^\s)]+)\)/g;
const DUE_DATE_RE = /(?:📅|🗓️)\s*(\d{4}-\d{2}-\d{2})/g;
const DUE_TIME_RE = /⏰\s*(\d{2}:\d{2})/g;
const DONE_DATE_RE = /✅\s*(\d{4}-\d{2}-\d{2})/g;
const TAG_RE = /(^|\s)(#[\p{L}\p{N}_/-]+)/gu;

const PRIORITY_FROM_EMOJI: Record<string, number> = {
  "🔺": 5,
  "⏫": 4,
  "🔼": 3,
  "🔽": 1,
};

export function priorityToEmoji(priority: number): string {
  if (priority >= 5) return "🔺";
  if (priority === 4) return "⏫";
  if (priority === 3) return "🔼";
  if (priority === 1) return "🔽";
  return "";
}

export function isZeroIsoDate(iso?: string | null): boolean {
  if (!iso) return true;
  return iso.startsWith("0001-01-01") || iso.startsWith("0000-01-01");
}

export function splitIsoDueDate(iso?: string | null): { dueDate: string | null; dueTime: string | null } {
  if (isZeroIsoDate(iso) || !iso) {
    return { dueDate: null, dueTime: null };
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { dueDate: null, dueTime: null };
  }
  const yyyy = String(d.getFullYear());
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  const hasExplicitTime = d.getHours() !== 0 || d.getMinutes() !== 0;
  return {
    dueDate: `${yyyy}-${mm}-${dd}`,
    dueTime: hasExplicitTime ? `${hh}:${min}` : null,
  };
}

export function combineDateTimeToIso(dueDate: string | null, dueTime: string | null): string | null {
  if (!dueDate) {
    return "0001-01-01T00:00:00Z";
  }
  const [y, m, d] = dueDate.split("-").map((v) => parseInt(v, 10));
  if (!y || !m || !d) return null;
  let hh = 0;
  let mm = 0;
  if (dueTime) {
    const [hStr, mStr] = dueTime.split(":");
    hh = parseInt(hStr, 10) || 0;
    mm = parseInt(mStr, 10) || 0;
  }
  const localDate = new Date(y, m - 1, d, hh, mm, 0, 0);
  return localDate.toISOString();
}

export function parseTaskLine(
  rawLine: string,
  lineIndex: number,
  syncTag: string
): ParsedTaskLine | null {
  const match = rawLine.match(TASK_LINE_RE);
  if (!match) return null;

  const [, indent, bullet, checkChar, restRaw] = match;
  const done = checkChar.toLowerCase() === "x";

  let working = restRaw;

  let vikunjaId: number | null = null;
  working = working.replace(VIKUNJA_ID_RE, (_, idStr: string) => {
    vikunjaId = parseInt(idStr, 10);
    return "";
  });

  working = working.replace(LINK_RE, "");

  let dueDate: string | null = null;
  working = working.replace(DUE_DATE_RE, (_, dateStr: string) => {
    dueDate = dateStr;
    return "";
  });

  let dueTime: string | null = null;
  working = working.replace(DUE_TIME_RE, (_, timeStr: string) => {
    dueTime = timeStr;
    return "";
  });

  let doneDate: string | null = null;
  working = working.replace(DONE_DATE_RE, (_, dateStr: string) => {
    doneDate = dateStr;
    return "";
  });

  let priority = 0;
  for (const [emoji, val] of Object.entries(PRIORITY_FROM_EMOJI)) {
    if (working.includes(emoji)) {
      priority = val;
      working = working.split(emoji).join("");
    }
  }

  const normalizedSyncTag = normalizeTag(syncTag);
  const tags: string[] = [];
  let hasSyncTag = false;
  let projectHint: string | null = null;

  working = working.replace(TAG_RE, (full: string, leading: string, tag: string) => {
    const lower = tag.toLowerCase();
    if (normalizedSyncTag && lower === normalizedSyncTag) {
      hasSyncTag = true;
      return leading;
    }
    if (lower.startsWith("#project/")) {
      projectHint = tag.slice("#project/".length).trim();
      return leading;
    }
    tags.push(tag);
    return full;
  });

  const title = working.replace(/\s{2,}/g, " ").trim();
  if (!title) return null;

  return {
    lineIndex,
    rawLine,
    indent,
    bullet,
    done,
    title,
    vikunjaId,
    dueDate,
    dueTime,
    doneDate,
    priority,
    tags,
    projectHint,
    hasSyncTag,
  };
}

export function normalizeTag(tag: string): string {
  const trimmed = tag.trim().toLowerCase();
  if (!trimmed) return "";
  return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
}

export interface FormatTaskOptions {
  indent?: string;
  bullet?: string;
  done: boolean;
  title: string;
  vikunjaId: number;
  priority: number;
  dueDate: string | null;
  dueTime: string | null;
  doneDate?: string | null;
  syncTag?: string;
  showTaskLink: boolean;
  serverUrl: string;
}

export function formatTaskLine(opts: FormatTaskOptions): string {
  const indent = opts.indent ?? "";
  const bullet = opts.bullet ?? "-";
  const check = opts.done ? "x" : " ";
  const parts: string[] = [`${indent}${bullet} [${check}] ${opts.title.trim()}`];

  const prioEmoji = priorityToEmoji(opts.priority);
  if (prioEmoji) {
    parts.push(prioEmoji);
  }
  if (opts.dueDate) {
    parts.push(`📅 ${opts.dueDate}`);
    if (opts.dueTime) {
      parts.push(`⏰ ${opts.dueTime}`);
    }
  }
  if (opts.done && opts.doneDate) {
    parts.push(`✅ ${opts.doneDate}`);
  }
  if (opts.syncTag) {
    const tag = opts.syncTag.startsWith("#") ? opts.syncTag : `#${opts.syncTag}`;
    parts.push(tag);
  }
  if (opts.showTaskLink && opts.serverUrl) {
    const cleanUrl = opts.serverUrl.replace(/\/+$/, "");
    parts.push(`[🔗](${cleanUrl}/tasks/${opts.vikunjaId})`);
  }
  parts.push(`%%[vikunja_id:: ${opts.vikunjaId}]%%`);

  return parts.join(" ");
}

export function todayYYYYMMDD(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function buildObsidianDeepLink(vaultName: string, filePath: string): string {
  return `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(filePath)}`;
}

export function injectObsidianBacklink(description: string, vaultName: string, filePath: string): string {
  const deepLink = buildObsidianDeepLink(vaultName, filePath);
  const marker = "obsidian://open?";
  if (description.includes(marker)) {
    return description;
  }
  const clean = description.trim();
  const linkHTML = `<p>Obsidian: <a href="${deepLink}">${filePath}</a></p>`;
  return clean ? `${clean}\n${linkHTML}` : linkHTML;
}

export function resolveProjectIdFromHint(
  hint: string | null,
  projects: VikunjaProject[],
  fallbackProjectId: number
): number {
  if (!hint) return fallbackProjectId;
  const lower = hint.trim().toLowerCase();
  const matched = projects.find(
    (p) =>
      p.title.trim().toLowerCase() === lower ||
      (p.identifier ?? "").trim().toLowerCase() === lower
  );
  return matched?.id ?? fallbackProjectId;
}

export function indentWidth(indent: string): number {
  let width = 0;
  for (const ch of indent) {
    width += ch === "\t" ? 2 : 1;
  }
  return width;
}

export function getParentTaskId(task: VikunjaTask): number | null {
  const parents = task.related_tasks?.parenttask;
  if (Array.isArray(parents) && parents.length > 0 && typeof parents[0]?.id === "number") {
    return parents[0].id;
  }
  return null;
}

export function normalizeRemoteTaskComparable(task: VikunjaTask): {
  title: string;
  done: boolean;
  dueDate: string | null;
  dueTime: string | null;
  priority: number;
} {
  const { dueDate, dueTime } = splitIsoDueDate(task.due_date);
  return {
    title: task.title.trim(),
    done: Boolean(task.done),
    dueDate,
    dueTime,
    priority: task.priority ?? 0,
  };
}
