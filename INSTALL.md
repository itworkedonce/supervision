# Installing `supervision` via an LLM Coding Agent

> This file is a deterministic playbook designed to be read and executed directly by any coding agent (Claude Code, T3 Code, Antigravity, Codex, Cursor, etc.).

## Step 1 — Inspect the Target Repository

Before running the scaffolder, inspect the current working directory (`TARGET_DIR`):

1. Check whether the directory is **empty / greenfield** or an **existing project**.
2. Detect the project type and tooling:
   - `package.json` + `vite.config.*` / `tsconfig.json` -> suggest pack `vite-ts` (and `visual-audit` if it has a frontend UI).
   - `pyproject.toml` / `requirements.txt` / ComfyUI custom node (`__init__.py` with `NODE_CLASS_MAPPINGS`) -> suggest pack `python`.
   - Non-tech / research / writing / creative project -> use **no stack pack** (`seed` stage, zero dependencies).
   - Fork tracking an upstream repo -> optionally add pack `upstream-audit`.
   - Local Obsidian / Obsidian Sync user -> no bot pack needed (just pass `--brain ~/Obsidian/<ProjectName>-Brain`).
   - Hermes research agent user -> optionally add pack `hermes`.
3. Choose the initial **maturity stage** (unless the user specified one):
   - **`seed`** (default for brand-new or non-tech projects): lean Tier-1 `AGENTS.md`, `ROADMAP.md`, and Obsidian `inbox/` loop — no premature architecture docs.
   - **`active`** (existing codebase with real directories and conventions): adds `.agents/rules/architecture.md`, `docs/ARCHITECTURE.md`, and `docs/plans/README.md`.
   - **`mature`** (large/production project with strict contracts and multi-phase gates).
4. Determine the **Obsidian Project Brain target** (`BRAIN_TARGET`), if provided by the user:
   - Local folder: e.g. `~/Obsidian/<ProjectName>-Brain`
   - `rclone` remote: e.g. `<remote>:projects/<ProjectName>-Brain`

## Step 2 — Run the Deterministic Scaffolder

Clone `supervision` to a temporary directory (if not already local) and run `bin/install.mjs`:

```bash
git clone --depth 1 https://github.com/itworkedonce/supervision.git /tmp/supervision
node /tmp/supervision/bin/install.mjs \
  --target . \
  --name "<ProjectName>" \
  --stage "<seed|active|mature>" \
  --packs "<comma-separated-packs-or-omit>" \
  --brain "<BRAIN_TARGET-or-omit>"
rm -rf /tmp/supervision
```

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

## Step 4 — Initialize the Dedicated Obsidian Vault (If `BRAIN_TARGET` Was Provided)

Run:

```bash
node scripts/sync-notebook.mjs --init-vault
```

This creates the project's isolated Obsidian vault structure (`inbox/`, `inbox/processed/`, `notes/`, `BRAIN_RULES.md`, `Proposals.base`, `notes/Proposal Template.md`, `HOME.md`) without overwriting any existing vault files. If the optional `hermes` pack is enabled, it also writes `.hermes.md` and registers the vault in `<parent>/INDEX.md`.

## Step 5 — Verify & Report

Run all checks and report only observed outputs:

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
