# supervision

My coding agents wake up with total amnesia every morning and wander off if left with vague instructions. Meanwhile, my best ideas show up away from the PC, on my phone, where they either vanish or get pasted straight into a chat and derail whatever I was building.

So I built this for myself: two connected places that keep thinking and building out of each other's way.

- **Obsidian (one small vault per project):** Holds 4 or 5 read-only briefings (`01` to `05`) synced from Git, a private `notes/` folder for rough thoughts, and an `inbox/` tray for ideas ready to build. Works solo or with a research bot (I use Hermes).
- **Git (the project itself):** Keeps context layered instead of dumping everything into one huge prompt, pulls from `inbox/` only when asked, and runs `doc-lint` and `doctor` so discipline runs on checks instead of willpower. New projects start light (`seed`) and add formal architecture once real code earns it (`promote`).

```text
AGENTS.md          # short constitution (<= 120 lines), always loaded
.agents/rules/     # deeper stack and domain rules, loaded on demand
.agents/skills/    # repeatable runbooks (verify, sync, audits)
docs/              # INDEX.md, ROADMAP.md, ARCHITECTURE.md, plans/, research/
```

Opinionated personal workflow for juggling up to five real projects while keeping context small. Obsidian is the one fixed piece; everything else (Vite, Python, `rclone`, Hermes) is optional. Sharing it in case parts of it fit how you work too.

## Try It With Your Agent

```text
Install supervision from https://github.com/itworkedonce/supervision.
Read INSTALL.md in that repo and guide me through setup for this project.
```

## CLI (`bunx` or `npx`, zero install)

```bash
bunx github:itworkedonce/supervision#main init          # guided setup
bunx github:itworkedonce/supervision#main doctor --fix  # health check + safe auto-repair
bunx github:itworkedonce/supervision#main promote       # seed -> active -> mature
bunx github:itworkedonce/supervision#main archive       # selective, safety-first teardown
bunx github:itworkedonce/supervision#main upgrade       # refresh scripts only
bunx github:itworkedonce/supervision#main sync | pull   # Obsidian sync shortcuts
```

Optional packs: `vite-ts`, `python`, `visual-audit`, `upstream-audit`, `github-ci`, `hermes`.

[INSTALL.md](./INSTALL.md) | [UPGRADE.md](./UPGRADE.md) | [hermes/HERMES_SETUP.md](./hermes/HERMES_SETUP.md) | MIT
