# Research Notes & Proposals (`docs/research/`)

Distilled findings and proposals promoted from the external **{{PROJECT_NAME}} Project Brain** (Obsidian vault) so decisions stay traceable alongside the project.

## Obsidian Inbox Protocol ("Save in the Inbox")

Works whether you author proposals **directly in Obsidian**, via an **Obsidian AI plugin**, **NotebookLM**, **Claude/ChatGPT**, or an autonomous research bot (such as Hermes):

- Treat `01..05.md` inside the Obsidian vault (`{{VAULT_PATH_LABEL}}`) as read-only repo context.
- Save freeform brainstorms and clippings in `notes/`.
- Save actionable proposals as top-level Markdown files in **`inbox/<kebab-case-topic>.md`** using the template below (`status: proposed`).
- Back in your coding agent, say **"Check inbox for new proposals"** (runs `{{PULL_CMD}}` and archives pulled files to `inbox/processed/`).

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
