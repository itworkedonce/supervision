# Upgrading `supervision` in an Existing Project

`supervision` cleanly separates **managed engine scripts** from **project-owned context**:

- **Managed (safe to refresh):** `scripts/doc-lint.mjs`, `scripts/sync-notebook.mjs`, and `templateVersion` in `supervision.config.json`.
- **Project-owned (never overwritten on upgrade):** `AGENTS.md`, `CLAUDE.md`, `.agents/rules/*`, `docs/*`, and your custom settings in `supervision.config.json`.

## Upgrade Steps (For Humans or LLM Agents)

Fastest (zero-clone via `bunx` or `npx`):

```bash
bunx github:itworkedonce/supervision#main upgrade
# or: npx github:itworkedonce/supervision#main upgrade
```

Or via temporary git clone:

```bash
git clone --depth 1 https://github.com/itworkedonce/supervision.git /tmp/supervision
node /tmp/supervision/bin/supervision.mjs upgrade --target .
rm -rf /tmp/supervision
```

Then verify:

```bash
bunx github:itworkedonce/supervision#main doctor
```

## Promoting a Project Stage (`seed` -> `active` -> `mature`)

As a project grows from early exploration into structured development:

```bash
bunx github:itworkedonce/supervision#main promote --to active
```

This non-destructively scaffolds `.agents/rules/architecture.md`, `docs/ARCHITECTURE.md`, and `docs/plans/README.md`, links them in `docs/INDEX.md`, updates `supervision.config.json`, and verifies `doc-lint`. Then ask your coding agent to fill in settled architecture decisions and run `brain:sync` — `02-architecture-and-contracts.md` will automatically appear in your Obsidian Project Brain!
