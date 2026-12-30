# supervision

A stack-agnostic, progressive AI development workflow and bidirectional **Obsidian Project Brain** template — designed to be installed into any new or existing project with a single LLM prompt.

Works equally well for **Vite + TypeScript** apps, **Python / ComfyUI** projects, or **non-technical creative & research** projects, with **zero runtime dependencies** in the core engine.

---

## Quick Start (One-Prompt Install)

Open any coding agent (Claude Code, T3 Code, Antigravity, Codex, Cursor) inside your target project folder and paste:

```text
Install my supervision AI workflow from https://github.com/itworkedonce/supervision.
Read INSTALL.md in that repo and follow it step by step for this project.
Project name: <MyProject>
Stage: seed (or active)
Obsidian vault target: <~/Obsidian/MyProject-Brain or myremote:projects/MyProject-Brain>
Packs: <vite-ts,visual-audit | python | none>
```

Want to upgrade engine scripts later without touching your project's docs or rules?

```text
Follow UPGRADE.md from https://github.com/itworkedonce/supervision to upgrade supervision scripts in this repo.
```

---

## How `supervision` Works

### 1. Progressive 4-Tier Context (No Premature Boilerplate)

You don't need to know your full architecture on Day 0. `supervision` grows with your project across 3 stages (`seed` -> `active` -> `mature`):

| Tier | Files | Purpose | Required When |
| --- | --- | --- | --- |
| **Tier 1** | `AGENTS.md` (`<= 120` lines) + `CLAUDE.md` (`@AGENTS.md`) | Always-loaded working contract, turn cadence, guardrails, verification gate. | Day 0 (`seed`) |
| **Tier 2** | `.agents/rules/*.md` | Deep domain & stack invariants kept out of Tier 1. | `active` / `mature` |
| **Tier 3** | `.agents/skills/*/SKILL.md` | Repeatable runbooks (`verify-and-ship`, `notebook-sync`, etc.). | Day 0 (`seed`) |
| **Tier 4** | `docs/INDEX.md`, `ROADMAP.md`, `research/`, `ARCHITECTURE.md`, `plans/` | Living docs, active plans, and `proposed -> adopted \| superseded` research notes. | Minimal at `seed`, full at `active` |

**The Graduation Rule (when ideas become immutable guidance):**
- **Exploring?** Keep it in Obsidian `notes/` or `inbox/` (`docs/research/`, `status: proposed`). Never lock guesses into `AGENTS.md`.
- **Decided & built?** Flip to `status: adopted` and summarize in `docs/ROADMAP.md` / `docs/ARCHITECTURE.md`.
- **Non-negotiable or burned you twice?** Promote it to a 1-line guardrail in `AGENTS.md` or `.agents/rules/`.

### 2. Bidirectional Obsidian Project Brain (One Vault per Project)

`scripts/sync-notebook.mjs` connects each project to its own dedicated Obsidian vault:

- **Outbound (`sync`):** Compiles high-signal Markdown bundles (`01..05.md`) with git metadata and syncs them into the vault (automatically skipping `02-architecture-and-contracts.md` at `seed` stage until architecture exists).
- **Inbound (`--pull`):** Pulls proposals from `<vault>/inbox/*.md` into `docs/research/<slug>.md` and archives them to `<vault>/inbox/processed/`, keeping manual `notes/` untouched.
- **Vault Scaffolder (`--init-vault`):** Creates `inbox/`, `inbox/processed/`, `notes/`, `.hermes.md`, `Proposals.base` (Obsidian Bases Pending vs. Processed table), `notes/Proposal Template.md`, `HOME.md`, and registers the vault in `<parent>/INDEX.md`.
- **Open, Agnostic Transport (auto-detected from `SUPERVISION_BRAIN_TARGET`):**
  - **Local folder** (`~/Obsidian/MyProject-Brain` or `/path/to/vault`) — zero external tools; works with Obsidian Sync, iCloud, Syncthing, Dropbox, or local mounts.
  - **`rclone` remote** (`myremote:projects/MyProject-Brain`) — works with WebDAV, Google Drive, S3, or local `rclone` aliases.

### 3. Wired Guardrails & Optional Packs

Core scripts (`scripts/doc-lint.mjs` & `scripts/sync-notebook.mjs`) require only **Node 20+** or **Bun** and zero external packages. Add optional packs as needed:

| Pack | What It Adds |
| --- | --- |
| `vite-ts` | `.oxlintrc.json`, `.prettierrc.json`, `commitlint.config.js`, `.husky/` hooks, `lint-staged`, `verify:fast` & `verify:all` scripts |
| `python` | `Makefile` (`verify-fast` / `verify-all` with `ruff` + `pytest`) and `.agents/rules/python.md` (great for ComfyUI nodes & Python tools) |
| `visual-audit` | Opt-in browser/UI visual verification skill |
| `upstream-audit` | Watermarked upstream git fork diff tracker (`scripts/check-upstream.mjs` + skill) |
| `github-ci` | GitHub Actions workflow enforcing `doc-lint` on pushes and PRs |

### 4. Hermes Research Agent Integration (`hermes/`)

If you use [Hermes](https://github.com/NousResearch/hermes-agent) as your research & briefing manager, see [hermes/HERMES_SETUP.md](./hermes/HERMES_SETUP.md) and drop [hermes/skills/project-brain-manager/SKILL.md](./hermes/skills/project-brain-manager/SKILL.md) into Hermes so you can even spin up new Project Brain vaults from Hermes **before a repository exists**.

---

## Manual CLI Usage

```bash
node bin/install.mjs \
  --target /path/to/my-project \
  --name "My Project" \
  --stage seed \
  --packs vite-ts,github-ci \
  --brain ~/Obsidian/MyProject-Brain \
  --init-vault
```

Run `node bin/install.mjs --help` for all options.

## License

MIT
