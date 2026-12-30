# Research Notes & Proposals (`docs/research/`)

Distilled findings and proposals promoted from the external **{{PROJECT_NAME}} Project Brain** (Obsidian vault) so decisions stay traceable alongside the project.

## Obsidian / Hermes Inbox Protocol ("Save in the Inbox")

> **Instructions for Hermes / Research Agents:** Treat `{{HERMES_VAULT_PATH}}/01..05.md` as read-only context. Save freeform notes in `{{HERMES_VAULT_PATH}}/notes/`. Whenever asked to **"save in the inbox"**, write a new top-level Markdown file at **`{{HERMES_VAULT_PATH}}/inbox/<kebab-case-topic>.md`** using the template below (`status: proposed`), then confirm the path so the user can tell their coding agent **"Check inbox for new proposals"**.

## Proposal Lifecycle (`proposed` -> `adopted` | `superseded`)

- **Iterating:** Keep `status: proposed`. Do not edit `AGENTS.md`, `.agents/rules/`, or `docs/ARCHITECTURE.md` mid-iteration.
- **Shipped:** Flip to `status: adopted`, update `docs/ROADMAP.md` (and `docs/ARCHITECTURE.md` / `.agents/rules/` only if invariants changed), and run `{{SYNC_CMD}}`.
- **Discarded:** Flip to `status: superseded` with a 1–2 line reason (so future agents avoid re-proposing the dead end) or delete + unlink from `docs/INDEX.md`, then run `{{SYNC_CMD}}`.

## Proposal Template

Pull proposals automatically with `{{PULL_CMD}}`:

```markdown
---
topic: <short-kebab-title>
date: YYYY-MM-DD
status: proposed
---

# <Topic Title>

## Context

Why this research was conducted and what question or problem it addresses.

## External Sources

- Source title / link and key takeaways.

## Proposal / Influence on {{PROJECT_NAME}}

Concrete proposal, trade-offs, and rejected alternatives.

## Target Files / Scope

- `path/or/area` — brief note on what changes or follows this decision.
```
