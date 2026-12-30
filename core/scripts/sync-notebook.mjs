#!/usr/bin/env node
// scripts/sync-notebook.mjs (managed by supervision)
//
// Bidirectional Project Brain sync between this repository and an Obsidian vault.
// Supports TWO transports automatically based on target format:
//   1. Local filesystem path:  /path/to/MyProject-Brain  or  ~/Obsidian/MyProject-Brain
//      (Zero dependencies — works with Obsidian Sync, iCloud, Syncthing, Dropbox, or local mounts)
//   2. rclone remote:          myremote:projects/MyProject-Brain
//      (Works with WebDAV, Google Drive, S3, local rclone aliases, etc.)
//
// Zero external dependencies; portable node:* imports only (Node 20+ and Bun).
// Configured via supervision.config.json and .env (SUPERVISION_BRAIN_TARGET).

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const SCRIPT_DIR = path.dirname(__filename)
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..')
const DEFAULT_OUT_DIR = path.join(REPO_ROOT, '.notebook-bundle')

// Load simple KEY=VALUE pairs from .env without overwriting existing process.env
function loadDotEnv() {
  const envPath = path.join(REPO_ROOT, '.env')
  if (!existsSync(envPath)) return
  const raw = readFileSync(envPath, 'utf8')
  for (const line of raw.split(/\r?\n/)) {
    let trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (trimmed.startsWith('export ')) {
      trimmed = trimmed.slice('export '.length).trim()
    }
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx <= 0) continue
    const key = trimmed.slice(0, eqIdx).trim()
    let val = trimmed.slice(eqIdx + 1).trim()
    if (val.startsWith('"')) {
      const endQuote = val.indexOf('"', 1)
      val = endQuote > 0 ? val.slice(1, endQuote) : val.slice(1)
    } else if (val.startsWith("'")) {
      const endQuote = val.indexOf("'", 1)
      val = endQuote > 0 ? val.slice(1, endQuote) : val.slice(1)
    } else {
      const commentIdx = val.search(/\s+#/)
      if (commentIdx >= 0) val = val.slice(0, commentIdx).trim()
    }
    if (process.env[key] === undefined) {
      process.env[key] = val
    }
  }
}

loadDotEnv()

function loadConfig() {
  const configPath = path.join(REPO_ROOT, 'supervision.config.json')
  if (!existsSync(configPath)) {
    return {
      projectName: path.basename(REPO_ROOT),
      slug: slugify(path.basename(REPO_ROOT)),
      stage: 'seed',
    }
  }
  return JSON.parse(readFileSync(configPath, 'utf8'))
}

function slugify(value, fallback = 'project') {
  return (
    String(value)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback
  )
}

function slugifyMarkdownFilename(rawName) {
  const base = rawName.replace(/\.md$/i, '')
  const ascii = base
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const hadNonAscii = /[^\x20-\x7e]/.test(base)
  if (!ascii) {
    const hash = createHash('sha256').update(base).digest('hex').slice(0, 6)
    return `proposal-${hash}.md`
  }
  if (hadNonAscii && ascii.length < 4) {
    const hash = createHash('sha256').update(base).digest('hex').slice(0, 6)
    return `${ascii}-${hash}.md`
  }
  return `${ascii}.md`
}

function resolveEnvTarget(config) {
  const envVar = config.brain?.envVar || 'SUPERVISION_BRAIN_TARGET'
  return (
    process.env[envVar]?.trim() ||
    process.env.SUPERVISION_BRAIN_TARGET?.trim() ||
    config.brain?.target?.trim() ||
    undefined
  )
}

function detectTransport(target) {
  if (!target) return null
  if (
    target.startsWith('/') ||
    target.startsWith('./') ||
    target.startsWith('../') ||
    target.startsWith('~/') ||
    target === '~' ||
    /^[A-Za-z]:[\\/]/.test(target)
  ) {
    const expanded = target === '~' ? homedir() : target.startsWith('~/') ? path.join(homedir(), target.slice(2)) : target
    return { kind: 'local', path: path.resolve(REPO_ROOT, expanded), raw: target }
  }
  if (/^[A-Za-z0-9_.-]+:/.test(target)) {
    return { kind: 'rclone', remote: target.replace(/\/+$/, ''), raw: target }
  }
  // Treat plain relative directory names as local paths
  return { kind: 'local', path: path.resolve(REPO_ROOT, target), raw: target }
}

function printHelp(config) {
  const envVar = config.brain?.envVar || 'SUPERVISION_BRAIN_TARGET'
  console.log(
    [
      'Usage: node scripts/sync-notebook.mjs [options]',
      '',
      'Options:',
      '  --pull                    Pull new proposals (.md) from <target>/inbox into docs/research/',
      '  --init-vault              Scaffold Obsidian vault structure (BRAIN_RULES.md, Proposals.base, inbox/, notes/, HOME.md)',
      '  --dry-run, --local-only   Build .notebook-bundle/ (or list inbox files) without writing to the vault',
      `  --target, --remote <dst>  Override ${envVar} (local path like ~/Obsidian/App-Brain OR rclone remote:path)`,
      '  --out <dir>               Override bundle output directory (default: .notebook-bundle)',
      '  --register-index          Also add/update this vault in <parent>/INDEX.md during --init-vault (default: on when configured)',
      '  -h, --help                Show this help message',
      '',
      'Supported targets (auto-detected):',
      `  Local folder:  ${envVar}="$HOME/Obsidian/${config.projectName || 'MyProject'}-Brain"`,
      `  rclone remote: ${envVar}="myremote:projects/${config.projectName || 'MyProject'}-Brain"`,
    ].join('\n'),
  )
}

function parseArgs(argv, config) {
  let dryRun = false
  let pull = false
  let initVault = false
  let registerIndex = Boolean(config.brain?.registerParentIndex)
  let target = resolveEnvTarget(config)
  let outDir = DEFAULT_OUT_DIR
  let help = false

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg) continue
    if (arg === '--dry-run' || arg === '--local-only') {
      dryRun = true
    } else if (arg === '--pull') {
      pull = true
    } else if (arg === '--init-vault') {
      initVault = true
    } else if (arg === '--register-index') {
      registerIndex = true
    } else if (arg === '--no-register-index') {
      registerIndex = false
    } else if (arg === '-h' || arg === '--help') {
      help = true
    } else if (arg === '--target' || arg === '--remote') {
      const next = argv[i + 1]
      if (!next || next.startsWith('-')) throw new Error(`Missing value for ${arg}`)
      target = next.trim()
      i += 1
    } else if (arg.startsWith('--target=')) {
      target = arg.slice('--target='.length).trim()
    } else if (arg.startsWith('--remote=')) {
      target = arg.slice('--remote='.length).trim()
    } else if (arg === '--out') {
      const next = argv[i + 1]
      if (!next || next.startsWith('-')) throw new Error('Missing value for --out')
      outDir = path.resolve(REPO_ROOT, next)
      i += 1
    } else if (arg.startsWith('--out=')) {
      outDir = path.resolve(REPO_ROOT, arg.slice('--out='.length).trim())
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }

  return { dryRun, pull, initVault, registerIndex, target, outDir, help }
}

// ---------------- Git & File Helpers ----------------

function runGit(args) {
  const result = spawnSync('git', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  if (result.status !== 0) return 'unknown'
  return result.stdout.trim() || 'unknown'
}

function getGitMetadata() {
  return {
    commit: runGit(['rev-parse', '--short', 'HEAD']),
    branch: runGit(['rev-parse', '--abbrev-ref', 'HEAD']),
    generatedAt: new Date().toISOString(),
  }
}

function readRepoFile(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath)
  if (!existsSync(fullPath)) return null
  return readFileSync(fullPath, 'utf8').trimEnd()
}

function readExcerpt(relPath, maxLines) {
  const content = readRepoFile(relPath)
  if (content === null) return null
  const lines = content.split(/\r?\n/)
  if (lines.length <= maxLines) return content
  return `${lines.slice(0, maxLines).join('\n').trimEnd()}\n\n_...truncated at ${maxLines} of ${lines.length} lines (see \`${relPath}\` for full document)._`
}

function listSortedMarkdownFiles(relDir, excludeNames = []) {
  const fullDir = path.join(REPO_ROOT, relDir)
  if (!existsSync(fullDir)) return []
  return readdirSync(fullDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && !excludeNames.includes(entry.name))
    .map((entry) => path.posix.join(relDir, entry.name))
    .sort((a, b) => a.localeCompare(b))
}

function formatSection(heading, sourcePath, content) {
  return [`## ${heading}`, '', `> Source: \`${sourcePath}\``, '', content].join('\n')
}

function buildHeader(title, meta, stage, sources) {
  return [
    `# ${title}`,
    '',
    '> [!warning] Auto-generated from Git — do not edit in Obsidian',
    '> This reference file is overwritten on every `brain:sync`. Write freeform notes in `notes/` or actionable proposals in `inbox/`.',
    '',
    `- **Generated:** ${meta.generatedAt}`,
    `- **Stage:** \`${stage}\``,
    `- **Git Commit:** \`${meta.commit}\``,
    `- **Branch:** \`${meta.branch}\``,
    `- **Source of Truth:** ${sources.length > 0 ? sources.map((s) => `\`${s}\``).join(', ') : '_auto-generated_'}`,
    '',
    '---',
  ].join('\n')
}

function parseResearchMeta(relPath, content) {
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content)
  const fields = {}
  let body = content
  if (fmMatch) {
    body = content.slice(fmMatch[0].length)
    for (const line of fmMatch[1].split(/\r?\n/)) {
      const m = /^([A-Za-z0-9_-]+):\s*(.+)$/.exec(line.trim())
      if (m) fields[m[1].toLowerCase()] = m[2].replace(/^['"]|['"]$/g, '').trim()
    }
  }
  const titleMatch = /^#\s+(.+)$/m.exec(body)
  const title = titleMatch ? titleMatch[1].trim() : fields.topic || path.basename(relPath, '.md')
  const summaryLine =
    body
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#') && !l.startsWith('<!--') && !l.startsWith('>') && !l.startsWith('---')) || ''
  const cleanSummary = summaryLine.replace(/^[-*]\s+/, '').replaceAll('|', '\\|').slice(0, 160)
  return {
    relPath,
    filename: path.basename(relPath),
    topic: fields.topic || path.basename(relPath, '.md'),
    date: fields.date || '—',
    status: (fields.status || 'proposed').toLowerCase(),
    title: title.replaceAll('|', '\\|'),
    summary: cleanSummary || '—',
  }
}

// ---------------- Repo Map Extractors (Stack-Agnostic) ----------------

function buildScriptsSection() {
  const pkgRaw = readRepoFile('package.json')
  if (pkgRaw) {
    try {
      const parsed = JSON.parse(pkgRaw)
      const scripts = parsed.scripts ?? {}
      const entries = Object.entries(scripts)
      if (entries.length > 0) {
        const rows = entries.map(([name, cmd]) => `| \`${name}\` | \`${String(cmd).replaceAll('|', '\\|')}\` |`)
        return ['## `package.json` Scripts', '', '| Script | Command |', '| --- | --- |', ...rows].join('\n')
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  const makefileRaw = readRepoFile('Makefile')
  if (makefileRaw) {
    const targets = []
    for (const line of makefileRaw.split(/\r?\n/)) {
      const match = /^([A-Za-z0-9_.-]+):/.exec(line)
      if (match && !match[1].startsWith('.')) targets.push(match[1])
    }
    if (targets.length > 0) {
      return ['## `Makefile` Targets', '', ...targets.map((t) => `- \`make ${t}\``)].join('\n')
    }
  }

  const pyprojectRaw = readRepoFile('pyproject.toml')
  if (pyprojectRaw) {
    return ['## Python Project (`pyproject.toml`)', '', '_Detected `pyproject.toml` in repository root._'].join('\n')
  }

  return null
}

function listDirectoryEntries(relDir) {
  const fullDir = path.join(REPO_ROOT, relDir)
  if (!existsSync(fullDir)) return null
  return readdirSync(fullDir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.') || entry.name === '.agents')
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
    .sort((a, b) => a.localeCompare(b))
}

function buildDirectoryOverview(config) {
  const configuredDirs = config.brain?.repoMapDirs
  let dirs = Array.isArray(configuredDirs) && configuredDirs.length > 0 ? configuredDirs : null

  if (!dirs) {
    const ignoreTop = new Set([
      '.git',
      'node_modules',
      'dist',
      'build',
      '.venv',
      'venv',
      '__pycache__',
      '.notebook-bundle',
      '.supervision-bundle',
    ])
    const topDirs = readdirSync(REPO_ROOT, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !ignoreTop.has(e.name))
      .map((e) => `${e.name}/`)
      .sort((a, b) => a.localeCompare(b))
    dirs = topDirs
  }

  const sections = []
  for (const dir of dirs) {
    const cleanDir = dir.replace(/\/$/, '')
    const entries = listDirectoryEntries(cleanDir)
    if (!entries) continue
    const preview =
      entries.length > 0
        ? entries.slice(0, 40).map((entry) => `\`${entry}\``).join(', ') +
          (entries.length > 40 ? `, _...and ${entries.length - 40} more_` : '')
        : '_empty_'
    sections.push(`- **\`${cleanDir}/\`** (${entries.length} entries): ${preview}`)
  }

  if (sections.length === 0) return null
  return ['## Directory Overview', '', ...sections].join('\n')
}

// ---------------- Progressive 5-Bundle Compiler ----------------

function createBundleSpecs(config) {
  const projectName = config.projectName || path.basename(REPO_ROOT)
  const bundleCfg = config.brain?.bundles ?? {}
  const ruleFiles = listSortedMarkdownFiles('.agents/rules')
  const planFiles = listSortedMarkdownFiles('docs/plans', ['README.md'])
  const researchFiles = listSortedMarkdownFiles('docs/research', ['README.md'])
  const excerptSpecs = Array.isArray(bundleCfg.auditExcerpts) ? bundleCfg.auditExcerpts : []
  const extraConstitutionFiles = Array.isArray(bundleCfg.extraConstitutionFiles) ? bundleCfg.extraConstitutionFiles : []
  const contractFiles = Array.isArray(bundleCfg.contractFiles) ? bundleCfg.contractFiles : []

  const knownTopDocs = new Set([
    'INDEX.md',
    'ARCHITECTURE.md',
    'ROADMAP.md',
    ...excerptSpecs.map((item) => path.basename(typeof item === 'string' ? item : item.path)),
  ])
  const extraTopLevelDocs = listSortedMarkdownFiles('docs', [...knownTopDocs])

  const specs = []

  // 01: Constitution & Rules (always generated)
  {
    const sources = []
    const parts = []
    const agents = readRepoFile('AGENTS.md')
    if (agents !== null) {
      sources.push('AGENTS.md')
      parts.push(formatSection('Constitution (`AGENTS.md`)', 'AGENTS.md', agents))
    }
    for (const file of ruleFiles) {
      const content = readRepoFile(file)
      if (content !== null) {
        sources.push(file)
        parts.push(formatSection(`Rule: \`${path.basename(file)}\``, file, content))
      }
    }
    for (const file of extraConstitutionFiles) {
      const content = readRepoFile(file)
      if (content !== null) {
        sources.push(file)
        parts.push(formatSection(`Reference: \`${file}\``, file, content))
      }
    }
    if (parts.length > 0) {
      specs.push({
        filename: '01-constitution-and-rules.md',
        title: `${projectName} — Constitution & Rules`,
        sources,
        body: parts.join('\n\n---\n\n'),
      })
    }
  }

  // 02: Architecture & Contracts (generated only when ARCHITECTURE.md or contractFiles exist)
  {
    const sources = []
    const parts = []
    const arch = readRepoFile('docs/ARCHITECTURE.md')
    if (arch !== null) {
      sources.push('docs/ARCHITECTURE.md')
      parts.push(formatSection('Architecture (`docs/ARCHITECTURE.md`)', 'docs/ARCHITECTURE.md', arch))
    }
    for (const file of contractFiles) {
      const content = readRepoFile(file)
      if (content !== null) {
        sources.push(file)
        const ext = path.extname(file).replace(/^\./, '') || 'text'
        const wrapped = ext === 'md' ? content : `\`\`\`${ext}\n${content}\n\`\`\``
        parts.push(formatSection(`Contract: \`${file}\``, file, wrapped))
      }
    }
    if (parts.length > 0) {
      specs.push({
        filename: '02-architecture-and-contracts.md',
        title: `${projectName} — Architecture & Contracts`,
        sources,
        body: parts.join('\n\n---\n\n'),
      })
    }
  }

  // 03: Roadmap & Active Plans
  {
    const sources = []
    const parts = []
    const roadmap = readRepoFile('docs/ROADMAP.md')
    if (roadmap !== null) {
      sources.push('docs/ROADMAP.md')
      parts.push(formatSection('Roadmap (`docs/ROADMAP.md`)', 'docs/ROADMAP.md', roadmap))
    }
    for (const file of planFiles) {
      const content = readRepoFile(file)
      if (content !== null) {
        sources.push(file)
        parts.push(formatSection(`Plan: \`${path.basename(file)}\``, file, content))
      }
    }
    if (parts.length > 0) {
      specs.push({
        filename: '03-roadmap-and-active-plans.md',
        title: `${projectName} — Roadmap & Active Plans`,
        sources,
        body: parts.join('\n\n---\n\n'),
      })
    }
  }

  // 04: Research, Decisions & Audits (status-aware: full text for proposed, compact tables for adopted/superseded)
  {
    const sources = []
    const parts = []
    const researchReadme = readRepoFile('docs/research/README.md')
    if (researchReadme !== null) {
      sources.push('docs/research/README.md')
      parts.push(formatSection('Inbox Protocol & Research Template', 'docs/research/README.md', researchReadme))
    }

    const adoptedRows = []
    const supersededRows = []

    for (const file of researchFiles) {
      const content = readRepoFile(file)
      if (content === null) continue
      sources.push(file)
      const meta = parseResearchMeta(file, content)
      if (meta.status === 'adopted') {
        adoptedRows.push(`| \`${meta.filename}\` | ${meta.date} | **${meta.title}** — ${meta.summary} |`)
      } else if (meta.status === 'superseded') {
        supersededRows.push(`| \`${meta.filename}\` | ${meta.date} | **${meta.title}** — ${meta.summary} |`)
      } else {
        parts.push(formatSection(`Active Proposal: \`${meta.filename}\``, file, content))
      }
    }

    if (adoptedRows.length > 0) {
      parts.push(
        [
          `## Adopted Research & Decisions (${adoptedRows.length})`,
          '',
          '> Compact index to keep vault context lean. Full notes live in `docs/research/` in Git.',
          '',
          '| File | Date | Summary |',
          '| --- | --- | --- |',
          ...adoptedRows,
        ].join('\n'),
      )
    }

    if (supersededRows.length > 0) {
      parts.push(
        [
          `## Superseded / Rejected Ideas (${supersededRows.length} — Do Not Re-Propose)`,
          '',
          '| File | Date | Reason / Summary |',
          '| --- | --- | --- |',
          ...supersededRows,
        ].join('\n'),
      )
    }

    for (const file of extraTopLevelDocs) {
      const content = readRepoFile(file)
      if (content !== null) {
        sources.push(file)
        parts.push(formatSection(`Doc: \`${path.basename(file)}\``, file, content))
      }
    }
    for (const item of excerptSpecs) {
      const relPath = typeof item === 'string' ? item : item.path
      const maxLines = typeof item === 'string' ? 60 : Number(item.maxLines ?? 60)
      const excerpt = readExcerpt(relPath, maxLines)
      if (excerpt !== null) {
        sources.push(relPath)
        parts.push(formatSection(`Excerpt: \`${path.basename(relPath)}\``, relPath, excerpt))
      }
    }
    if (parts.length > 0) {
      specs.push({
        filename: '04-research-and-decisions.md',
        title: `${projectName} — Research, Decisions & Audits`,
        sources,
        body: parts.join('\n\n---\n\n'),
      })
    }
  }

  // 05: Repository / Project Map (always auto-generated)
  {
    const parts = [buildScriptsSection(), buildDirectoryOverview(config)].filter(Boolean)
    if (parts.length > 0) {
      specs.push({
        filename: '05-project-map.md',
        title: `${projectName} — Project Map`,
        sources: existsSync(path.join(REPO_ROOT, 'package.json')) ? ['package.json'] : [],
        body: parts.join('\n\n---\n\n'),
      })
    }
  }

  return specs
}

function writeBundle(outDir, meta, config) {
  mkdirSync(outDir, { recursive: true })
  const stage = config.stage || 'seed'
  const specs = createBundleSpecs(config)
  const generated = []

  // Remove stale bundle markdown files in outDir before writing fresh ones
  for (const entry of readdirSync(outDir, { withFileTypes: true })) {
    if (entry.isFile() && /^0[1-5]-.*\.md$/.test(entry.name)) {
      rmSync(path.join(outDir, entry.name), { force: true })
    }
  }

  for (const spec of specs) {
    const header = buildHeader(spec.title, meta, stage, spec.sources)
    const content = `${header}\n\n${spec.body}\n`
    const targetPath = path.join(outDir, spec.filename)
    writeFileSync(targetPath, content, 'utf8')
    generated.push({ filename: spec.filename, bytes: statSync(targetPath).size })
  }

  return generated
}

function formatSize(bytes) {
  return `${bytes} B (${(bytes / 1024).toFixed(1)} KB)`
}

function printBundleSummary(outDir, files) {
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0)
  console.log(`Project Brain bundle written to ${path.relative(REPO_ROOT, outDir) || '.'}:`)
  for (const file of files) {
    console.log(`  - ${file.filename}: ${formatSize(file.bytes)}`)
  }
  console.log(`  Total: ${formatSize(totalBytes)} across ${files.length} file(s)`)
}

// ---------------- Transport Helpers (Local FS + rclone) ----------------

function hasRclone() {
  const check = spawnSync('rclone', ['version'], { stdio: 'ignore' })
  return !check.error && check.status === 0
}

function isGoogleDriveRemote(remote) {
  const colonIdx = remote.indexOf(':')
  if (colonIdx <= 0) return false
  const prefix = remote.slice(0, colonIdx + 1)
  const list = spawnSync('rclone', ['listremotes', '--long'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  if (list.error || list.status !== 0) return false
  for (const line of list.stdout.split(/\r?\n/)) {
    const [name, type] = line.trim().split(/\s+/)
    if (name === prefix) return type === 'drive'
  }
  return false
}

function isMissingRemoteDirError(stderr) {
  if (!stderr) return false
  return /directory not found|404 not found|object not found|doesn't exist/i.test(stderr)
}

function printSetupHint(config) {
  const envVar = config.brain?.envVar || 'SUPERVISION_BRAIN_TARGET'
  const slug = config.projectName || path.basename(REPO_ROOT)
  console.log(
    [
      'Configure your Obsidian Project Brain target in `.env`:',
      `  Option 1 (Local Obsidian vault):  ${envVar}="$HOME/Obsidian/${slug}-Brain"`,
      `  Option 2 (rclone remote):         ${envVar}="myremote:projects/${slug}-Brain"`,
      'Then run: node scripts/sync-notebook.mjs --init-vault && node scripts/sync-notebook.mjs',
    ].join('\n'),
  )
}

function syncOutbound(outDir, transport, dryRun, config) {
  if (dryRun) {
    console.log('Dry run enabled; skipping vault upload.')
    return 0
  }

  if (!transport) {
    console.log('\nSkipping vault sync (no target configured).')
    printSetupHint(config)
    return 0
  }

  if (transport.kind === 'local') {
    mkdirSync(transport.path, { recursive: true })
    for (const entry of readdirSync(outDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue
      copyFileSync(path.join(outDir, entry.name), path.join(transport.path, entry.name))
    }
    console.log(`\nSynced bundle to local Obsidian vault: ${transport.path}`)
    return 0
  }

  if (!hasRclone()) {
    console.log('\nSkipping vault sync (rclone is not installed).')
    printSetupHint(config)
    return 0
  }

  console.log(`\nSyncing bundle to ${transport.remote} via rclone...`)
  const upload = spawnSync('rclone', ['copy', outDir, transport.remote], { stdio: 'inherit' })
  if (upload.error || upload.status !== 0) {
    console.error(`rclone copy failed with exit code ${upload.status ?? 1}.`)
    return upload.status ?? 1
  }
  console.log('Vault sync complete.')
  return 0
}

// ---------------- Vault Scaffolding (--init-vault) ----------------

function buildVaultStarterFiles(config, transport) {
  const projectName = config.projectName || path.basename(REPO_ROOT)
  const isHermes = Boolean(config.brain?.hermes || (Array.isArray(config.packs) && config.packs.includes('hermes')))
  const vaultPathLabel =
    config.brain?.vaultPathLabel ||
    config.brain?.hermesVaultPath ||
    (transport.kind === 'local'
      ? transport.path
      : isHermes
        ? `/vault/${transport.remote.slice(transport.remote.indexOf(':') + 1).replace(/^\/+/, '')}`
        : transport.remote)

  const syncCmd = config.brain?.syncCommand || 'node scripts/sync-notebook.mjs'
  const pullCmd = config.brain?.pullCommand || 'node scripts/sync-notebook.mjs --pull'

  const brainRulesMd = `# ${projectName} — Project Brain Rules

> Works for humans in Obsidian and any research assistant (Obsidian AI plugins, Claude, NotebookLM, Hermes, etc.).

## Vault Boundary
- \`${vaultPathLabel}\` is the dedicated Obsidian Project Brain for **${projectName}**.
- Keep all ${projectName} research, notes, and proposals inside this vault.

## Reference Files (Strictly Read-Only)
- Read \`01-constitution-and-rules.md\` through \`05-project-map.md\` (whichever exist for the project's current stage) for live repo context.
- Treat \`01..05.md\` and this file as **strictly read-only** — the repository owns and regenerates them via \`${syncCmd}\`.
- Never overwrite or edit \`01..05.md\` directly.

## Saving Notes & Proposals
- **Freeform research, links, rough brainstorms:** save in \`notes/\`.
- **Actionable proposals ("save in the inbox"):** create a top-level Markdown file at \`inbox/<kebab-case-topic>.md\` (no subfolders, never named \`README.md\`).
- Use this exact template (\`status: proposed\`):

\`\`\`markdown
---
topic: <short-kebab-title>
date: YYYY-MM-DD
status: proposed
---

# <Topic Title>

## Context
Why this research was done and what problem or opportunity it addresses.

## External Sources
- Source title / URL and key takeaways.

## Proposal / Influence on ${projectName}
Concrete proposal, trade-offs, and rejected alternatives.

## Target Files / Scope
- path/or/area — brief note on what changes or follows this decision.
\`\`\`

## Pulling Into the Repository
- Once a proposal is saved in \`inbox/\`, tell your coding agent: **"Check inbox for new proposals"** (runs \`${pullCmd}\`, imports it into \`docs/research/\`, and archives the original to \`inbox/processed/\`).
- Never delete files in bulk without confirmation.
`

  const proposalsBase = `properties:
  file.name:
    displayName: "Proposal"
  topic:
    displayName: "Topic"
  date:
    displayName: "Date"
  status:
    displayName: "Status"

views:
  - type: table
    name: "Pending Inbox"
    filters:
      and:
        - file.inFolder("inbox")
        - not:
            - file.inFolder("inbox/processed")
        - 'file.ext == "md"'
        - 'file.name != "README.md"'
    order:
      - file.name
      - topic
      - status
      - date
  - type: table
    name: "Processed"
    filters:
      and:
        - file.inFolder("inbox/processed")
        - 'file.ext == "md"'
        - 'file.name != "README.md"'
    order:
      - file.name
      - topic
      - status
      - date
`

  const proposalTemplate = `---
topic: {{title}}
date: {{date}}
status: proposed
---

# {{title}}

<!-- Works out of the box with Obsidian's built-in Templates core plugin.
     If you use the Templater community plugin, you may replace {{title}} / {{date}} with tp.file.title / tp.date.now. -->

## Context
Why this research was done and what problem or opportunity it addresses.

## External Sources
- Source title / URL and key takeaways.

## Proposal / Influence on ${projectName}
Concrete proposal, trade-offs, and rejected alternatives.

## Target Files / Scope
- path/or/area — brief note on what changes or follows this decision.
`

  const stage = config.stage || 'seed'
  const archLine =
    stage === 'seed'
      ? '- `02-architecture-and-contracts.md` _(appears automatically once this project reaches `active` stage)_'
      : '- [[02-architecture-and-contracts]] — Architecture and contracts'

  const homeMd = `# ${projectName} — Project Brain

Welcome to the dedicated Obsidian vault for **${projectName}**.

## Synced Repo Context (Read-Only)
- [[01-constitution-and-rules]] — Working contract, guardrails, and rules
${archLine}
- [[03-roadmap-and-active-plans]] — Current goals, milestones, and active plans
- [[04-research-and-decisions]] — Adopted/proposed research notes and inbox protocol
- [[05-project-map]] — Auto-generated folder and script overview

## Workspace
- [[BRAIN_RULES]] — Read-only / inbox rules for humans and any research assistant
- [[Proposals.base]] — Pending vs. processed inbox proposals
- \`inbox/\` — Drop actionable proposals here (or have your research assistant write them here)
- \`notes/\` — Freeform brainstorms, clippings, and scratchpads
`

  const files = {
    'BRAIN_RULES.md': brainRulesMd,
    'Proposals.base': proposalsBase,
    'notes/Proposal Template.md': proposalTemplate,
    'HOME.md': homeMd,
  }

  if (isHermes) {
    files['.hermes.md'] = `# ${projectName} — Hermes Vault Entrypoint\n\nRead and follow \`BRAIN_RULES.md\` in this vault strictly.\n\n- Vault path: \`${vaultPathLabel}\`\n- Treat \`01..05.md\`, \`BRAIN_RULES.md\`, and \`.hermes.md\` as strictly read-only.\n- Save freeform notes in \`${vaultPathLabel}/notes/\`.\n- Save actionable proposals in \`${vaultPathLabel}/inbox/<kebab-case-topic>.md\` (\`status: proposed\`) and report the full saved path.\n`
  }

  return files
}

function updateParentIndexContent(
  existingContent,
  projectName,
  vaultName,
  targetRaw,
  statusText = 'initialized',
  preserveSynced = false,
) {
  const header = [
    '# Project Brains Index',
    '',
    'Registry of dedicated per-project Obsidian vaults managed by `supervision`.',
    '',
    '| Project | Vault Folder | Sync Target | Status |',
    '| --- | --- | --- | --- |',
  ].join('\n')

  const row = `| **${projectName}** | \`${vaultName}/\` | \`${targetRaw}\` | ${statusText} |`
  if (!existingContent) {
    return `${header}\n${row}\n`
  }

  const lines = existingContent.trimEnd().split(/\r?\n/)
  const rowMarker = `\`${vaultName}/\``
  const existingIdx = lines.findIndex((l) => l.includes(rowMarker))
  if (existingIdx >= 0) {
    if (preserveSynced && /synced\s*\(/i.test(lines[existingIdx])) {
      return `${lines.join('\n')}\n`
    }
    lines[existingIdx] = row
    return `${lines.join('\n')}\n`
  }
  return `${lines.join('\n')}\n${row}\n`
}

function updateParentIndex(transport, projectName, statusText, preserveSynced = false) {
  if (!transport) return
  if (transport.kind === 'local') {
    const parentDir = path.dirname(transport.path)
    const vaultName = path.basename(transport.path)
    const indexPath = path.join(parentDir, 'INDEX.md')
    const existing = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : null
    writeFileSync(
      indexPath,
      updateParentIndexContent(existing, projectName, vaultName, transport.raw, statusText, preserveSynced),
      'utf8',
    )
    console.log(`  updated: ${indexPath}`)
    return
  }
  if (!hasRclone()) return
  const colonIdx = transport.remote.indexOf(':')
  const remotePrefix = transport.remote.slice(0, colonIdx + 1)
  const remotePath = transport.remote.slice(colonIdx + 1).replace(/^\/+|\/+$/g, '')
  const slashIdx = remotePath.lastIndexOf('/')
  if (slashIdx <= 0) return
  const parentRemote = `${remotePrefix}${remotePath.slice(0, slashIdx)}`
  const vaultName = remotePath.slice(slashIdx + 1)
  const remoteIndex = `${parentRemote}/INDEX.md`
  const cat = spawnSync('rclone', ['cat', remoteIndex], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const existing = cat.status === 0 ? cat.stdout : null
  const updated = updateParentIndexContent(existing, projectName, vaultName, transport.remote, statusText, preserveSynced)
  const tmpDir = mkdtempSync(path.join(tmpdir(), 'supervision-idx-'))
  try {
    const tmpIndex = path.join(tmpDir, 'INDEX.md')
    writeFileSync(tmpIndex, updated, 'utf8')
    const up = spawnSync('rclone', ['copyto', tmpIndex, remoteIndex], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    if (up.status === 0) {
      console.log(`  updated: ${remoteIndex}`)
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

// Auto-register the project in Hermes's projects.db (Docker container or local DB) when hermes pack is enabled
function registerHermesProject(config, transport, dryRun) {
  const isHermes = Boolean(config.brain?.hermes || (Array.isArray(config.packs) && config.packs.includes('hermes')))
  if (!isHermes) return

  const projectName = config.projectName || path.basename(REPO_ROOT)
  const slug = config.slug || slugify(projectName)
  const vaultPath =
    config.brain?.vaultPathLabel ||
    config.brain?.hermesVaultPath ||
    (transport.kind === 'rclone'
      ? `/vault/${transport.remote.slice(transport.remote.indexOf(':') + 1).replace(/^\/+/, '')}`
      : transport.path)
  const description = `${projectName} brain: specs, inbox briefs, research notes`

  if (dryRun) {
    console.log(`  [dry-run] Would register Hermes dashboard project "${projectName}" (${slug}) -> ${vaultPath}`)
    return
  }

  const pyScript = [
    'import sqlite3, time, secrets, sys',
    'db_path, slug, name, desc, vault_path = sys.argv[1:6]',
    'conn = sqlite3.connect(db_path)',
    'cur = conn.cursor()',
    'row = cur.execute("SELECT id, primary_path FROM projects WHERE slug = ?", (slug,)).fetchone()',
    'now = int(time.time())',
    'if row:',
    '    print(f"exists:{row[0]}")',
    'else:',
    '    pid = "p_" + secrets.token_hex(4)',
    '    cur.execute("INSERT INTO projects (id, slug, name, description, icon, color, board_slug, primary_path, created_at, archived) VALUES (?, ?, ?, ?, NULL, NULL, NULL, ?, ?, 0)", (pid, slug, name, desc, vault_path, now))',
    '    cur.execute("INSERT OR IGNORE INTO project_folders (project_id, path, label, is_primary, added_at) VALUES (?, ?, NULL, 1, ?)", (pid, vault_path, now))',
    '    conn.commit()',
    '    print(f"created:{pid}")',
  ].join('\n')

  // 1. Check for a running Hermes Docker container
  const ps = spawnSync('docker', ['ps', '--format', '{{.Names}}\t{{.Image}}'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  if (!ps.error && ps.status === 0) {
    const line = ps.stdout
      .split(/\r?\n/)
      .find((l) => /hermes-agent/i.test(l) || /^hermes/i.test(l.split('\t')[0] || ''))
    if (line) {
      const container = line.split('\t')[0].trim()
      const reg = spawnSync(
        'docker',
        ['exec', '-u', 'hermes', container, 'python3', '-c', pyScript, '/opt/data/projects.db', slug, projectName, description, vaultPath],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      )
      if (!reg.error && reg.status === 0) {
        const status = reg.stdout.trim()
        console.log(`  hermes project (${container}): ${status} -> ${vaultPath}`)
        return
      }
    }
  }

  // 2. Fallback: check local Hermes projects.db (native non-Docker install or test override)
  const localDbCandidates = [
    process.env.SUPERVISION_HERMES_PROJECTS_DB,
    process.env.HERMES_HOME ? path.join(process.env.HERMES_HOME, 'projects.db') : null,
    path.join(homedir(), '.hermes', 'projects.db'),
  ].filter(Boolean)

  for (const dbPath of localDbCandidates) {
    if (!existsSync(dbPath)) continue
    const reg = spawnSync('python3', ['-c', pyScript, dbPath, slug, projectName, description, vaultPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    if (!reg.error && reg.status === 0) {
      console.log(`  hermes project (${dbPath}): ${reg.stdout.trim()} -> ${vaultPath}`)
      return
    }
  }

  console.log('  hermes project: skipped (no local Hermes container or projects.db detected on this machine)')
}

function initVault(transport, dryRun, registerIndex, config) {
  if (!transport) {
    console.error('Cannot initialize vault: no target configured.')
    printSetupHint(config)
    return 1
  }

  const files = buildVaultStarterFiles(config, transport)
  const projectName = config.projectName || path.basename(REPO_ROOT)

  if (dryRun) {
    console.log(`[dry-run] Would initialize Obsidian vault at: ${transport.raw}`)
    console.log('  Folders: inbox/, inbox/processed/, notes/')
    for (const rel of Object.keys(files)) {
      console.log(`  File (if missing): ${rel}`)
    }
    return 0
  }

  if (transport.kind === 'local') {
    mkdirSync(path.join(transport.path, 'inbox', 'processed'), { recursive: true })
    mkdirSync(path.join(transport.path, 'notes'), { recursive: true })

    for (const [rel, content] of Object.entries(files)) {
      const dest = path.join(transport.path, rel)
      if (!existsSync(dest)) {
        mkdirSync(path.dirname(dest), { recursive: true })
        writeFileSync(dest, content, 'utf8')
        console.log(`  created: ${rel}`)
      } else {
        console.log(`  exists:  ${rel} (preserved)`)
      }
    }

    if (registerIndex) {
      updateParentIndex(transport, projectName, 'initialized', true)
    }

    registerHermesProject(config, transport, dryRun)
    console.log(`Vault initialized at ${transport.path}`)
    return 0
  }

  if (!hasRclone()) {
    console.error('Cannot initialize remote vault: rclone is not installed.')
    return 1
  }

  const stageDir = mkdtempSync(path.join(tmpdir(), 'supervision-vault-init-'))
  try {
    for (const sub of ['', '/inbox', '/inbox/processed', '/notes']) {
      const mk = spawnSync('rclone', ['mkdir', `${transport.remote}${sub}`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      if (mk.error || mk.status !== 0) {
        console.error(mk.stderr?.trim() || `rclone mkdir failed for ${transport.remote}${sub}`)
        return mk.status ?? 1
      }
    }

    for (const [rel, content] of Object.entries(files)) {
      const localTmp = path.join(stageDir, rel)
      mkdirSync(path.dirname(localTmp), { recursive: true })
      writeFileSync(localTmp, content, 'utf8')
    }

    // --ignore-existing ensures we never overwrite a user's customized vault files
    const copy = spawnSync('rclone', ['copy', stageDir, transport.remote, '--ignore-existing'], {
      stdio: 'inherit',
    })
    if (copy.error || copy.status !== 0) {
      console.error(`rclone copy failed with exit code ${copy.status ?? 1}`)
      return copy.status ?? 1
    }

    if (registerIndex) {
      updateParentIndex(transport, projectName, 'initialized', true)
    }

    registerHermesProject(config, transport, dryRun)
    console.log(`Remote vault initialized at ${transport.remote}`)
    return 0
  } finally {
    rmSync(stageDir, { recursive: true, force: true })
  }
}

// ---------------- Inbound Pull (--pull) ----------------

function extractFrontmatterStatus(markdown) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)
  if (!fm) return ''
  const match = /^status:\s*(.+)$/m.exec(fm[1])
  return match ? match[1].replace(/^['"]|['"]$/g, '').trim().toLowerCase() : ''
}

function resolveCollisionSafeResearchPath(researchDir, preferredName) {
  const base = preferredName.replace(/\.md$/i, '')
  const stamp = new Date().toISOString().slice(0, 10)
  let candidate = `${base}-${stamp}.md`
  let n = 2
  while (existsSync(path.join(researchDir, candidate))) {
    candidate = `${base}-${stamp}-${n}.md`
    n += 1
  }
  return candidate
}

function buildArchiveFilename(rawName, existingSet) {
  if (!existingSet.has(rawName)) return rawName
  const extMatch = /\.md$/i.exec(rawName)
  const ext = extMatch ? extMatch[0] : '.md'
  const base = extMatch ? rawName.slice(0, -ext.length) : rawName
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-')
  let candidate = `${base}-${stamp}${ext}`
  let n = 2
  while (existingSet.has(candidate)) {
    candidate = `${base}-${stamp}-${n}${ext}`
    n += 1
  }
  return candidate
}

function writeProposalSafely(researchDir, preferredName, incoming, buckets) {
  const targetPath = path.join(researchDir, preferredName)
  const relTarget = `docs/research/${preferredName}`

  if (!existsSync(targetPath)) {
    writeFileSync(targetPath, incoming, 'utf8')
    buckets.added.push(relTarget)
    return
  }

  const existing = readFileSync(targetPath, 'utf8')
  if (existing === incoming) {
    buckets.unchanged.push(relTarget)
    return
  }

  // Never overwrite an existing differing research note (especially adopted/superseded docs)
  const existingStatus = extractFrontmatterStatus(existing) || 'existing'
  const safeName = resolveCollisionSafeResearchPath(researchDir, preferredName)
  writeFileSync(path.join(researchDir, safeName), incoming, 'utf8')
  buckets.conflicts.push(`docs/research/${safeName} (preserved ${existingStatus} ${relTarget})`)
}

function pullFromInbox(transport, dryRun, config) {
  if (!transport) {
    console.log('Skipping inbox pull (no target configured).')
    printSetupHint(config)
    return 0
  }

  const researchDir = path.join(REPO_ROOT, 'docs', 'research')
  mkdirSync(researchDir, { recursive: true })

  if (transport.kind === 'local') {
    const inboxDir = path.join(transport.path, 'inbox')
    if (!existsSync(inboxDir)) {
      console.log(`Inbox folder not found yet at ${inboxDir}. Run with --init-vault first.`)
      return 0
    }

    const pulled = readdirSync(inboxDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md') && e.name.toLowerCase() !== 'readme.md')
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b))

    if (pulled.length === 0) {
      console.log(`No new proposals found in ${inboxDir}.`)
      return 0
    }

    if (dryRun) {
      console.log(`Found ${pulled.length} inbox file(s) in ${inboxDir}:`)
      for (const name of pulled) {
        console.log(`  - ${name} -> docs/research/${slugifyMarkdownFilename(name)}`)
      }
      return 0
    }

    const processedDir = path.join(inboxDir, 'processed')
    mkdirSync(processedDir, { recursive: true })
    const existingArchived = new Set(readdirSync(processedDir))

    const buckets = { added: [], conflicts: [], unchanged: [] }
    const archived = []

    for (const rawName of pulled) {
      const targetName = slugifyMarkdownFilename(rawName)
      const incoming = `${readFileSync(path.join(inboxDir, rawName), 'utf8').replace(/\r\n/g, '\n').trimEnd()}\n`
      writeProposalSafely(researchDir, targetName, incoming, buckets)

      const archiveName = buildArchiveFilename(rawName, existingArchived)
      existingArchived.add(archiveName)
      renameSync(path.join(inboxDir, rawName), path.join(processedDir, archiveName))
      archived.push(archiveName === rawName ? rawName : `${rawName} -> ${archiveName}`)
    }

    if (buckets.added.length > 0) console.log(`  NEW (${buckets.added.length}): ${buckets.added.join(', ')}`)
    if (buckets.conflicts.length > 0)
      console.log(`  CONFLICT-SAFE (${buckets.conflicts.length}): ${buckets.conflicts.join('; ')}`)
    if (buckets.unchanged.length > 0) console.log(`  UNCHANGED (${buckets.unchanged.length}): ${buckets.unchanged.join(', ')}`)
    console.log(`  ARCHIVED (${archived.length}): ${archived.join(', ')} -> ${processedDir}/`)
    if (buckets.added.length > 0 || buckets.conflicts.length > 0) {
      console.log('Next: review the pulled file(s), link new docs in docs/INDEX.md, and run `node scripts/doc-lint.mjs`.')
    }
    return 0
  }

  // rclone transport
  if (!hasRclone()) {
    console.log('Skipping inbox pull (rclone is not installed).')
    printSetupHint(config)
    return 0
  }

  const inboxRemote = `${transport.remote}/inbox`
  const driveExportArgs = isGoogleDriveRemote(transport.remote) ? ['--drive-export-formats', 'md'] : []
  const mdInclude = '*.[mM][dD]'

  if (dryRun) {
    console.log(`Checking inbox at ${inboxRemote} (dry run)...`)
    const list = spawnSync(
      'rclone',
      ['lsf', inboxRemote, '--max-depth', '1', '--files-only', ...driveExportArgs, '--include', mdInclude],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    )
    if (list.error || list.status !== 0) {
      const stderr = list.stderr?.trim()
      if (isMissingRemoteDirError(stderr)) {
        console.log(`Inbox folder not found yet at ${inboxRemote}. Run with --init-vault first.`)
        return 0
      }
      console.error(stderr || `rclone lsf failed with exit code ${list.status ?? 1}.`)
      return list.status ?? 1
    }

    const entries = list.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.toLowerCase().endsWith('.md') && l.toLowerCase() !== 'readme.md')

    if (entries.length === 0) {
      console.log(`No proposals found in ${inboxRemote}.`)
      return 0
    }
    console.log(`Found ${entries.length} inbox file(s):`)
    for (const entry of entries) {
      console.log(`  - ${entry} -> docs/research/${slugifyMarkdownFilename(entry)}`)
    }
    return 0
  }

  const stageDir = mkdtempSync(path.join(tmpdir(), 'supervision-inbox-'))
  try {
    console.log(`Pulling proposals from ${inboxRemote} into docs/research/...`)
    const pull = spawnSync(
      'rclone',
      ['copy', inboxRemote, stageDir, '--max-depth', '1', ...driveExportArgs, '--include', mdInclude],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    )
    if (pull.error || pull.status !== 0) {
      const stderr = pull.stderr?.trim()
      if (isMissingRemoteDirError(stderr)) {
        console.log(`Inbox folder not found yet at ${inboxRemote}. Run with --init-vault first.`)
        return 0
      }
      console.error(stderr || `rclone copy failed with exit code ${pull.status ?? 1}.`)
      return pull.status ?? 1
    }

    const pulled = readdirSync(stageDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md') && e.name.toLowerCase() !== 'readme.md')
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b))

    if (pulled.length === 0) {
      console.log(`No new proposals found in ${inboxRemote}.`)
      return 0
    }

    const buckets = { added: [], conflicts: [], unchanged: [] }
    for (const rawName of pulled) {
      const targetName = slugifyMarkdownFilename(rawName)
      const incoming = `${readFileSync(path.join(stageDir, rawName), 'utf8').replace(/\r\n/g, '\n').trimEnd()}\n`
      writeProposalSafely(researchDir, targetName, incoming, buckets)
    }

    const processedRemote = `${inboxRemote}/processed`
    const archived = []
    const archiveFailed = []

    const mk = spawnSync('rclone', ['mkdir', processedRemote], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    if (mk.status === 0) {
      const listProcessed = spawnSync('rclone', ['lsf', processedRemote, '--max-depth', '1', '--files-only'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      const existingArchived = new Set(
        listProcessed.status === 0
          ? listProcessed.stdout
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean)
          : [],
      )

      for (const rawName of pulled) {
        const archiveName = buildArchiveFilename(rawName, existingArchived)
        existingArchived.add(archiveName)
        const mv = spawnSync('rclone', ['moveto', `${inboxRemote}/${rawName}`, `${processedRemote}/${archiveName}`], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        if (mv.status === 0) archived.push(archiveName === rawName ? rawName : `${rawName} -> ${archiveName}`)
        else archiveFailed.push(`${rawName} (${mv.stderr?.trim() || `exit ${mv.status ?? 1}`})`)
      }
    } else {
      console.warn(`Warning: could not create ${processedRemote}`)
    }

    if (buckets.added.length > 0) console.log(`  NEW (${buckets.added.length}): ${buckets.added.join(', ')}`)
    if (buckets.conflicts.length > 0)
      console.log(`  CONFLICT-SAFE (${buckets.conflicts.length}): ${buckets.conflicts.join('; ')}`)
    if (buckets.unchanged.length > 0) console.log(`  UNCHANGED (${buckets.unchanged.length}): ${buckets.unchanged.join(', ')}`)
    if (archived.length > 0) console.log(`  ARCHIVED (${archived.length}): ${archived.join(', ')} -> ${processedRemote}/`)
    if (archiveFailed.length > 0) console.warn(`  ARCHIVE FAILED: ${archiveFailed.join(', ')}`)
    if (buckets.added.length > 0 || buckets.conflicts.length > 0) {
      console.log('Next: review the pulled file(s), link new docs in docs/INDEX.md, and run `node scripts/doc-lint.mjs`.')
    }
    return 0
  } finally {
    rmSync(stageDir, { recursive: true, force: true })
  }
}

// Mirror adopted/superseded status from docs/research/ back into inbox/processed/ so Obsidian Proposals.base stays accurate
function collectSettledResearchStatuses() {
  const statusMap = new Map()
  for (const file of listSortedMarkdownFiles('docs/research', ['README.md'])) {
    const content = readRepoFile(file)
    if (!content) continue
    const meta = parseResearchMeta(file, content)
    if (meta.status === 'adopted' || meta.status === 'superseded') {
      statusMap.set(meta.filename.toLowerCase(), meta.status)
      statusMap.set(`${slugify(meta.topic, 'proposal')}.md`, meta.status)
    }
  }
  return statusMap
}

function rewriteFrontmatterStatus(markdown, newStatus) {
  const fmMatch = /^(---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/.exec(markdown)
  if (!fmMatch) return null
  const currentMatch = /^status:\s*(.+)$/m.exec(fmMatch[2])
  if (!currentMatch) return null
  const currentVal = currentMatch[1].replace(/^['"]|['"]$/g, '').trim().toLowerCase()
  if (currentVal === newStatus) return null
  const updatedFm = fmMatch[2].replace(/^status:\s*.+$/m, `status: ${newStatus}`)
  return `${fmMatch[1]}${updatedFm}${fmMatch[3]}${markdown.slice(fmMatch[0].length)}`
}

function loadStatusCache(outDir) {
  const cachePath = path.join(outDir, '.status-cache.json')
  if (!existsSync(cachePath)) return {}
  try {
    return JSON.parse(readFileSync(cachePath, 'utf8'))
  } catch {
    return {}
  }
}

function saveStatusCache(outDir, cache) {
  mkdirSync(outDir, { recursive: true })
  writeFileSync(path.join(outDir, '.status-cache.json'), `${JSON.stringify(cache, null, 2)}\n`, 'utf8')
}

function syncProcessedProposalStatuses(transport, outDir) {
  if (!transport) return
  const settled = collectSettledResearchStatuses()
  if (settled.size === 0) return

  const cache = loadStatusCache(outDir)
  let cacheChanged = false
  let updatedCount = 0

  if (transport.kind === 'local') {
    const processedDir = path.join(transport.path, 'inbox', 'processed')
    if (!existsSync(processedDir)) return
    for (const entry of readdirSync(processedDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue
      const fullPath = path.join(processedDir, entry.name)
      const slugName = slugifyMarkdownFilename(entry.name.replace(/-\d{8}-\d{6}(?:-\d+)?(?=\.md$)/i, ''))
      const expectedFromName = settled.get(slugName)
      if (expectedFromName && cache[entry.name] === expectedFromName) continue

      const raw = readFileSync(fullPath, 'utf8')
      const meta = parseResearchMeta(entry.name, raw)
      const targetStatus = expectedFromName || settled.get(`${slugify(meta.topic, 'proposal')}.md`)
      if (!targetStatus) continue
      const rewritten = rewriteFrontmatterStatus(raw, targetStatus)
      if (rewritten) {
        writeFileSync(fullPath, rewritten, 'utf8')
        updatedCount += 1
      }
      if (cache[entry.name] !== targetStatus) {
        cache[entry.name] = targetStatus
        cacheChanged = true
      }
    }
    if (cacheChanged) saveStatusCache(outDir, cache)
    if (updatedCount > 0) {
      console.log(`  synced status for ${updatedCount} archived proposal(s) in inbox/processed/ (Proposals.base up to date)`)
    }
    return
  }

  if (!hasRclone()) return
  const processedRemote = `${transport.remote}/inbox/processed`
  const list = spawnSync('rclone', ['lsf', processedRemote, '--max-depth', '1', '--files-only', '--include', '*.[mM][dD]'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  if (list.status !== 0) return
  const names = list.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (names.length === 0) return

  const pendingNames = names.filter((name) => {
    const slugName = slugifyMarkdownFilename(name.replace(/-\d{8}-\d{6}(?:-\d+)?(?=\.md$)/i, ''))
    const targetStatus = settled.get(slugName)
    return Boolean(targetStatus && cache[name] !== targetStatus)
  })
  if (pendingNames.length === 0) return

  const tmpDir = mkdtempSync(path.join(tmpdir(), 'supervision-status-'))
  try {
    for (const name of pendingNames) {
      const slugName = slugifyMarkdownFilename(name.replace(/-\d{8}-\d{6}(?:-\d+)?(?=\.md$)/i, ''))
      const targetStatus = settled.get(slugName)
      const remoteFile = `${processedRemote}/${name}`
      const cat = spawnSync('rclone', ['cat', remoteFile], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      if (cat.status !== 0) continue
      const rewritten = rewriteFrontmatterStatus(cat.stdout, targetStatus)
      if (!rewritten) {
        cache[name] = targetStatus
        cacheChanged = true
        continue
      }
      const tmpFile = path.join(tmpDir, name)
      writeFileSync(tmpFile, rewritten, 'utf8')
      const up = spawnSync('rclone', ['copyto', tmpFile, remoteFile], { stdio: 'ignore' })
      if (up.status === 0) {
        updatedCount += 1
        cache[name] = targetStatus
        cacheChanged = true
      }
    }
    if (cacheChanged) saveStatusCache(outDir, cache)
    if (updatedCount > 0) {
      console.log(`  synced status for ${updatedCount} archived proposal(s) in ${processedRemote}/`)
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

function main() {
  const config = loadConfig()
  const options = parseArgs(process.argv.slice(2), config)

  if (options.help) {
    printHelp(config)
    return
  }

  const transport = detectTransport(options.target)

  if (options.initVault) {
    const code = initVault(transport, options.dryRun, options.registerIndex, config)
    if (code !== 0) process.exitCode = code
    return
  }

  if (options.pull) {
    const code = pullFromInbox(transport, options.dryRun, config)
    if (code !== 0) process.exitCode = code
    return
  }

  const meta = getGitMetadata()
  if (!options.dryRun && meta.branch !== 'main' && meta.branch !== 'master' && meta.branch !== 'unknown') {
    console.log(`Note: syncing Project Brain from branch "${meta.branch}" (not main/master).`)
  }
  const files = writeBundle(options.outDir, meta, config)
  printBundleSummary(options.outDir, files)

  const code = syncOutbound(options.outDir, transport, options.dryRun, config)
  if (code === 0 && !options.dryRun && transport) {
    syncProcessedProposalStatuses(transport, options.outDir)
    if (options.registerIndex) {
      const projectName = config.projectName || path.basename(REPO_ROOT)
      const stage = config.stage || 'seed'
      const statusText = `synced (${stage} · \`${meta.commit}\` · ${meta.generatedAt.slice(0, 10)})`
      updateParentIndex(transport, projectName, statusText)
    }
  }
  if (code !== 0) process.exitCode = code
}

main()
