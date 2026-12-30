# {{PROJECT_NAME}} — Tier-1 Constitution

## Turn Workflow & Collaboration

- **Turn Cadence:** `1. Explore & Plan` -> `2. Scope & Implement` -> `3. Verify` -> `4. Checkpoint` (report only observed outputs and keep the working tree clean).
- **Model Routing:** Use a fast/standard model for routine edits and localized fixes; reserve frontier reasoning models for architectural, high-risk, or multi-part work.
- **Graduation Rule (When Context Becomes Guidance):**
  - Exploring an idea? Keep it in Obsidian `notes/` or `inbox/` (`docs/research/`, `status: proposed`) — never lock speculative ideas into `AGENTS.md` or `.agents/rules/`.
  - Decided and built? Flip the research note to `status: adopted` and summarize in `docs/ROADMAP.md` (and `docs/ARCHITECTURE.md` once active).
  - Non-negotiable invariant or burned us twice? Promote it here as a concise guardrail or into `.agents/rules/`.

## Project Map

- **Summary:** {{PROJECT_SUMMARY}}
- **Key Locations:** _(Tailor during install or as the project grows)_

## Non-Negotiable Guardrails

- **No Secrets in Git:** Never commit `.env`, API keys, tokens, or credentials.
- **Clean Working Tree:** Never commit `.notebook-bundle/`, temporary outputs, or OS artifacts (`:Zone.Identifier`, `.DS_Store`).
- **Keep Tier 1 Lean:** Keep this file `<= 120` lines; move deep domain rules into `.agents/rules/`.

## Verification Gate

- **Routine Turns:** `{{VERIFY_FAST_CMD}}`
- **Before Merging / Releases:** `{{VERIFY_ALL_CMD}}`
- **Docs & Brain Sync:** Whenever `AGENTS.md`, `.agents/rules/*.md`, or `docs/**/*.md` changes, link new docs in `docs/INDEX.md`, run `{{DOC_LINT_CMD}}`, and run `{{SYNC_CMD}}`.

## Progressive Disclosure

- `docs/INDEX.md` — Canonical documentation hub.
- `docs/ROADMAP.md` — Current goals, milestones, and active initiatives.
- `.agents/rules/` — Deep domain rules (added as project decisions crystallize).
- `.agents/skills/` — On-demand runbooks (`verify-and-ship`, `notebook-sync`).
