# supervision

A stack-agnostic, progressive AI development workflow and bidirectional **Obsidian Project Brain** template — designed to be installed into any new or existing project with a single LLM prompt.

Works equally well for **Vite + TypeScript** apps, **Python / ComfyUI** projects, or **non-technical creative & research** projects, with **zero runtime dependencies** in the core engine.

---

## Quick Start (One-Sentence LLM Install)

Open any coding agent (Claude Code, T3 Code, Antigravity, Codex, Cursor) inside your project folder and paste:

```text
Install supervision from https://github.com/itworkedonce/supervision.
Read INSTALL.md in that repo and guide me through setup for this project.
```

That's it — the agent auto-detects your stack, `rclone` remotes, and Obsidian/Hermes environment, asks only the 2–3 plain-English questions it can't guess, wires everything up, initializes your Obsidian vault, and verifies the setup.

*(Prefer a terminal? Run `bunx github:itworkedonce/supervision#main init --wizard` or `npx github:itworkedonce/supervision#main init --wizard`.)*

### Everyday CLI Commands (`bunx` / `npx` — Zero Install)

```bash
bunx github:itworkedonce/supervision#main init          # guided wizard or flags
bunx github:itworkedonce/supervision#main doctor        # health & drift audit (repo + Obsidian + Hermes)
bunx github:itworkedonce/supervision#main doctor --fix  # auto-repair safe mechanical issues
bunx github:itworkedonce/supervision#main promote       # cleanly promote seed -> active -> mature
bunx github:itworkedonce/supervision#main archive       # selectively retire Hermes / INDEX / vault / repo safely
bunx github:itworkedonce/supervision#main upgrade       # refresh engine scripts (never touches your docs)
bunx github:itworkedonce/supervision#main sync          # compile & sync 01..05.md to Obsidian
bunx github:itworkedonce/supervision#main pull          # pull proposals from Obsidian inbox/
bunx github:itworkedonce/supervision#main hermes-setup  # one-time Hermes multi-vault server wiring
```

*(Using `#main` ensures `bunx`/`npx` always fetches the latest release instead of an older cached copy. Works identically with `npx` on Node 20+.)*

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
- **Vault Scaffolder (`--init-vault`):** Creates `inbox/`, `inbox/processed/`, `notes/`, `BRAIN_RULES.md` (readable by humans or any research bot), `Proposals.base` (Obsidian Bases Pending vs. Processed table), `notes/Proposal Template.md`, and `HOME.md`.
- **Open, Agnostic Transport (auto-detected from `SUPERVISION_BRAIN_TARGET`):**
  - **Local folder / Obsidian Sync (default — zero external tools):** Point `SUPERVISION_BRAIN_TARGET` at any local vault folder (e.g. `~/Obsidian/MyProject-Brain`). Open it in Obsidian and optionally enable Obsidian Sync, iCloud, Syncthing, or Dropbox. No `rclone` or external bots required!
  - **`rclone` remote (optional):** Point at `myremote:projects/MyProject-Brain` for WebDAV, Google Drive, S3, or self-hosted vaults.

### 3. Wired Guardrails & Optional Packs

Core scripts (`scripts/doc-lint.mjs` & `scripts/sync-notebook.mjs`) require only **Node 20+** or **Bun** and zero external packages. Add optional packs as needed:

| Pack | What It Adds |
| --- | --- |
| `vite-ts` | `.oxlintrc.json`, `.prettierrc.json`, `commitlint.config.js`, `.husky/` hooks, `lint-staged`, `verify:fast` & `verify:all` scripts |
| `python` | `Makefile` (`verify-fast` / `verify-all` with `ruff` + `pytest`) and `.agents/rules/python.md` (great for ComfyUI nodes & Python tools) |
| `visual-audit` | Opt-in browser/UI visual verification skill |
| `upstream-audit` | Watermarked upstream git fork diff tracker (`scripts/check-upstream.mjs` + skill) |
| `github-ci` | GitHub Actions workflow enforcing `doc-lint` on pushes and PRs |
| `hermes` | Optional Hermes adapter: also generates `.hermes.md` in the vault and keeps `<parent>/INDEX.md` updated on sync |

### 4. Research Bots (100% Optional)

The Obsidian Project Brain works great **with no research bot at all** — read `01..05.md` in Obsidian on desktop/mobile, write proposals in `inbox/` using `notes/Proposal Template.md`, or feed `01..05.md` into Claude, ChatGPT, NotebookLM, or an Obsidian AI plugin.

If you *do* use [Hermes](https://github.com/NousResearch/hermes-agent), pass `--packs hermes` and run the plug-and-play one-time setup helper `node hermes/setup-hermes.mjs --apply` (see [hermes/HERMES_SETUP.md](./hermes/HERMES_SETUP.md)).

---

## Keeping a Project Healthy (`supervision doctor`)

Projects naturally drift after a few weeks of AI coding. Run `supervision doctor` (or tell your coding agent *"Run `supervision doctor` and help me clean up any warnings"*):

- **Repo & Context:** flags `AGENTS.md` bloat pressure (`> 75%` of line budget), unlinked docs, stale `status: proposed` notes (`> 30` days), lingering `docs/plans/`, `.gitignore` gaps, tracked `.env`/bundles, and `:Zone.Identifier` junk.
- **Obsidian Vault:** checks target reachability, missing starter files, unpulled proposals in `inbox/`, and stale `01..05.md` bundles.
- **Hermes (opt-in):** verifies live `HERMES_WRITE_SAFE_ROOT` write access and `projects.db` registration.
- **`--fix` mode:** auto-repairs safe mechanical issues (`.gitignore`, `:Zone.Identifier`, unlinked docs, missing vault files, stale `brain:sync`) while listing judgment calls (pruning `AGENTS.md`, retiring plans) for human/LLM review.

---

## Manual CLI Usage

```bash
bunx github:itworkedonce/supervision#main init \
  --target /path/to/my-project \
  --name "My Project" \
  --stage seed \
  --packs vite-ts,github-ci \
  --install-deps \
  --brain ~/Obsidian/MyProject-Brain \
  --init-vault
```

Run `bunx github:itworkedonce/supervision#main --help` for all commands and options.

## License

MIT
