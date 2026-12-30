---
name: verify-and-ship
description: Runs repository verification gates, checks formatting and documentation integrity, validates a clean working tree, and verifies commit hygiene before finishing a turn or shipping. Activate when wrapping up changes, preparing a commit or PR, or verifying docs.
---

# Verify and Ship

1. **Run the verification gate:**
   - Routine turns: `{{VERIFY_FAST_CMD}}`
   - Before merging / releases: `{{VERIFY_ALL_CMD}}`
   - Always run `{{DOC_LINT_CMD}}` and act on any smart warnings (stale brain sync, placeholders, or `seed` -> `active` promotion).

2. **Context & Stage Maintenance (for features, stack choices, or milestones — skip for tiny typo fixes):**
   - Did we ship a milestone or change focus? Update `docs/ROADMAP.md` (and `AGENTS.md` Project Map if top-level structure changed).
   - Did a real invariant or recurring trap emerge? Promote a concise rule into `AGENTS.md` or `.agents/rules/`.
   - Still at `stage: "seed"` with real source code now? Ask the user if they want to promote to `stage: "active"`.

3. **Sync the Obsidian Project Brain (if docs or rules changed):**
   - Link any new Markdown files in `docs/INDEX.md`.
   - Run `{{SYNC_CMD}}` to refresh the vault's `01..05.md` reference bundles.

4. **Verify a clean working tree (`git status`):**
   - Ensure no `.env`, `.notebook-bundle/`, temporary logs, or live runtime files are modified or staged.

5. **Check commit hygiene:**
   - Prefer concise Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`).

## Gotchas

- **Report observed outputs only:** Never claim a check passed unless you ran it after the final edit.
- **Keep `AGENTS.md` lean:** If `doc-lint` flags `AGENTS.md` over the line budget, move detailed prose into `.agents/rules/` or `docs/ARCHITECTURE.md` instead of raising the limit.
