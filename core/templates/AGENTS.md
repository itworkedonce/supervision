# {{PROJECT_NAME}} — Tier-1 Constitution

## Turn Workflow & Collaboration

- **Turn Cadence:** `1. Explore & Plan` -> `2. Scope & Implement` -> `3. Verify` -> `4. Checkpoint` (report only observed outputs and keep the working tree clean).
- **Model Routing:** Use a fast/standard model for routine edits and localized fixes; reserve frontier reasoning models for architectural, high-risk, or multi-part work.
- **Step-4 Checkpoint Habit (on meaningful features or decisions — skip for tiny fixes):**
  - Finished a milestone or changed direction? Update `docs/ROADMAP.md` (and Project Map below if top-level folders changed).
  - Locked in a stack/architecture decision or hit a recurring trap? Record a concise rule here or in `.agents/rules/`.
  - Still at `stage: "seed"` with real source code now? Offer to promote to `stage: "active"` (`docs/ARCHITECTURE.md` + `.agents/rules/architecture.md`).
  - Edited any doc or rule? Run `{{DOC_LINT_CMD}}` and `{{SYNC_CMD}}` so the Obsidian Project Brain stays fresh.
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
- **Lifecycle CLI (when asked to check health, promote, archive, or upgrade):** `bunx github:itworkedonce/supervision#main <doctor|promote|archive|upgrade>` (or `npx`).

## Progressive Disclosure

- `docs/INDEX.md` — Canonical documentation hub.
- `docs/ROADMAP.md` — Current goals, milestones, and active initiatives.
- `.agents/rules/` — Deep domain rules (added as project decisions crystallize).
- `.agents/skills/` — On-demand runbooks (`verify-and-ship`, `notebook-sync`).
