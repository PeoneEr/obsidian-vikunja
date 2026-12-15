# Vikunja Tasks Sync for Obsidian

Bidirectional task synchronization between Obsidian and self-hosted [Vikunja](https://vikunja.io/) — built around a lightweight tag & hidden-ID workflow inspired by TickTickSync.

## Features

- **Tag-based or full-vault sync** — tag any Markdown checklist with `#vikunja` (customizable), or toggle full-vault sync.
- **Obsidian Tasks compatible syntax**:
  - Status: `- [ ]` / `- [x]` with completion date `✅ YYYY-MM-DD`
  - Due date & time: `📅 YYYY-MM-DD` and optional `⏰ HH:mm`
  - Priorities: `🔺` (critical), `⏫` (high), `🔼` (medium), `🔽` (low)
  - Project routing: `#project/Work`
  - Hidden task ID tracking: `%%[vikunja_id:: 123]%%` + optional `[🔗](...)` web link
- **Subtasks (nested checklists)** — indented checkboxes under a synced parent task sync bidirectionally via Vikunja `parenttask` relations (preserving hierarchy on both push and pull).
- **Three-way conflict-safe reconciliation** — tracks last synced snapshots so offline edits on either side aren't silently clobbered.
- **Pull remote tasks into Markdown** — new tasks created in Vikunja (app, web, Siri, widgets) appear in `Vikunja/<Project>.md` or a single configured note.
- **Backlinks to Obsidian** — optionally adds an `obsidian://open?...` link inside Vikunja task descriptions.
- **Quick Add modal & commands** — create tasks with project, date, time, and priority from the Command Palette and optionally insert into the active note.

## Installation

### Option 1: Obsidian Community Plugins (recommended)
1. Open **Settings → Community plugins** in Obsidian (turn off Restricted mode if needed).
2. Click **Browse** and search for **Vikunja Tasks Sync**.
3. Click **Install**, then **Enable**.

### Option 2: BRAT (beta / early releases)
Add `PeoneEr/obsidian-vikunja` in Obsidian's **BRAT** plugin to install & receive release updates automatically.

### Option 3: Manual install from GitHub Releases
1. Download `main.js`, `manifest.json`, and `styles.css` from the latest [GitHub Release](https://github.com/PeoneEr/obsidian-vikunja/releases).
2. Place them into `<YourVault>/.obsidian/plugins/vikunja-tasks-sync/`.
3. Enable **Vikunja Tasks Sync** under **Settings → Community plugins**.

## Setup

1. Open **Settings → Vikunja Tasks Sync**.
2. Enter your **Vikunja Server URL** (e.g. `https://vikunja.example.com`) and **API Token** (`tk_...` generated in Vikunja Settings → API Tokens).
3. Click **Check connection & refresh projects** to verify connectivity and pick a default project.
4. Add `#vikunja` to any `- [ ] Task ...` line in your notes or click the ribbon check-square icon to sync.

## Requirements

- Vikunja `0.24+` with an API token (`tk_...`)
- Obsidian `1.4.0+` (desktop & mobile)

## License

MIT — see [LICENSE](LICENSE).
