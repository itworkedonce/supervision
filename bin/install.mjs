#!/usr/bin/env node
// bin/install.mjs — Zero-dependency scaffolder & upgrader for `supervision`
// Works on Node 20+ and Bun without any npm install.

import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const TEMPLATE_ROOT = path.resolve(path.dirname(__filename), '..')
const TEMPLATE_VERSION = '0.4.0'
const VALID_STAGES = new Set(['seed', 'active', 'mature'])
const AVAILABLE_PACKS = ['vite-ts', 'python', 'visual-audit', 'upstream-audit', 'github-ci', 'hermes']

function slugify(value) {
  return (
    String(value)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project'
  )
}

function printHelp() {
  console.log(
    [
      `supervision v${TEMPLATE_VERSION} — Progressive AI Workflow & Obsidian Project Brain Installer`,
      '',
      'Usage: node bin/install.mjs [options]',
      '',
      'Options:',
      '  --target <dir>            Target repository directory (default: current working directory)',
      '  --name <name>             Human-readable project name (default: folder name)',
      '  --summary <text>          Short one-line project summary for AGENTS.md',
      '  --stage <stage>           Maturity stage: seed | active | mature (default: seed)',
      '  --brain <target>          Obsidian vault target: local path (Obsidian Sync/local) OR rclone remote:path',
      '  --vault-label <path>      Display path for docs/BRAIN_RULES.md (e.g. /vault/projects/App-Brain for Hermes)',
      `  --packs <a,b>             Comma-separated optional packs: ${AVAILABLE_PACKS.join(', ')}`,
      '  --runner <runner>         Command runner: auto | bun | npm | pnpm | node (default: auto)',
      '  --init-vault              Also run sync-notebook.mjs --init-vault after scaffolding',
      '  --install-deps            Install recommended devDependencies for selected packs (e.g., vite-ts)',
      '  --wizard                  Run the friendly step-by-step interactive setup wizard',
      '  --upgrade                 Upgrade engine scripts only (never overwrites project docs/rules)',
      '  --force                   Allow overwriting existing template files during install',
      '  --dry-run                 Preview changes without writing files',
      '  -h, --help                Show this help message',
    ].join('\n'),
  )
}

function parseArgs(argv) {
  const opts = {
    target: process.cwd(),
    name: null,
    summary: 'Describe what this project builds or explores in 1-2 sentences.',
    stage: 'seed',
    brain: '',
    hermesVault: '',
    packs: [],
    runner: 'auto',
    initVault: false,
    installDeps: false,
    wizard: false,
    upgrade: false,
    force: false,
    dryRun: false,
    help: false,
  }

  const readNext = (i, flag) => {
    const val = argv[i + 1]
    if (!val || val.startsWith('-')) throw new Error(`Missing value for ${flag}`)
    return val
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg) continue
    if (arg === '-h' || arg === '--help') opts.help = true
    else if (arg === '--init-vault') opts.initVault = true
    else if (arg === '--install-deps') opts.installDeps = true
    else if (arg === '--wizard') opts.wizard = true
    else if (arg === '--upgrade') opts.upgrade = true
    else if (arg === '--force') opts.force = true
    else if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--target') {
      opts.target = path.resolve(readNext(i, arg))
      i += 1
    } else if (arg.startsWith('--target=')) {
      opts.target = path.resolve(arg.slice('--target='.length))
    } else if (arg === '--name') {
      opts.name = readNext(i, arg)
      i += 1
    } else if (arg.startsWith('--name=')) {
      opts.name = arg.slice('--name='.length)
    } else if (arg === '--summary') {
      opts.summary = readNext(i, arg)
      i += 1
    } else if (arg.startsWith('--summary=')) {
      opts.summary = arg.slice('--summary='.length)
    } else if (arg === '--stage') {
      opts.stage = readNext(i, arg)
      i += 1
    } else if (arg.startsWith('--stage=')) {
      opts.stage = arg.slice('--stage='.length)
    } else if (arg === '--brain') {
      opts.brain = readNext(i, arg)
      i += 1
    } else if (arg.startsWith('--brain=')) {
      opts.brain = arg.slice('--brain='.length)
    } else if (arg === '--hermes-vault' || arg === '--vault-label') {
      opts.hermesVault = readNext(i, arg)
      i += 1
    } else if (arg.startsWith('--hermes-vault=')) {
      opts.hermesVault = arg.slice('--hermes-vault='.length)
    } else if (arg.startsWith('--vault-label=')) {
      opts.hermesVault = arg.slice('--vault-label='.length)
    } else if (arg === '--packs') {
      opts.packs = readNext(i, arg)
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
      i += 1
    } else if (arg.startsWith('--packs=')) {
      opts.packs = arg
        .slice('--packs='.length)
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
    } else if (arg === '--runner') {
      opts.runner = readNext(i, arg)
      i += 1
    } else if (arg.startsWith('--runner=')) {
      opts.runner = arg.slice('--runner='.length)
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }

  if (!VALID_STAGES.has(opts.stage)) {
    throw new Error(`Invalid --stage "${opts.stage}". Expected one of: seed, active, mature`)
  }
  for (const pack of opts.packs) {
    if (!AVAILABLE_PACKS.includes(pack)) {
      throw new Error(`Unknown pack "${pack}". Available packs: ${AVAILABLE_PACKS.join(', ')}`)
    }
  }
  if (!opts.name) {
    opts.name = path.basename(opts.target)
  }

  return opts
}

function detectRunner(targetDir, requested) {
  if (requested && requested !== 'auto') return requested
  if (existsSync(path.join(targetDir, 'bun.lock')) || existsSync(path.join(targetDir, 'bun.lockb'))) return 'bun'
  if (existsSync(path.join(targetDir, 'pnpm-lock.yaml'))) return 'pnpm'
  if (existsSync(path.join(targetDir, 'package.json'))) return 'npm'
  return 'node'
}

function deriveCommands(runner, packs) {
  if (packs.includes('python') && runner === 'node') {
    return {
      docLint: 'make doc-lint',
      sync: 'make brain-sync',
      pull: 'make brain-pull',
      verifyFast: 'make verify-fast',
      verifyAll: 'make verify-all',
    }
  }
  if (runner === 'bun') {
    return {
      docLint: 'bun run doc-lint',
      sync: 'bun run brain:sync',
      pull: 'bun run brain:pull',
      verifyFast: 'bun run verify:fast',
      verifyAll: 'bun run verify:all',
    }
  }
  if (runner === 'pnpm') {
    return {
      docLint: 'pnpm run doc-lint',
      sync: 'pnpm run brain:sync',
      pull: 'pnpm run brain:pull',
      verifyFast: 'pnpm run verify:fast',
      verifyAll: 'pnpm run verify:all',
    }
  }
  if (runner === 'npm') {
    return {
      docLint: 'npm run doc-lint',
      sync: 'npm run brain:sync',
      pull: 'npm run brain:pull',
      verifyFast: 'npm run verify:fast',
      verifyAll: 'npm run verify:all',
    }
  }
  return {
    docLint: 'node scripts/doc-lint.mjs',
    sync: 'node scripts/sync-notebook.mjs',
    pull: 'node scripts/sync-notebook.mjs --pull',
    verifyFast: 'node scripts/doc-lint.mjs',
    verifyAll: 'node scripts/doc-lint.mjs && node scripts/sync-notebook.mjs --dry-run',
  }
}

function deriveVaultPathLabel(brainTarget, explicitLabel, projectName, isHermes) {
  if (explicitLabel) return explicitLabel
  if (!brainTarget) return isHermes ? `/vault/projects/${projectName}-Brain` : `~/Obsidian/${projectName}-Brain`
  if (brainTarget.startsWith('/') || brainTarget.startsWith('~/') || brainTarget.startsWith('./')) {
    return brainTarget
  }
  const colonIdx = brainTarget.indexOf(':')
  if (colonIdx > 0 && isHermes) {
    const suffix = brainTarget.slice(colonIdx + 1).replace(/^\/+/, '')
    return `/vault/${suffix}`
  }
  return brainTarget
}

function interpolate(content, vars) {
  let out = content
  for (const [key, value] of Object.entries(vars)) {
    out = out.replaceAll(`{{${key}}}`, value)
  }
  return out
}

function writeManagedFile(destPath, content, { force = false, executable = false, dryRun = false, log }) {
  const existed = existsSync(destPath)
  if (existed && !force) {
    log(`  skip (exists): ${destPath}`)
    return false
  }
  if (dryRun) {
    log(`  [dry-run] ${existed ? 'update' : 'create'}: ${destPath}`)
    return true
  }
  mkdirSync(path.dirname(destPath), { recursive: true })
  writeFileSync(destPath, content, 'utf8')
  if (executable) {
    chmodSync(destPath, 0o755)
  }
  log(`  ${existed ? 'updated' : 'created'}: ${destPath}`)
  return true
}

function mergeLinesFile(destPath, requiredLines, { headerComment = '', dryRun = false, log }) {
  const existed = existsSync(destPath)
  const existing = existed ? readFileSync(destPath, 'utf8') : ''
  const existingSet = new Set(existing.split(/\r?\n/).map((l) => l.trim()))
  const missing = requiredLines.filter((line) => !existingSet.has(line.trim()))
  if (missing.length === 0) {
    log(`  ok (up to date): ${destPath}`)
    return
  }
  if (dryRun) {
    log(`  [dry-run] append ${missing.length} line(s) to: ${destPath}`)
    return
  }
  const prefix = existing.length > 0 && !existing.endsWith('\n') ? '\n' : ''
  const block = `${headerComment ? `\n${headerComment}\n` : ''}${missing.join('\n')}\n`
  writeFileSync(destPath, `${existing}${prefix}${block}`, 'utf8')
  log(`  updated: ${destPath} (+${missing.length} entries)`)
}

function mergeEnvKey(destPath, key, value, { dryRun = false, log }) {
  const existed = existsSync(destPath)
  const existing = existed ? readFileSync(destPath, 'utf8') : ''
  const keyRe = new RegExp(`^${key}=`, 'm')
  if (keyRe.test(existing)) {
    log(`  ok (${key} already set): ${destPath}`)
    return
  }
  if (dryRun) {
    log(`  [dry-run] add ${key} to: ${destPath}`)
    return
  }
  const prefix = existing.length > 0 && !existing.endsWith('\n') ? '\n' : ''
  writeFileSync(destPath, `${existing}${prefix}${key}="${value}"\n`, 'utf8')
  log(`  updated: ${destPath} (+${key})`)
}

function mergePackageJson(targetDir, runner, packs, projectSlug, { dryRun = false, log }) {
  const pkgPath = path.join(targetDir, 'package.json')
  const existed = existsSync(pkgPath)
  if (!existed && !packs.includes('vite-ts')) return

  const pkg = existed
    ? JSON.parse(readFileSync(pkgPath, 'utf8'))
    : {
        name: projectSlug,
        version: '0.1.0',
        private: true,
        type: 'module',
        scripts: {},
      }
  pkg.scripts = pkg.scripts || {}

  const runPrefix = runner === 'bun' ? 'bun run' : runner === 'pnpm' ? 'pnpm run' : 'npm run'
  const baseScripts = {
    'doc-lint': 'node scripts/doc-lint.mjs',
    'brain:sync': 'node scripts/sync-notebook.mjs',
    'brain:pull': 'node scripts/sync-notebook.mjs --pull',
    'brain:init': 'node scripts/sync-notebook.mjs --init-vault',
  }

  let changed = !existed
  for (const [k, v] of Object.entries(baseScripts)) {
    if (!pkg.scripts[k]) {
      pkg.scripts[k] = v
      changed = true
    }
  }

  if (packs.includes('vite-ts')) {
    const packMeta = JSON.parse(readFileSync(path.join(TEMPLATE_ROOT, 'packs', 'vite-ts', 'pack.json'), 'utf8'))
    for (const [k, v] of Object.entries(packMeta.scripts)) {
      if (!pkg.scripts[k]) {
        let cmd = String(v).replaceAll('npm run', runPrefix)
        if (k === 'verify:all' && !pkg.scripts.build) {
          cmd = cmd.replace(/\s*&&\s*(?:npm|bun|pnpm)\s+run\s+build\b/, '')
        }
        pkg.scripts[k] = cmd
        changed = true
      }
    }
    if (!pkg.scripts.prepare) {
      pkg.scripts.prepare = 'husky || true'
      changed = true
    }
    if (!pkg['lint-staged']) {
      pkg['lint-staged'] = packMeta.lintStaged
      changed = true
    }
  } else {
    if (!pkg.scripts['verify:fast']) {
      pkg.scripts['verify:fast'] = `${runPrefix} doc-lint`
      changed = true
    }
    if (!pkg.scripts['verify:all']) {
      pkg.scripts['verify:all'] = `${runPrefix} verify:fast && ${runPrefix} brain:sync -- --dry-run`
      changed = true
    }
  }

  if (packs.includes('upstream-audit')) {
    if (!pkg.scripts['upstream:check']) {
      pkg.scripts['upstream:check'] = 'node scripts/check-upstream.mjs'
      changed = true
    }
    if (!pkg.scripts['upstream:mark']) {
      pkg.scripts['upstream:mark'] = 'node scripts/check-upstream.mjs --mark'
      changed = true
    }
  }

  if (!changed) {
    log(`  ok (scripts present): ${pkgPath}`)
    return
  }
  if (dryRun) {
    log(`  [dry-run] ${existed ? 'merge scripts into' : 'create'}: ${pkgPath}`)
    return
  }
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')
  log(`  ${existed ? 'updated' : 'created'}: ${pkgPath}`)
}

function copyPackDirectory(packName, targetDir, runner, { force, dryRun, log }) {
  const packRoot = path.join(TEMPLATE_ROOT, 'packs', packName)
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const srcPath = path.join(dir, entry.name)
      const rel = path.relative(packRoot, srcPath)
      if (rel === 'pack.json') continue
      if (entry.isDirectory()) {
        walk(srcPath)
      } else {
        let content = readFileSync(srcPath, 'utf8')
        const isHusky = rel.startsWith(`.husky${path.sep}`) || rel.startsWith('.husky/')
        if (isHusky && runner === 'bun') {
          content = content.replaceAll('npx ', 'bunx ')
        }
        const executable = isHusky || rel.endsWith('.mjs') || rel.endsWith('.sh')
        writeManagedFile(path.join(targetDir, rel), content, { force, executable, dryRun, log })
      }
    }
  }
  walk(packRoot)
}

function runUpgrade(opts, log) {
  log(`Upgrading supervision engine scripts in ${opts.target} -> v${TEMPLATE_VERSION}...`)
  const scripts = ['doc-lint.mjs', 'sync-notebook.mjs']
  for (const name of scripts) {
    const src = path.join(TEMPLATE_ROOT, 'core', 'scripts', name)
    const dest = path.join(opts.target, 'scripts', name)
    writeManagedFile(dest, readFileSync(src, 'utf8'), { force: true, executable: true, dryRun: opts.dryRun, log })
  }

  const configPath = path.join(opts.target, 'supervision.config.json')
  if (existsSync(configPath)) {
    const cfg = JSON.parse(readFileSync(configPath, 'utf8'))
    cfg.templateVersion = TEMPLATE_VERSION
    if (!opts.dryRun) {
      writeFileSync(configPath, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8')
    }
    log(`  ${opts.dryRun ? '[dry-run] bump' : 'updated'}: ${configPath} (templateVersion=${TEMPLATE_VERSION})`)
  }
  log('Upgrade complete. Project-owned AGENTS.md, rules, and docs were left untouched.')
}

function detectRcloneRemotes() {
  const res = spawnSync('rclone', ['listremotes'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  if (res.error || res.status !== 0) return []
  return res.stdout
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/:$/, ''))
    .filter(Boolean)
}

function detectSuggestedStack(targetDir) {
  if (existsSync(path.join(targetDir, 'package.json'))) return '1'
  if (
    existsSync(path.join(targetDir, 'pyproject.toml')) ||
    existsSync(path.join(targetDir, 'requirements.txt')) ||
    existsSync(path.join(targetDir, '__init__.py'))
  ) {
    return '2'
  }
  return '3'
}

async function runWizard(opts) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const ask = async (question, defaultValue = '') => {
    const suffix = defaultValue ? ` [${defaultValue}]` : ''
    const answer = (await rl.question(`${question}${suffix}: `)).trim()
    return answer || defaultValue
  }

  try {
    console.log(`\n✨ Welcome to supervision v${TEMPLATE_VERSION} — Guided Setup\n`)

    opts.name = await ask('1. Project name', opts.name || path.basename(opts.target))

    const defaultStack = detectSuggestedStack(opts.target)
    console.log('\n2. What kind of project is this?')
    console.log('   1) Web app (Vite / TypeScript / JS)')
    console.log('   2) Python / ComfyUI custom nodes')
    console.log('   3) Non-tech / Creative / Research / Other (zero extra tooling)')
    const stackChoice = await ask('   Choose 1, 2, or 3', defaultStack)
    const packs = new Set(opts.packs)
    if (stackChoice === '1') {
      packs.add('vite-ts')
      const installNow = (
        await ask('   Install Vite/TS guardrail packages (oxlint, prettier, husky, commitlint) now? (Y/n)', 'Y')
      ).toLowerCase()
      opts.installDeps = installNow !== 'n' && installNow !== 'no'
    } else if (stackChoice === '2') packs.add('python')

    console.log('\n3. What stage is this project in?')
    console.log('   1) Just starting out (seed — minimal docs, no fake architecture)')
    console.log('   2) Already in progress (active — includes architecture & plans)')
    const stageChoice = await ask('   Choose 1 or 2', opts.stage === 'active' ? '2' : '1')
    opts.stage = stageChoice === '2' ? 'active' : 'seed'

    const remotes = detectRcloneRemotes()
    console.log('\n4. How do you want to connect your Obsidian Project Brain?')
    console.log(`   1) Local Obsidian folder / Obsidian Sync (e.g. ~/Obsidian/${opts.name}-Brain)`)
    console.log(
      `   2) Remote / Self-hosted via rclone${remotes.length > 0 ? ` (detected: ${remotes.join(', ')})` : ''}`,
    )
    console.log('   3) Skip Obsidian for now (can connect anytime later)')
    const brainChoice = await ask('   Choose 1, 2, or 3', remotes.length > 0 ? '2' : '1')

    if (brainChoice === '1') {
      opts.brain = await ask('   Obsidian vault folder path', `~/Obsidian/${opts.name}-Brain`)
      const initNow = (await ask('   Create & initialize this Obsidian vault folder now? (Y/n)', 'Y')).toLowerCase()
      opts.initVault = initNow !== 'n' && initNow !== 'no'
    } else if (brainChoice === '2') {
      if (remotes.length === 0) {
        console.log('   Note: rclone has no remotes configured yet. Run `rclone config` once to add WebDAV/Drive/etc.')
      }
      const defaultRemote = remotes[0] || 'myremote'
      opts.brain = await ask('   rclone vault target', `${defaultRemote}:projects/${opts.name}-Brain`)
      const initNow = (await ask('   Initialize this remote vault now? (Y/n)', 'Y')).toLowerCase()
      opts.initVault = initNow !== 'n' && initNow !== 'no'
    }

    const useHermes = (
      await ask('\n5. Do you use Hermes as a research bot with this vault? (y/N)', 'N')
    ).toLowerCase()
    if (useHermes === 'y' || useHermes === 'yes') {
      packs.add('hermes')
    }

    opts.packs = [...packs]
    console.log('')
    return opts
  } finally {
    rl.close()
  }
}

async function main() {
  const rawArgs = process.argv.slice(2)
  const opts = parseArgs(rawArgs)
  if (opts.help) {
    printHelp()
    return
  }

  if (opts.wizard || (rawArgs.length === 0 && process.stdin.isTTY && process.stdout.isTTY)) {
    await runWizard(opts)
  }

  const log = (msg) => console.log(msg)

  if (opts.upgrade) {
    runUpgrade(opts, log)
    return
  }

  const runner = detectRunner(opts.target, opts.runner === 'auto' && opts.packs.includes('vite-ts') && !existsSync(path.join(opts.target, 'package.json')) ? 'npm' : opts.runner)
  const cmds = deriveCommands(runner, opts.packs)
  const slug = slugify(opts.name)
  const isHermes = opts.packs.includes('hermes')
  const vaultPathLabel = deriveVaultPathLabel(opts.brain, opts.hermesVault, opts.name, isHermes)
  const includeActiveFiles = opts.stage === 'active' || opts.stage === 'mature'

  const vars = {
    PROJECT_NAME: opts.name,
    PROJECT_SLUG: slug,
    PROJECT_SUMMARY: opts.summary,
    STAGE: opts.stage,
    VAULT_PATH_LABEL: vaultPathLabel,
    DOC_LINT_CMD: cmds.docLint,
    SYNC_CMD: cmds.sync,
    PULL_CMD: cmds.pull,
    VERIFY_FAST_CMD: cmds.verifyFast,
    VERIFY_ALL_CMD: cmds.verifyAll,
    ARCHITECTURE_INDEX_LINE: includeActiveFiles
      ? '- [ARCHITECTURE.md](./ARCHITECTURE.md) — Current-state topology, core components, and conventions.\n'
      : '',
    PLANS_INDEX_LINE: includeActiveFiles
      ? '- [plans/README.md](./plans/README.md) — Lifecycle for active multi-step plans (`docs/plans/` -> `docs/ROADMAP.md`).\n'
      : '',
  }

  log(`Installing supervision v${TEMPLATE_VERSION} into ${opts.target}`)
  log(`  project: ${opts.name} (${slug}) | stage: ${opts.stage} | runner: ${runner}`)
  if (opts.packs.length > 0) log(`  packs:   ${opts.packs.join(', ')}`)
  if (opts.brain) log(`  brain:   ${opts.brain}`)

  if (!opts.dryRun) {
    mkdirSync(opts.target, { recursive: true })
  }

  // 1. Engine scripts (always installed)
  for (const scriptName of ['doc-lint.mjs', 'sync-notebook.mjs']) {
    const src = path.join(TEMPLATE_ROOT, 'core', 'scripts', scriptName)
    const dest = path.join(opts.target, 'scripts', scriptName)
    writeManagedFile(dest, readFileSync(src, 'utf8'), { force: true, executable: true, dryRun: opts.dryRun, log })
  }

  // 2. Core templates (respecting progressive stage)
  const templateFiles = [
    'supervision.config.json',
    'AGENTS.md',
    'CLAUDE.md',
    '.agents/skills/verify-and-ship/SKILL.md',
    '.agents/skills/notebook-sync/SKILL.md',
    'docs/INDEX.md',
    'docs/ROADMAP.md',
    'docs/research/README.md',
  ]
  if (includeActiveFiles) {
    templateFiles.push('.agents/rules/architecture.md', 'docs/ARCHITECTURE.md', 'docs/plans/README.md')
  }

  for (const rel of templateFiles) {
    const src = path.join(TEMPLATE_ROOT, 'core', 'templates', rel)
    let content = interpolate(readFileSync(src, 'utf8'), vars)
    if (rel === 'supervision.config.json') {
      const parsed = JSON.parse(content)
      parsed.packs = [...opts.packs]
      parsed.brain.hermes = isHermes
      parsed.brain.registerParentIndex = isHermes
      content = `${JSON.stringify(parsed, null, 2)}\n`
    }
    writeManagedFile(path.join(opts.target, rel), content, { force: opts.force, dryRun: opts.dryRun, log })
  }

  // Ensure .agents/rules/ exists even at seed stage so docs/INDEX.md relative link resolves cleanly
  if (!opts.dryRun) {
    mkdirSync(path.join(opts.target, '.agents', 'rules'), { recursive: true })
  }

  // 3. Optional packs
  for (const packName of opts.packs) {
    if (packName === 'hermes') {
      log('Applying pack: hermes (enabled .hermes.md vault entrypoint & parent INDEX.md registry)')
      continue
    }
    log(`Applying pack: ${packName}`)
    copyPackDirectory(packName, opts.target, runner, { force: opts.force, dryRun: opts.dryRun, log })
  }

  // 4. Safe merges (.gitignore, .env.example, .env, package.json)
  mergeLinesFile(path.join(opts.target, '.gitignore'), ['.notebook-bundle/', '.env', '*:Zone.Identifier'], {
    headerComment: '# supervision',
    dryRun: opts.dryRun,
    log,
  })

  const exampleTarget = opts.brain || (isHermes ? `myremote:projects/${opts.name}-Brain` : `~/Obsidian/${opts.name}-Brain`)
  mergeEnvKey(path.join(opts.target, '.env.example'), 'SUPERVISION_BRAIN_TARGET', exampleTarget, {
    dryRun: opts.dryRun,
    log,
  })

  if (opts.brain) {
    mergeEnvKey(path.join(opts.target, '.env'), 'SUPERVISION_BRAIN_TARGET', opts.brain, {
      dryRun: opts.dryRun,
      log,
    })
  }

  mergePackageJson(opts.target, runner, opts.packs, slug, { dryRun: opts.dryRun, log })

  // 5. Optional vault initialization
  if (opts.initVault && !opts.dryRun) {
    log('\nInitializing Obsidian Project Brain vault...')
    const initArgs = ['scripts/sync-notebook.mjs', '--init-vault']
    if (opts.brain) initArgs.push('--target', opts.brain)
    const res = spawnSync(process.execPath, initArgs, { cwd: opts.target, stdio: 'inherit' })
    if (res.status !== 0) {
      process.exitCode = res.status ?? 1
    }
  }

  // 5b. Optional devDependencies install for vite-ts pack
  if (opts.installDeps && opts.packs.includes('vite-ts') && !opts.dryRun) {
    const devPkgs = ['oxlint', 'prettier', 'husky', 'lint-staged', '@commitlint/cli', '@commitlint/config-conventional']
    const useBun = runner === 'bun'
    const cmdBin = useBun ? 'bun' : runner === 'pnpm' ? 'pnpm' : 'npm'
    const cmdArgs = useBun ? ['add', '-d', ...devPkgs] : runner === 'pnpm' ? ['add', '-D', ...devPkgs] : ['install', '-D', ...devPkgs]
    log(`\nInstalling vite-ts guardrail packages via ${cmdBin}...`)
    const inst = spawnSync(cmdBin, cmdArgs, { cwd: opts.target, stdio: 'inherit' })
    if (inst.status !== 0) {
      log(`Warning: package install exited with ${inst.status ?? 1}. You can re-run it manually anytime.`)
    }
  }

  log('\nDone! Next steps:')
  log(`  1. Tailor AGENTS.md and docs/ROADMAP.md for ${opts.name}`)
  log(`  2. Verify: ${cmds.docLint}`)
  log(`  3. Preview Project Brain bundle: ${cmds.sync} --dry-run`)
  if (opts.packs.includes('vite-ts') && !opts.installDeps) {
    const devInstall =
      runner === 'bun'
        ? 'bun add -d oxlint prettier husky lint-staged @commitlint/cli @commitlint/config-conventional'
        : 'npm install -D oxlint prettier husky lint-staged @commitlint/cli @commitlint/config-conventional'
    log(`  4. (vite-ts pack) Install dev guardrails when ready:\n     ${devInstall}`)
  }
}

main()
