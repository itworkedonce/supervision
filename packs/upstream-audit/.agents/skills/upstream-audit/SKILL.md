---
name: upstream-audit
description: Fetches new commits and releases from an upstream git remote since the last audited watermark, evaluates each change against this project's architecture and roadmap, rates adoption priority (Tiers 1-4), and proposes an implementation plan. Activate when checking upstream updates or auditing a fork baseline.
---

# Upstream Audit & Adoption Planner

1. **Fetch the upstream digest:**
   Run `node scripts/check-upstream.mjs` to inspect commits on `upstream/<branch>` since the watermark stored in `.agents/skills/upstream-audit/state.json`.
   - Useful flags: `--since <sha-or-tag>`, `--no-fetch`, `--json`.
   - If `ahead_by === 0`, report that the project is up to date and stop.

2. **Ground against current project state:**
   - Read `docs/ROADMAP.md` and `docs/ARCHITECTURE.md` (if present).
   - Inspect actual diffs (`git show <sha>`) for non-trivial upstream commits before rating them.

3. **Rate each change (4-Tier Rubric):**
   - **Tier 1 — Must-Adopt:** Confirmed bugs, data-loss races, security fixes, or major perf fixes in shared code.
   - **Tier 2 — High-Value Polish:** Clean UX/DX improvements that fit this project's scope.
   - **Tier 3 — Conditional / Adapt:** Ideas to record in `docs/research/` or adapt selectively.
   - **Tier 4 — Skip / Out of Scope:** Changes tied to subsystems this project intentionally omitted.

4. **Advance the watermark after review:**
   Run `node scripts/check-upstream.mjs --mark --note "Summary of adopted/deferred items"`, then run `doc-lint` and sync the Project Brain if docs changed.
