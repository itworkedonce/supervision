# Upgrading `supervision` in an Existing Project

`supervision` cleanly separates **managed engine scripts** from **project-owned context**:

- **Managed (safe to refresh):** `scripts/doc-lint.mjs`, `scripts/sync-notebook.mjs`, and `templateVersion` in `supervision.config.json`.
- **Project-owned (never overwritten on upgrade):** `AGENTS.md`, `CLAUDE.md`, `.agents/rules/*`, `docs/*`, and your custom settings in `supervision.config.json`.

## Upgrade Steps (For Humans or LLM Agents)

```bash
git clone --depth 1 https://github.com/itworkedonce/supervision.git /tmp/supervision
node /tmp/supervision/bin/install.mjs --target . --upgrade
rm -rf /tmp/supervision
```

Then verify:

```bash
node scripts/doc-lint.mjs
node scripts/sync-notebook.mjs --dry-run
```

## Promoting a Project Stage (`seed` -> `active` -> `mature`)

As a project grows from early exploration into structured development:

1. Change `"stage": "seed"` to `"stage": "active"` (or `"mature"`) in `supervision.config.json`.
2. Ask your coding agent to distill settled decisions from `docs/research/` into:
   - `.agents/rules/architecture.md`
   - `docs/ARCHITECTURE.md`
   - `docs/plans/README.md`
3. Link `ARCHITECTURE.md` and `plans/README.md` in `docs/INDEX.md`.
4. Run `node scripts/doc-lint.mjs` and `node scripts/sync-notebook.mjs` — `02-architecture-and-contracts.md` will automatically appear in your Obsidian Project Brain!
