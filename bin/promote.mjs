#!/usr/bin/env node
// bin/promote.mjs — Cleanly promote a `supervision` project across stages:
//   seed -> active -> mature
// Non-destructive: scaffolds missing stage docs/rules and links them in docs/INDEX.md.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const TEMPLATE_ROOT = path.resolve(path.dirname(__filename), '..')
const STAGES = ['seed', 'active', 'mature']

function printHelp() {
  console.log(
    [
      'Usage: supervision promote [options]',
      '',
      'Promotes a project from seed -> active -> mature, scaffolding missing docs/rules safely.',
      '',
      'Options:',
      '  --target <dir>       Target repository directory (default: current working directory)',
      '  --to <stage>         Explicit destination stage: active | mature (default: next stage)',
      '  --dry-run            Preview planned changes without writing files',
      '  -h, --help           Show this help message',
    ].join('\n'),
  )
}

function parseArgs(argv) {
  const opts = { target: process.cwd(), to: '', dryRun: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') opts.help = true
    else if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--target' && argv[i + 1]) {
      opts.target = path.resolve(argv[i + 1])
      i += 1
    } else if (arg.startsWith('--target=')) {
      opts.target = path.resolve(arg.slice('--target='.length))
    } else if (arg === '--to' && argv[i + 1]) {
      opts.to = argv[i + 1].trim()
      i += 1
    } else if (arg.startsWith('--to=')) {
      opts.to = arg.slice('--to='.length).trim()
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return opts
}

function interpolate(content, vars) {
  let out = content
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{{${k}}}`, v)
  }
  return out
}

function ensureIndexLink(indexPath, linkTarget, lineToInsert, sectionHeading, dryRun) {
  if (!existsSync(indexPath)) return false
  const content = readFileSync(indexPath, 'utf8')
  if (content.includes(`(${linkTarget})`)) return false

  const lines = content.split(/\r?\n/)
  const headingIdx = lines.findIndex((l) => l.trim() === sectionHeading)
  let updated
  if (headingIdx >= 0) {
    let insertAt = headingIdx + 1
    while (insertAt < lines.length && lines[insertAt].trim() === '') insertAt += 1
    while (insertAt < lines.length && lines[insertAt].startsWith('- ')) insertAt += 1
    lines.splice(insertAt, 0, lineToInsert)
    updated = `${lines.join('\n').trimEnd()}\n`
  } else {
    updated = `${content.trimEnd()}\n${lineToInsert}\n`
  }

  if (dryRun) {
    console.log(`  [dry-run] link ${linkTarget} in docs/INDEX.md`)
    return true
  }
  writeFileSync(indexPath, updated, 'utf8')
  console.log(`  updated: docs/INDEX.md (+ ${linkTarget})`)
  return true
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    printHelp()
    return
  }

  const configPath = path.join(opts.target, 'supervision.config.json')
  if (!existsSync(configPath)) {
    console.error(`supervision promote: supervision.config.json not found in ${opts.target}. Run \`supervision init\` first.`)
    process.exit(1)
  }

  const config = JSON.parse(readFileSync(configPath, 'utf8'))
  const currentStage = STAGES.includes(config.stage) ? config.stage : 'seed'
  const currentIdx = STAGES.indexOf(currentStage)

  let nextStage = opts.to
  if (!nextStage) {
    if (currentIdx >= STAGES.length - 1) {
      console.log(`Project "${config.projectName || path.basename(opts.target)}" is already at stage="${currentStage}".`)
      return
    }
    nextStage = STAGES[currentIdx + 1]
  }

  if (!STAGES.includes(nextStage) || nextStage === 'seed') {
    console.error(`Invalid --to stage "${nextStage}". Expected "active" or "mature".`)
    process.exit(1)
  }

  const projectName = config.projectName || path.basename(opts.target)
  const syncCmd = config.brain?.syncCommand || 'node scripts/sync-notebook.mjs'
  const vars = { PROJECT_NAME: projectName, SYNC_CMD: syncCmd }

  console.log(`Promoting "${projectName}" (${currentStage} -> ${nextStage})${opts.dryRun ? ' [dry-run]' : ''}...`)

  // 1. Scaffold missing active/mature docs & rules non-destructively
  const requiredTemplates = [
    '.agents/rules/architecture.md',
    'docs/ARCHITECTURE.md',
    'docs/plans/README.md',
  ]
  for (const rel of requiredTemplates) {
    const dest = path.join(opts.target, rel)
    if (existsSync(dest)) {
      console.log(`  exists:  ${rel} (preserved)`)
      continue
    }
    const src = path.join(TEMPLATE_ROOT, 'core', 'templates', rel)
    const content = interpolate(readFileSync(src, 'utf8'), vars)
    if (opts.dryRun) {
      console.log(`  [dry-run] create: ${rel}`)
    } else {
      mkdirSync(path.dirname(dest), { recursive: true })
      writeFileSync(dest, content, 'utf8')
      console.log(`  created: ${rel}`)
    }
  }

  // 2. Link new docs in docs/INDEX.md
  const indexPath = path.join(opts.target, 'docs', 'INDEX.md')
  ensureIndexLink(
    indexPath,
    './ARCHITECTURE.md',
    '- [ARCHITECTURE.md](./ARCHITECTURE.md) — Current-state topology, core components, and conventions.',
    '## Core Reference',
    opts.dryRun,
  )
  ensureIndexLink(
    indexPath,
    './plans/README.md',
    '- [plans/README.md](./plans/README.md) — Lifecycle for active multi-step plans (`docs/plans/` -> `docs/ROADMAP.md`).',
    '## Plans & Research',
    opts.dryRun,
  )

  // 3. Update supervision.config.json stage
  config.stage = nextStage
  if (opts.dryRun) {
    console.log(`  [dry-run] update: supervision.config.json (stage="${nextStage}")`)
    return
  }
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
  console.log(`  updated: supervision.config.json (stage="${nextStage}")`)

  // 4. Verify doc-lint
  const docLintPath = path.join(opts.target, 'scripts', 'doc-lint.mjs')
  if (existsSync(docLintPath)) {
    console.log('\nVerifying doc-lint...')
    const lintRes = spawnSync(process.execPath, [docLintPath], { cwd: opts.target, stdio: 'inherit' })
    if (lintRes.status !== 0) process.exitCode = lintRes.status ?? 1
  }

  console.log('\nNext steps:')
  console.log('  1. Fill in docs/ARCHITECTURE.md and .agents/rules/architecture.md with settled decisions.')
  console.log(`  2. Run \`${syncCmd}\` — 02-architecture-and-contracts.md will now sync to your Obsidian vault!`)
}

main()
