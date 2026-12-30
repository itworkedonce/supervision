---
name: notebook-sync
description: Synchronizes repository documentation with the dedicated Obsidian Project Brain (via local path / Obsidian Sync or rclone) and pulls/promotes proposals from the vault inbox into docs/research/. Activate when syncing docs outbound, initializing a vault, or checking the Obsidian inbox for new proposals.
---

# Project Brain & Obsidian Sync

## Outbound (Repo -> Obsidian Project Brain)

1. Ensure `AGENTS.md`, `.agents/rules/*`, `docs/ROADMAP.md`, and (once active) `docs/ARCHITECTURE.md` & `docs/plans/*` reflect current reality.
2. Preview compiled bundles locally in `.notebook-bundle/` with:
   `{{SYNC_CMD}} --dry-run`
3. Push bundles to the project's Obsidian vault with:
   `{{SYNC_CMD}}`

## Inbound (Obsidian Vault `inbox/` -> Repo `docs/research/`)

1. When asked to **check inbox / Obsidian / Hermes for new proposals**, run:
   `{{PULL_CMD}}`
   This pulls top-level `.md` files from `<vault>/inbox/` into `docs/research/<slug>.md` and archives them to `<vault>/inbox/processed/` so they are never re-pulled.
2. Read any `NEW` or `UPDATED` files in `docs/research/`, verify frontmatter (`topic`, `date`, `status: proposed`), and link new docs in `docs/INDEX.md`.
3. Run `{{DOC_LINT_CMD}}`, then summarize the proposal(s) and propose a concise implementation plan if the user wants to act on one.

## Proposal & Context Graduation Lifecycle

- **Iterating (`status: proposed`):** Never edit `AGENTS.md`, `.agents/rules/`, or `docs/ARCHITECTURE.md` mid-exploration.
- **Shipped (`status: adopted`):** Flip `status` to `adopted`, update `docs/ROADMAP.md` (and `docs/ARCHITECTURE.md` / `.agents/rules/` only if architecture or invariants changed), and run `{{SYNC_CMD}}`.
- **Discarded (`status: superseded`):** Flip `status` to `superseded` with a 1–2 line reason (so future agents avoid re-proposing the dead end) or delete + unlink from `docs/INDEX.md`, then run `{{SYNC_CMD}}`.

## Gotchas

- **Never commit `.notebook-bundle/`:** Generated output only; keep gitignored.
- **Preserve manual vault notes:** Only the compiled `01..05.md` reference files update in place; `inbox/` and `notes/` remain untouched.
- **Stage-aware bundles:** At `seed` stage, `02-architecture-and-contracts.md` is omitted automatically until `docs/ARCHITECTURE.md` or contracts exist.
