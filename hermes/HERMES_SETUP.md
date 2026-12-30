# Connecting `supervision` with Hermes & Obsidian

This guide explains how to connect **Hermes** (as your research & briefing agent), **Obsidian** (one dedicated vault per project), and **any dev/creative repository** using `supervision`.

---

## Architecture Overview

```text
Repo (server or laptop)
   │  Local path OR rclone (WebDAV / alias / Drive / S3)
   ▼
<VAULT_ROOT>/
 ├── <PersonalVault>/                 # Personal notes (strictly separate)
 └── projects/
      ├── INDEX.md                    # Central registry of all Project Brains
      └── <ProjectName>-Brain/        # Dedicated Obsidian vault per project
           ├── .hermes.md             # Read-only briefing rules for Hermes
           ├── 01..05.md              # Auto-synced from Git repo (read-only)
           ├── HOME.md                # Obsidian landing dashboard
           ├── Proposals.base         # Obsidian Bases view (Pending vs. Processed)
           ├── notes/                 # Freeform research + Proposal Template.md
           └── inbox/                 # Hermes writes proposals here
                └── processed/        # Archived automatically on `brain:pull`
```

---

## One-Time Server Setup (Automated Plug-and-Play)

Run the included setup helper to preview and apply all one-time Hermes wiring automatically:

```bash
# 1. Preview what will be configured (safe dry run):
node hermes/setup-hermes.mjs

# 2. Apply changes (creates /vault/projects/.hermes.md, INDEX.md, personal vault pointer,
#    and safely patches HERMES_WRITE_SAFE_ROOT with a .bak backup):
node hermes/setup-hermes.mjs --apply
```

If `HERMES_WRITE_SAFE_ROOT` was updated, redeploy/restart your Hermes container once (e.g., in Coolify or `docker compose up -d`). You will never need to restart Hermes again for future projects!

---

## Manual Reference (What `setup-hermes.mjs` Configures)

### 1. Mount & Allowlist `/vault/projects` in Hermes

Mount your shared vault root into Hermes (`<host-vault-root>:/vault`) and add `/vault/projects` once to `HERMES_WRITE_SAFE_ROOT`:

```yaml
environment:
  - HERMES_WRITE_SAFE_ROOT=/opt/data:/vault/<PersonalVault>:/vault/projects
```

Why this is ideal:
- You **never** need to edit Docker Compose or restart Hermes when spinning up a new project.
- `01..05.md` are always regenerated from Git via `sync-notebook.mjs`, and `.hermes.md` instructs Hermes to treat them as strictly read-only.
- *(Optional maximum-isolation alternative: instead of `/vault/projects`, list explicit `.../inbox` and `.../notes` paths per project in `HERMES_WRITE_SAFE_ROOT`.)*

### 2. Install the Hermes Skill

Copy [skills/project-brain-manager/SKILL.md](./skills/project-brain-manager/SKILL.md) into your Hermes skills directory.

In your personal vault's `.hermes.md`, add one line:

```markdown
- Dev/creative Project Brains live under `/vault/projects/` — check `/vault/projects/INDEX.md` before creating or saving project notes.
```

### 3. Configure Sync Transport (Pick One — Never Per Project)

`sync-notebook.mjs` auto-detects your transport from `SUPERVISION_BRAIN_TARGET` in each repo's `.env`:

- **Option A — Local folder (zero `rclone` needed):**
  Works directly with Obsidian Sync, iCloud, Syncthing, Dropbox, or when coding directly on the same machine as your vaults.
  ```bash
  SUPERVISION_BRAIN_TARGET="/path/to/vault/projects/MyProject-Brain"
  ```

- **Option B — `rclone` alias (on the server hosting your vaults):**
  Configure once in `~/.config/rclone/rclone.conf`:
  ```ini
  [myvault]
  type = alias
  remote = /path/to/vault
  ```
  Then every project simply sets:
  ```bash
  SUPERVISION_BRAIN_TARGET="myvault:projects/MyProject-Brain"
  ```

- **Option C — `rclone` WebDAV (from a remote laptop to your self-hosted WebDAV server):**
  Configure once (e.g. `rclone config` -> `webdav`, naming the remote `myvault`). Every project then uses the exact same `SUPERVISION_BRAIN_TARGET="myvault:projects/MyProject-Brain"` with **zero per-project `rclone` changes**.

---

## Two Ways to Start a New Project

1. **Code-first:** Run the `supervision` LLM bootstrap prompt in a new/existing repo with `--brain myvault:projects/MyProject-Brain` and `--init-vault`. The vault, `.hermes.md`, `Proposals.base`, and `INDEX.md` entry are created automatically.
2. **Idea-first (inside Hermes):** Message Hermes *"Create a new Project Brain for MyProject"*. Brainstorm and save proposals in Obsidian first; later, when you start the repo, point `supervision` at `myvault:projects/MyProject-Brain` and run `brain:pull` to bring your initial proposals straight into `docs/research/`.
