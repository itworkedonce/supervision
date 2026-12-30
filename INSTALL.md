# Installing `supervision` via an LLM Coding Agent

> This file is a deterministic playbook designed to be read and executed directly by any coding agent (Claude Code, T3 Code, Antigravity, Codex, Cursor, etc.).

## Step 1 — Auto-Detect Environment & Ask Only What's Missing

Before running the scaffolder, inspect the current working directory (`TARGET_DIR`) and local environment:

1. Check whether the directory is **empty / greenfield** or an **existing project**.
2. Auto-detect stack & packs:
   - `package.json` + `vite.config.*` / `tsconfig.json` -> suggest pack `vite-ts` (and `visual-audit` if it has a frontend UI).
   - `pyproject.toml` / `requirements.txt` / ComfyUI custom node (`__init__.py` with `NODE_CLASS_MAPPINGS`) -> suggest pack `python`.
   - Non-tech / research / writing / creative project -> use **no stack pack** (`seed` stage, zero dependencies).
   - Fork tracking an upstream repo -> optionally add pack `upstream-audit`.
3. Auto-detect Obsidian & optional bot environment:
   - Check `rclone listremotes` (if installed) to see if a remote vault is already configured.
   - Check if `~/vault` or a Hermes compose file (`~/coolify-hermes.yml`, `~/docker-compose.hermes.yml`) exists.
4. **Friendly Guided Interview (only if the user didn't already specify these):**
   Keep questions short, plain-English, and jargon-free — ask in **one single message**:
   - **Project name** (default: folder name) and **stage** (`seed` for new/exploratory vs. `active` for existing code).
   - **Obsidian vault choice:**
     1. Local folder / Obsidian Sync (e.g., `~/Obsidian/<Name>-Brain` — zero extra tools)
     2. Existing `rclone` remote (if detected, suggest `<remote>:projects/<Name>-Brain`)
     3. Skip Obsidian for now
   - *(Only if Hermes is detected or mentioned)* Whether to enable the optional `hermes` pack and run the one-time Hermes multi-vault setup (`hermes/setup-hermes.mjs`).

## Step 2 — Run the Deterministic Scaffolder

Use `bunx` / `npx` directly (or clone `supervision` to `/tmp/supervision` if offline/preferred):

```bash
bunx github:itworkedonce/supervision#main init \
  --target . \
  --name "<ProjectName>" \
  --stage "<seed|active|mature>" \
  --packs "<comma-separated-packs-or-omit>" \
  --brain "<BRAIN_TARGET-or-omit>"
```

*(Add `--install-deps` if the user wants `vite-ts` guardrail packages installed immediately. Fallback without `bunx`: `git clone --depth 1 https://github.com/itworkedonce/supervision.git /tmp/supervision && node /tmp/supervision/bin/supervision.mjs init ...` — keep `/tmp/supervision` until Step 5 if running `hermes-setup` in Step 4.)*

Notes:
- `bin/install.mjs` is **non-destructive**: it will never overwrite existing user-authored `AGENTS.md`, `docs/*`, or code files unless `--force` is passed.
- It uses only built-in `node:*` modules (Node 20+ or Bun) and installs zero runtime dependencies.

## Step 3 — Tailor the Semantic Context (The LLM Value-Add)

Never leave placeholder text behind. Based on your inspection of the target repo:

1. **Edit `AGENTS.md`** (must remain `<= 120` lines):
   - Fill in **Project Map** with the real directories, entrypoints, and purpose of the repo.
   - Add only **real, verified guardrails** (never invent fake rules at `seed` stage).
   - Confirm **Verification Gate** commands actually match the project's scripts (`package.json`, `Makefile`, or `node scripts/doc-lint.mjs`).
2. **Edit `docs/ROADMAP.md`**:
   - Capture the user's current goal, next milestones, and any open conceptual questions.
3. **If `stage` is `active` or `mature`**:
   - Fill in `.agents/rules/architecture.md` with actual stack & boundary invariants observed in the repo.
   - Fill in `docs/ARCHITECTURE.md` with the real topology and data flow.
   - Populate `brain.repoMapDirs` and `brain.bundles.contractFiles` in `supervision.config.json` if the project has key directories or contract/schema files worth surfacing in Obsidian.
4. **If the `vite-ts` pack was selected** and `package.json` exists:
   - Check whether `oxlint`, `prettier`, `husky`, `lint-staged`, and `@commitlint/*` are already installed. Ask before running `bun add -d` / `npm install -D` if the user didn't explicitly ask to install packages.

## Step 4 — Initialize the Dedicated Obsidian Vault (and Optional One-Time Hermes Setup)

If `BRAIN_TARGET` was provided, run:

```bash
node scripts/sync-notebook.mjs --init-vault
```

This creates the project's isolated Obsidian vault structure (`inbox/`, `inbox/processed/`, `notes/`, `BRAIN_RULES.md`, `Proposals.base`, `notes/Proposal Template.md`, `HOME.md`) without overwriting any existing vault files. If the optional `hermes` pack is enabled, it also writes `.hermes.md`, registers the vault in `<parent>/INDEX.md`, and **automatically creates the project inside Hermes's `projects.db`** (when a local Hermes Docker container or `projects.db` is present).

**If the user enabled the `hermes` pack and has not wired `/vault/projects` yet:**
Run `node /tmp/supervision/hermes/setup-hermes.mjs` (preview first, then `--apply` after showing the plan to the user).

## Step 5 — Clean Up, Verify & Report

Clean up the temporary clone (`rm -rf /tmp/supervision`), then run all checks and report only observed outputs:

```bash
node scripts/doc-lint.mjs
node scripts/sync-notebook.mjs --dry-run
```

If `BRAIN_TARGET` is configured and reachable, also run `node scripts/sync-notebook.mjs` to push the initial `01..05.md` reference bundles to Obsidian.

Finish by presenting a brief checklist of:
- Files created/updated
- Selected stage & packs
- Verification results (`doc-lint` + bundle sizes)
- How to sync (`brain:sync` / `brain:pull`) and promote the project stage later.
