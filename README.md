# supervision

A bit of super vision for your agent, and a bit of supervision of your agent.

My coding agents kept starting every session with total amnesia, and my best ideas kept showing up away from the keyboard on my phone, where they either disappeared or derailed whatever I was building. I built `supervision` so thinking and building live in two separate, connected places.

### Thinking ↔ Building

```mermaid
flowchart LR
  subgraph O["Obsidian (1 small vault / project)"]
    B["01..05 briefings (read-only)"]
    N["notes/ (rough thoughts)"]
    I["inbox/ (ready ideas)"]
  end
  subgraph G["Git (project repo)"]
    R["docs/research/ (proposed -> adopted | superseded)"]
    A["AGENTS.md · .agents/ · docs/"]
  end
  I -- "pull" --> R
  R --> A
  A -- "sync" --> B
```

### How the Agent Is Guided

```mermaid
flowchart LR
  T["Every turn"] --> A["AGENTS.md (<= 120 lines, always loaded)"]
  A -- "only when needed" --> R[".agents/rules/ · .agents/skills/"]
  R --> C["Code + docs/"]
  C --> V["doc-lint + doctor (checks & nudges)"]
```

- **Obsidian (one small vault per project):** 4 or 5 read-only briefings (`01` to `05`) synced from Git, a `notes/` folder for rough thoughts, and an `inbox/` folder for proposals ready to build. Works solo or with a research bot (I use Hermes).
- **Git (the project repo):** Layered context instead of one giant prompt, `inbox/` pulls only when I ask, and `doc-lint` + `doctor` to catch drift automatically. New projects start light (`seed`) and add formal architecture once real code earns it (`promote`).

```text
AGENTS.md          # short constitution (<= 120 lines), always loaded
.agents/rules/     # stack and domain rules, loaded on demand
.agents/skills/    # repeatable runbooks (verify, sync, audits)
docs/              # INDEX.md, ROADMAP.md, ARCHITECTURE.md, plans/, research/
```

It is an opinionated setup I made for juggling up to five real projects at a time. Obsidian is the only core piece; Vite, Python, `rclone`, and Hermes are all optional. Sharing it as-is in case parts of it are useful for you too.

> **Local models & tokens:** I mess a lot with local models, so everything stays lean: zero runtime dependencies, plain Markdown, no extra databases, and files loaded only when needed. On a mature project, always-loaded `AGENTS.md` uses ~1k tokens instead of ~13k for the full docs set.

## Setup With Any Coding Agent

```text
Install supervision from https://github.com/itworkedonce/supervision.
Read INSTALL.md in that repo and guide me through setup for this project.
```

## CLI

Run with `bunx github:itworkedonce/supervision#main <cmd>` (or `npx`), or install once globally (`bun add -g github:itworkedonce/supervision#main`) to use `supervision <cmd>`:

```bash
supervision init          # guided setup
supervision doctor --fix  # health check + safe auto-repair
supervision promote       # seed -> active -> mature
supervision archive       # selective, safety-first teardown
supervision upgrade       # refresh scripts only
supervision sync | pull   # Obsidian sync shortcuts
```

Optional packs: `vite-ts`, `python`, `visual-audit`, `upstream-audit`, `github-ci`, `hermes`.

[INSTALL.md](./INSTALL.md) | [UPGRADE.md](./UPGRADE.md) | [hermes/HERMES_SETUP.md](./hermes/HERMES_SETUP.md) | MIT
