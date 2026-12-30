#!/usr/bin/env node
// bin/doctor.mjs — Health check, drift audit, and safe auto-repair for `supervision` projects.
//
// Audits 3 layers:
//   1. Repo & Context Health (doc-lint, AGENTS.md bloat pressure, unlinked docs, stale proposals,
//      lingering plans, gitignore & tracked-secret hygiene, :Zone.Identifier junk, templateVersion)
//   2. Obsidian Project Brain Health (target reachability, starter files, pending inbox, stale bundles)
//   3. Hermes Health (only when `hermes` pack is enabled: INDEX.md, live HERMES_WRITE_SAFE_ROOT, projects.db)
//
// Modes:
//   default: read-only traffic-light report (✔ / ! / ✖) + actionable cleanup checklist
//   --fix:   applies ONLY safe mechanical fixes (never deletes user docs or guesses decisions)
//   --json:  outputs structured JSON report

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const TEMPLATE_ROOT = path.resolve(path.dirname(__filename), '..')
const PKG = JSON.parse(readFileSync(path.join(TEMPLATE_ROOT, 'package.json'), 'utf8'))
const CURRENT_VERSION = PKG.version

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  '.notebook-bundle',
  'storybook-static',
])

function printHelp() {
  console.log(
    [
      'Usage: supervision doctor [options]',
      '',
      'Audits repo context, Obsidian Project Brain sync, and optional Hermes wiring.',
      '',
      'Options:',
      '  --target <dir>       Target repository directory (default: current working directory)',
      '  --fix                Auto-repair safe mechanical issues (never deletes your docs/rules)',
      '  --stale-days <n>     Days before a `status: proposed` note is flagged as stale (default: 30)',
      '  --json               Print structured JSON findings',
      '  -h, --help           Show this help message',
    ].join('\n'),
  )
}

function parseArgs(argv) {
  const opts = { target: process.cwd(), fix: false, staleDays: 30, json: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') opts.help = true
    else if (arg === '--fix') opts.fix = true
    else if (arg === '--json') opts.json = true
    else if (arg === '--target' && argv[i + 1]) {
      opts.target = path.resolve(argv[i + 1])
      i += 1
    } else if (arg.startsWith('--target=')) {
      opts.target = path.resolve(arg.slice('--target='.length))
    } else if (arg === '--stale-days' && argv[i + 1]) {
      opts.staleDays = Number(argv[i + 1]) || 30
      i += 1
    } else if (arg.startsWith('--stale-days=')) {
      opts.staleDays = Number(arg.slice('--stale-days='.length)) || 30
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return opts
}

function loadDotEnvMap(repoRoot) {
  const envPath = path.join(repoRoot, '.env')
  const map = {}
  if (!existsSync(envPath)) return map
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    let trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (trimmed.startsWith('export ')) trimmed = trimmed.slice('export '.length).trim()
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const k = trimmed.slice(0, eq).trim()
    let v = trimmed.slice(eq + 1).trim()
    if (v.startsWith('"')) {
      const end = v.indexOf('"', 1)
      v = end > 0 ? v.slice(1, end) : v.slice(1)
    } else if (v.startsWith("'")) {
      const end = v.indexOf("'", 1)
      v = end > 0 ? v.slice(1, end) : v.slice(1)
    } else {
      const c = v.search(/\s+#/)
      if (c >= 0) v = v.slice(0, c).trim()
    }
    map[k] = v
  }
  return map
}

function detectTransport(target, repoRoot) {
  if (!target) return null
  if (
    target.startsWith('/') ||
    target.startsWith('./') ||
    target.startsWith('../') ||
    target.startsWith('~/') ||
    target === '~' ||
    /^[A-Za-z]:[\\/]/.test(target)
  ) {
    const expanded =
      target === '~' ? homedir() : target.startsWith('~/') ? path.join(homedir(), target.slice(2)) : target
    return { kind: 'local', path: path.resolve(repoRoot, expanded), raw: target }
  }
  if (/^[A-Za-z0-9_.-]+:/.test(target)) {
    return { kind: 'rclone', remote: target.replace(/\/+$/, ''), raw: target }
  }
  return { kind: 'local', path: path.resolve(repoRoot, target), raw: target }
}

function findZoneIdentifiers(dir, results = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.name.endsWith(':Zone.Identifier')) {
      results.push(full)
    } else if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) {
      findZoneIdentifiers(full, results)
    }
  }
  return results
}

function parseFrontmatter(markdown) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)
  if (!match) return {}
  const fields = {}
  for (const line of match[1].split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_-]+):\s*(.+)$/.exec(line.trim())
    if (m) fields[m[1].toLowerCase()] = m[2].replace(/^['"]|['"]$/g, '').trim()
  }
  return fields
}

function extractRelativeLinks(markdown) {
  const cleaned = markdown.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]+`/g, '')
  const set = new Set()
  const re = /\]\(([^)]+)\)/g
  let m = re.exec(cleaned)
  while (m !== null) {
    const raw = m[1].trim().replace(/^<|>$/g, '')
    if (raw && !raw.startsWith('#') && !/^(?:https?:\/\/|mailto:|file:\/\/|obsidian:\/\/)/i.test(raw)) {
      const clean = raw.split('#')[0].split('?')[0].trim()
      if (clean) {
        try {
          set.add(decodeURIComponent(clean))
        } catch {
          set.add(clean)
        }
      }
    }
    m = re.exec(cleaned)
  }
  return set
}

function newestDocsMtimeMs(repoRoot) {
  let latest = 0
  const walk = (abs) => {
    if (!existsSync(abs)) return
    const st = statSync(abs)
    if (st.isDirectory()) {
      for (const e of readdirSync(abs, { withFileTypes: true })) walk(path.join(abs, e.name))
    } else if (st.isFile() && abs.endsWith('.md')) {
      if (st.mtimeMs > latest) latest = st.mtimeMs
    }
  }
  walk(path.join(repoRoot, 'AGENTS.md'))
  walk(path.join(repoRoot, '.agents', 'rules'))
  walk(path.join(repoRoot, 'docs'))
  return latest
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    printHelp()
    return
  }

  const root = opts.target
  const findings = []
  const fixed = []
  const cleanupGuide = []

  const add = (layer, level, message, hint = '') => {
    findings.push({ layer, level, message, hint })
  }

  const configPath = path.join(root, 'supervision.config.json')
  if (!existsSync(configPath)) {
    add('repo', 'error', 'supervision.config.json not found in target directory', 'Run `supervision init` first.')
    renderAndExit(findings, fixed, cleanupGuide, opts)
    return
  }

  let config
  try {
    config = JSON.parse(readFileSync(configPath, 'utf8'))
  } catch (err) {
    add('repo', 'error', `Invalid supervision.config.json: ${err.message}`)
    renderAndExit(findings, fixed, cleanupGuide, opts)
    return
  }

  const stage = config.stage || 'seed'
  const isHermes = Boolean(config.brain?.hermes || (Array.isArray(config.packs) && config.packs.includes('hermes')))

  // ==================== LAYER 1: REPO & CONTEXT HEALTH ====================

  // 1a. Template version freshness
  const installedVer = config.templateVersion || 'unknown'
  if (installedVer !== CURRENT_VERSION) {
    add(
      'repo',
      'warn',
      `Engine scripts are v${installedVer} (latest supervision CLI is v${CURRENT_VERSION})`,
      'Run `supervision upgrade` to refresh scripts/doc-lint.mjs and scripts/sync-notebook.mjs safely.',
    )
  } else {
    add('repo', 'ok', `Engine scripts up to date (v${installedVer}, stage=${stage})`)
  }

  // 1b. AGENTS.md bloat pressure
  const agentsPath = path.join(root, 'AGENTS.md')
  const maxLines = Number(config.lint?.agentsMdMaxLines ?? 120)
  if (!existsSync(agentsPath)) {
    add('repo', 'error', 'AGENTS.md is missing')
  } else {
    const lines = readFileSync(agentsPath, 'utf8').split(/\r?\n/).length
    if (lines > maxLines) {
      add('repo', 'error', `AGENTS.md is ${lines} lines (exceeds limit of ${maxLines})`)
      cleanupGuide.push(`Trim AGENTS.md from ${lines} lines down to <= ${maxLines} by moving details into .agents/rules/ or docs/ARCHITECTURE.md.`)
    } else if (lines > Math.floor(maxLines * 0.75)) {
      add('repo', 'warn', `AGENTS.md is ${lines}/${maxLines} lines (approaching budget)`)
      cleanupGuide.push(`Consider pruning AGENTS.md (${lines}/${maxLines} lines) and moving specialized rules into .agents/rules/.`)
    } else {
      add('repo', 'ok', `AGENTS.md is lean (${lines}/${maxLines} lines)`)
    }
  }

  // 1c. :Zone.Identifier junk
  const zoneFiles = findZoneIdentifiers(root)
  if (zoneFiles.length > 0) {
    if (opts.fix) {
      for (const zf of zoneFiles) rmSync(zf, { force: true })
      fixed.push(`Removed ${zoneFiles.length} :Zone.Identifier junk file(s)`)
      add('repo', 'ok', `Cleaned ${zoneFiles.length} :Zone.Identifier file(s)`)
    } else {
      add('repo', 'error', `Found ${zoneFiles.length} forbidden :Zone.Identifier file(s)`, 'Run `supervision doctor --fix` to delete them.')
    }
  }

  // 1d. .gitignore & tracked sensitive/generated files
  const gitignorePath = path.join(root, '.gitignore')
  const requiredIgnores = ['.notebook-bundle/', '.env', '*:Zone.Identifier']
  const currentIgnores = existsSync(gitignorePath) ? readFileSync(gitignorePath, 'utf8') : ''
  const ignoreSet = new Set(currentIgnores.split(/\r?\n/).map((l) => l.trim()))
  const missingIgnores = requiredIgnores.filter((l) => !ignoreSet.has(l))
  if (missingIgnores.length > 0) {
    if (opts.fix) {
      const prefix = currentIgnores.length > 0 && !currentIgnores.endsWith('\n') ? '\n' : ''
      writeFileSync(gitignorePath, `${currentIgnores}${prefix}\n# supervision\n${missingIgnores.join('\n')}\n`, 'utf8')
      fixed.push(`Added ${missingIgnores.join(', ')} to .gitignore`)
      add('repo', 'ok', 'Repaired .gitignore entries')
    } else {
      add('repo', 'warn', `.gitignore is missing: ${missingIgnores.join(', ')}`, 'Run `supervision doctor --fix` to add them.')
    }
  }

  if (existsSync(path.join(root, '.git'))) {
    const tracked = spawnSync('git', ['ls-files', '.env', '.notebook-bundle'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const badTracked = (tracked.stdout || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (badTracked.length > 0) {
      add(
        'repo',
        'error',
        `Sensitive/generated files are tracked in Git: ${badTracked.join(', ')}`,
        'Untrack with `git rm --cached <file>` immediately.',
      )
    }
  }

  // 1e. Unlinked docs in docs/, docs/plans/, docs/research/
  const indexPath = path.join(root, 'docs', 'INDEX.md')
  if (existsSync(indexPath)) {
    const indexContent = readFileSync(indexPath, 'utf8')
    const linked = extractRelativeLinks(indexContent)
    const docsDir = path.join(root, 'docs')
    const linkedAbs = new Set([...linked].map((t) => path.resolve(docsDir, t)))

    const unlinked = []
    const scanDirs = [
      { rel: 'docs', skip: ['INDEX.md'] },
      { rel: 'docs/plans', skip: ['README.md'] },
      { rel: 'docs/research', skip: ['README.md'] },
    ]
    for (const s of scanDirs) {
      const full = path.join(root, s.rel)
      if (!existsSync(full)) continue
      for (const e of readdirSync(full, { withFileTypes: true })) {
        if (!e.isFile() || !e.name.endsWith('.md') || s.skip.includes(e.name)) continue
        const abs = path.resolve(full, e.name)
        if (!linkedAbs.has(abs)) {
          unlinked.push({ relFromRoot: `${s.rel}/${e.name}`, relFromDocs: `./${path.relative(docsDir, abs).replaceAll('\\', '/')}` })
        }
      }
    }

    if (unlinked.length > 0) {
      if (opts.fix) {
        const additions = unlinked.map((u) => `- [${u.relFromDocs.slice(2)}](${u.relFromDocs}) — Added by \`supervision doctor --fix\`.`).join('\n')
        const updated = `${indexContent.trimEnd()}\n\n## Uncategorized Docs (Review & Move)\n\n${additions}\n`
        writeFileSync(indexPath, updated, 'utf8')
        fixed.push(`Linked ${unlinked.length} unindexed doc(s) in docs/INDEX.md`)
        add('repo', 'ok', `Linked ${unlinked.length} previously unindexed doc(s) in docs/INDEX.md`)
      } else {
        add(
          'repo',
          'warn',
          `${unlinked.length} doc(s) not linked in docs/INDEX.md: ${unlinked.map((u) => u.relFromRoot).join(', ')}`,
          'Run `supervision doctor --fix` or link them manually.',
        )
      }
    }
  }

  // 1f. Stale proposed research notes & lingering plans (judgment-only — never auto-deleted)
  const researchDir = path.join(root, 'docs', 'research')
  if (existsSync(researchDir)) {
    const nowMs = Date.now()
    const staleMs = opts.staleDays * 24 * 60 * 60 * 1000
    for (const e of readdirSync(researchDir, { withFileTypes: true })) {
      if (!e.isFile() || !e.name.endsWith('.md') || e.name === 'README.md') continue
      const full = path.join(researchDir, e.name)
      const fm = parseFrontmatter(readFileSync(full, 'utf8'))
      if (fm.status === 'proposed') {
        const refTime = fm.date && !Number.isNaN(Date.parse(fm.date)) ? Date.parse(fm.date) : statSync(full).mtimeMs
        const ageDays = Math.floor((nowMs - refTime) / (24 * 60 * 60 * 1000))
        if (nowMs - refTime > staleMs) {
          add('repo', 'warn', `Stale proposal (${ageDays}d old): docs/research/${e.name} is still status: proposed`)
          cleanupGuide.push(`Review docs/research/${e.name} (${ageDays}d old): flip to \`adopted\`, mark \`superseded\`, or implement it.`)
        }
      }
    }
  }

  const plansDir = path.join(root, 'docs', 'plans')
  if (existsSync(plansDir)) {
    const activePlans = readdirSync(plansDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md') && e.name !== 'README.md')
      .map((e) => e.name)
    if (activePlans.length > 0) {
      add('repo', 'ok', `${activePlans.length} active plan(s) in docs/plans/: ${activePlans.join(', ')}`)
      cleanupGuide.push(`Check if any plan in docs/plans/ (${activePlans.join(', ')}) is finished and ready to retire into docs/ROADMAP.md.`)
    }
  }

  // 1f-bis. Code-vs-docs drift check (git commits since last core doc/rule update)
  if (existsSync(path.join(root, '.git'))) {
    const docPaths = ['AGENTS.md', '.agents/rules', 'docs/ARCHITECTURE.md', 'docs/ROADMAP.md'].filter((p) =>
      existsSync(path.join(root, p)),
    )
    if (docPaths.length > 0) {
      const lastDoc = spawnSync('git', ['log', '-n', '1', '--format=%H', '--', ...docPaths], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      const lastSha = (lastDoc.stdout || '').trim()
      if (lastSha) {
        const ahead = spawnSync('git', ['rev-list', '--count', `${lastSha}..HEAD`], {
          cwd: root,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        })
        const commitsSinceDocs = Number((ahead.stdout || '').trim()) || 0
        const driftThreshold = Number(config.lint?.docDriftCommitThreshold ?? 15)
        if (commitsSinceDocs >= driftThreshold) {
          add(
            'repo',
            'warn',
            `${commitsSinceDocs} commits landed since core docs (AGENTS.md / ROADMAP / ARCHITECTURE) were last updated`,
            'Do a quick sanity check so your Obsidian Project Brain stays accurate.',
          )
          cleanupGuide.push(
            `Review docs/ROADMAP.md and docs/ARCHITECTURE.md (${commitsSinceDocs} commits since last doc update), then run \`supervision sync\`.`,
          )
        }
      }
    }
  }

  // 1g. Check vite-ts pack devDependencies (oxlint / prettier) if enabled
  if (Array.isArray(config.packs) && config.packs.includes('vite-ts')) {
    const hasOxlint = existsSync(path.join(root, 'node_modules', '.bin', 'oxlint'))
    if (!hasOxlint) {
      const useBun = existsSync(path.join(root, 'bun.lock')) || existsSync(path.join(root, 'bun.lockb'))
      const installCmd = useBun
        ? 'bun add -d oxlint prettier husky lint-staged @commitlint/cli @commitlint/config-conventional'
        : 'npm install -D oxlint prettier husky lint-staged @commitlint/cli @commitlint/config-conventional'
      add(
        'repo',
        'warn',
        'vite-ts pack is enabled but oxlint is not installed yet (`verify:fast` will fail until installed)',
        `Install with: ${installCmd}`,
      )
    }
  }

  // 1h. Run doc-lint.mjs itself
  const docLintPath = path.join(root, 'scripts', 'doc-lint.mjs')
  if (!existsSync(docLintPath)) {
    add('repo', 'error', 'scripts/doc-lint.mjs is missing', 'Run `supervision upgrade` to restore it.')
  } else {
    const res = spawnSync(process.execPath, [docLintPath], { cwd: root, encoding: 'utf8' })
    if (res.status === 0) {
      add('repo', 'ok', 'scripts/doc-lint.mjs passed')
    } else {
      add('repo', 'error', 'scripts/doc-lint.mjs failed', (res.stdout || res.stderr || '').trim().split(/\r?\n/).slice(-5).join(' | '))
    }
  }

  // ==================== LAYER 2: OBSIDIAN PROJECT BRAIN HEALTH ====================

  const envMap = loadDotEnvMap(root)
  const envVar = config.brain?.envVar || 'SUPERVISION_BRAIN_TARGET'
  const rawTarget = process.env[envVar]?.trim() || envMap[envVar]?.trim() || config.brain?.target?.trim() || ''
  const transport = detectTransport(rawTarget, root)
  const syncScript = path.join(root, 'scripts', 'sync-notebook.mjs')

  if (!transport) {
    add('obsidian', 'warn', `${envVar} is not configured in .env`, 'Set it to a local Obsidian vault path or rclone remote.')
  } else if (transport.kind === 'local') {
    if (!existsSync(transport.path)) {
      if (opts.fix && existsSync(syncScript)) {
        const initRes = spawnSync(process.execPath, [syncScript, '--init-vault'], { cwd: root, encoding: 'utf8' })
        if (initRes.status === 0) {
          fixed.push(`Initialized missing local Obsidian vault at ${transport.path}`)
          add('obsidian', 'ok', `Initialized Obsidian vault: ${transport.path}`)
        } else {
          add('obsidian', 'error', `Failed to initialize vault at ${transport.path}`)
        }
      } else {
        add('obsidian', 'error', `Obsidian vault folder does not exist: ${transport.path}`, 'Run `supervision doctor --fix` to initialize it.')
      }
    } else {
      const requiredVaultFiles = ['BRAIN_RULES.md', 'Proposals.base', 'HOME.md']
      if (isHermes) requiredVaultFiles.push('.hermes.md')
      const missingVaultFiles = requiredVaultFiles.filter((f) => !existsSync(path.join(transport.path, f)))
      if (missingVaultFiles.length > 0) {
        if (opts.fix && existsSync(syncScript)) {
          spawnSync(process.execPath, [syncScript, '--init-vault'], { cwd: root, encoding: 'utf8' })
          fixed.push(`Restored missing vault files: ${missingVaultFiles.join(', ')}`)
          add('obsidian', 'ok', `Restored vault starter files (${missingVaultFiles.join(', ')})`)
        } else {
          add('obsidian', 'warn', `Vault missing starter file(s): ${missingVaultFiles.join(', ')}`, 'Run `supervision doctor --fix` to restore them.')
        }
      } else {
        add('obsidian', 'ok', `Local Obsidian vault healthy: ${transport.path}`)
      }

      // Check pending inbox items
      const inboxDir = path.join(transport.path, 'inbox')
      if (existsSync(inboxDir)) {
        const pending = readdirSync(inboxDir, { withFileTypes: true }).filter(
          (e) => e.isFile() && e.name.toLowerCase().endsWith('.md') && e.name.toLowerCase() !== 'readme.md',
        )
        if (pending.length > 0) {
          add('obsidian', 'warn', `${pending.length} unpulled proposal(s) waiting in vault inbox/: ${pending.map((p) => p.name).join(', ')}`, 'Run `supervision pull` (or tell your coding agent "Check inbox for new proposals").')
        }
      }
    }
  } else {
    // rclone transport
    const checkRc = spawnSync('rclone', ['lsf', transport.remote, '--max-depth', '1'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    if (checkRc.error || checkRc.status !== 0) {
      add('obsidian', 'error', `Cannot reach rclone vault "${transport.remote}"`, (checkRc.stderr || 'Ensure rclone is installed and remote exists.').trim())
    } else {
      const entries = new Set(checkRc.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean))
      const requiredVaultFiles = ['BRAIN_RULES.md', 'Proposals.base', 'HOME.md']
      if (isHermes) requiredVaultFiles.push('.hermes.md')
      const missingVaultFiles = requiredVaultFiles.filter((f) => !entries.has(f))
      if (missingVaultFiles.length > 0) {
        if (opts.fix && existsSync(syncScript)) {
          spawnSync(process.execPath, [syncScript, '--init-vault'], { cwd: root, encoding: 'utf8' })
          fixed.push(`Restored missing remote vault files: ${missingVaultFiles.join(', ')}`)
          add('obsidian', 'ok', `Restored remote vault starter files (${missingVaultFiles.join(', ')})`)
        } else {
          add('obsidian', 'warn', `Remote vault missing: ${missingVaultFiles.join(', ')}`, 'Run `supervision doctor --fix` to restore.')
        }
      } else {
        add('obsidian', 'ok', `Remote Obsidian vault reachable: ${transport.remote}`)
      }

      const inboxCheck = spawnSync(
        'rclone',
        ['lsf', `${transport.remote}/inbox`, '--max-depth', '1', '--files-only', '--include', '*.[mM][dD]'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      )
      if (inboxCheck.status === 0) {
        const pending = inboxCheck.stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && l.toLowerCase() !== 'readme.md')
        if (pending.length > 0) {
          add('obsidian', 'warn', `${pending.length} unpulled proposal(s) waiting in ${transport.remote}/inbox: ${pending.join(', ')}`, 'Run `supervision pull` to import them.')
        }
      }
    }
  }

  // Stale Project Brain bundle check
  const probe = path.join(root, '.notebook-bundle', '01-constitution-and-rules.md')
  const bundleStale = !existsSync(probe) || newestDocsMtimeMs(root) - statSync(probe).mtimeMs > 1000
  if (transport && bundleStale) {
    if (opts.fix && existsSync(syncScript)) {
      const syncRes = spawnSync(process.execPath, [syncScript], { cwd: root, encoding: 'utf8' })
      if (syncRes.status === 0) {
        fixed.push('Refreshed stale Obsidian Project Brain bundles (01..05.md)')
        add('obsidian', 'ok', 'Synced fresh Project Brain bundles to Obsidian')
      } else {
        add('obsidian', 'warn', 'Attempted brain:sync during --fix but sync failed')
      }
    } else {
      add('obsidian', 'warn', 'Project Brain bundles are missing or older than repo docs', 'Run `supervision sync` (or `supervision doctor --fix`).')
    }
  }

  // Bundle size budget check (keep 01..05.md tight for local models & mobile Hermes)
  const bundleDir = path.join(root, '.notebook-bundle')
  const maxBundleKb = Number(config.brain?.maxBundleKb ?? 40)
  if (existsSync(bundleDir)) {
    for (const entry of readdirSync(bundleDir, { withFileTypes: true })) {
      if (!entry.isFile() || !/^0[1-5]-.*\.md$/.test(entry.name)) continue
      const kb = statSync(path.join(bundleDir, entry.name)).size / 1024
      if (kb > maxBundleKb) {
        add(
          'obsidian',
          'warn',
          `Bundle ${entry.name} is ${kb.toFixed(1)} KB (exceeds ${maxBundleKb} KB token-efficiency target)`,
          'Consider trimming verbose docs or marking old research notes as adopted/superseded.',
        )
        cleanupGuide.push(`Trim sources feeding ${entry.name} (${kb.toFixed(1)} KB > ${maxBundleKb} KB budget).`)
      }
    }
  }

  // ==================== LAYER 3: HERMES HEALTH (OPT-IN) ====================

  if (isHermes) {
    const vaultLabel = config.brain?.vaultPathLabel || ''
    const ps = spawnSync('docker', ['ps', '--format', '{{.Names}}\t{{.Image}}'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const hermesLine =
      !ps.error && ps.status === 0
        ? ps.stdout.split(/\r?\n/).find((l) => /hermes-agent/i.test(l) || /^hermes/i.test(l.split('\t')[0] || ''))
        : null

    if (hermesLine) {
      const container = hermesLine.split('\t')[0].trim()

      // 3a. Live HERMES_WRITE_SAFE_ROOT check
      const insp = spawnSync('docker', ['inspect', container, '--format', '{{range .Config.Env}}{{println .}}{{end}}'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      const safeRootLine = (insp.stdout || '').split(/\r?\n/).find((l) => l.startsWith('HERMES_WRITE_SAFE_ROOT='))
      if (safeRootLine) {
        const roots = safeRootLine.slice('HERMES_WRITE_SAFE_ROOT='.length).split(':')
        const covered =
          !vaultLabel ||
          roots.some((r) => vaultLabel === r || vaultLabel.startsWith(`${r.replace(/\/+$/, '')}/`))
        if (covered) {
          add('hermes', 'ok', `Live Hermes container (${container}) allows writing to ${vaultLabel || '/vault/projects'}`)
        } else {
          add(
            'hermes',
            'error',
            `Live Hermes container (${container}) HERMES_WRITE_SAFE_ROOT blocks writes to ${vaultLabel}`,
            'Append `:/vault/projects` to HERMES_WRITE_SAFE_ROOT in Coolify / Docker Compose and redeploy Hermes.',
          )
        }
      }

      // 3b. Hermes projects.db registration check
      const slug = config.slug || path.basename(root)
      const dbCheck = spawnSync(
        'docker',
        [
          'exec',
          '-u',
          'hermes',
          container,
          'python3',
          '-c',
          'import sqlite3, sys; c=sqlite3.connect("/opt/data/projects.db"); print("yes" if c.execute("SELECT 1 FROM projects WHERE slug=?", (sys.argv[1],)).fetchone() else "no")',
          slug,
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      )
      if (!dbCheck.error && dbCheck.status === 0) {
        if (dbCheck.stdout.trim() === 'yes') {
          add('hermes', 'ok', `Registered in Hermes projects.db (slug=${slug})`)
        } else if (opts.fix && existsSync(syncScript)) {
          spawnSync(process.execPath, [syncScript, '--init-vault'], { cwd: root, encoding: 'utf8' })
          fixed.push(`Registered "${slug}" in Hermes projects.db`)
          add('hermes', 'ok', `Registered "${slug}" in Hermes projects.db`)
        } else {
          add('hermes', 'warn', `Project "${slug}" is not registered in Hermes projects.db`, 'Run `supervision doctor --fix` to register it automatically.')
        }
      }
    } else {
      add('hermes', 'ok', 'Hermes pack enabled (no local Hermes Docker container on this machine — skipping container checks)')
    }
  }

  renderAndExit(findings, fixed, cleanupGuide, opts)
}

function renderAndExit(findings, fixed, cleanupGuide, opts) {
  const errors = findings.filter((f) => f.level === 'error')
  const warns = findings.filter((f) => f.level === 'warn')
  const oks = findings.filter((f) => f.level === 'ok')

  if (opts.json) {
    console.log(JSON.stringify({ ok: errors.length === 0, summary: { ok: oks.length, warn: warns.length, error: errors.length }, fixed, findings, cleanupGuide }, null, 2))
    if (errors.length > 0) process.exitCode = 1
    return
  }

  console.log(`\n=== supervision doctor (${path.basename(opts.target)}) ===\n`)
  const icon = { ok: '✔', warn: '!', error: '✖' }
  for (const layer of ['repo', 'obsidian', 'hermes']) {
    const group = findings.filter((f) => f.layer === layer)
    if (group.length === 0) continue
    console.log(`[${layer.toUpperCase()}]`)
    for (const f of group) {
      console.log(`  ${icon[f.level]} ${f.message}`)
      if (f.hint) console.log(`      -> ${f.hint}`)
    }
    console.log('')
  }

  if (fixed.length > 0) {
    console.log('[AUTO-FIXED]')
    for (const item of fixed) console.log(`  + ${item}`)
    console.log('')
  }

  if (cleanupGuide.length > 0) {
    console.log('[SUGGESTED CLEANUP (Human / Coding Agent Review)]')
    for (const item of cleanupGuide) console.log(`  - ${item}`)
    console.log('')
  }

  console.log(`Summary: ${oks.length} ok, ${warns.length} warning(s), ${errors.length} error(s)`)
  if (errors.length > 0) process.exitCode = 1
}

main()
