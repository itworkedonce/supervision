---
name: project-brain-manager
description: Discovers active per-project Obsidian Project Brain vaults via /vault/projects/INDEX.md, creates new Project Brain vaults on command (with .hermes.md, Proposals.base, Proposal Template, inbox/, and notes/), and saves structured proposals to the right project inbox. Activate when asked to list project brains, create a new project vault, or save a proposal to a project's inbox.
---

# Project Brain Manager (Hermes Skill)

## Vault Layout Convention

- Personal Obsidian vault stays strictly separate from dev/creative projects.
- Project Brain vaults live under `/vault/projects/<ProjectName>-Brain/` (plus any legacy top-level project vaults listed in `/vault/projects/INDEX.md`).
- `/vault/projects/INDEX.md` is the canonical registry of all active Project Brains.

## 1. Discovering Existing Project Brains

1. Read `/vault/projects/INDEX.md` (and check `/vault/projects/` if the index does not exist yet).
2. Before discussing or saving notes for a project, read that vault's `BRAIN_RULES.md` (or `.hermes.md`) and its `01..05.md` reference files (whichever exist for its current stage).
3. Treat `01..05.md`, `BRAIN_RULES.md`, and `.hermes.md` as **strictly read-only** — they are owned by the project's repository (`supervision`).

## 2. Creating a New Project Brain Vault (Before or Alongside a Repo)

When the user says **"Create a new Project Brain for `<Name>`"** (or similar):

1. Normalize the folder name as `<Name>-Brain` under `/vault/projects/` (e.g., `/vault/projects/Acme-Brain/`).
2. Create these folders:
   - `/vault/projects/<Name>-Brain/inbox/`
   - `/vault/projects/<Name>-Brain/inbox/processed/`
   - `/vault/projects/<Name>-Brain/notes/`
3. Create these starter files (do **not** overwrite if they already exist):
   - **`BRAIN_RULES.md`** — Project vault rules: `/vault/projects/<Name>-Brain` boundary, `01..05.md` strictly read-only, freeform notes in `notes/`, actionable proposals in `inbox/<kebab-case-topic>.md` (`status: proposed`), always confirm saved paths.
   - **`.hermes.md`** — Short Hermes entrypoint pointing straight to `BRAIN_RULES.md` and listing the vault's `inbox/` and `notes/` paths.
   - **`Proposals.base`** — Obsidian Bases table with two views: **Pending Inbox** (`file.inFolder("inbox")` excluding `inbox/processed` and `README.md`) and **Processed** (`file.inFolder("inbox/processed")` excluding `README.md`).
   - **`notes/Proposal Template.md`** — Obsidian proposal template (`{{title}}`, `{{date}}`, `status: proposed`) with sections: `Context`, `External Sources`, `Proposal / Influence on <Name>`, `Target Files / Scope`.
   - **`HOME.md`** — Quick dashboard linking `01..05.md`, `BRAIN_RULES`, `Proposals.base`, `inbox/`, and `notes/`.
4. Register the new vault in `/vault/projects/INDEX.md` (with status `idea-only`, creating the table if it does not exist).
5. Reply to the user with:
   - The created vault path: `/vault/projects/<Name>-Brain`
   - The sync target to hand to their coding agent when installing `supervision`:
     `<your-rclone-remote>:projects/<Name>-Brain` (or local path)
   - The WebDAV subfolder for connecting Obsidian (`projects/<Name>-Brain`).

## 3. Saving Notes & Proposals

- **Freeform notes / brainstorms:** Save under `/vault/projects/<Name>-Brain/notes/`.
- **Actionable proposals ("save in `<Name>` inbox"):**
  - Write directly as a top-level file `/vault/projects/<Name>-Brain/inbox/<kebab-case-topic>.md` (never inside subfolders, never named `README.md`).
  - Always include YAML frontmatter (`topic`, `date`, `status: proposed`).
  - Confirm the full file path so the user can tell their coding agent **"Check inbox for new proposals"**.
- Never delete vault files without listing them first and getting approval.
