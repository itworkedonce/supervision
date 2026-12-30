#!/usr/bin/env node
// bin/archive.mjs — Selective, safety-first archive / retire command for `supervision` projects.
//
// Lets you choose WHICH of the 4 places to archive (never forces all 4):
//   1. Hermes projects.db     (default: archived = 1 | with --delete: remove row)
//   2. <parent>/INDEX.md      (default: status = archived | with --delete: remove row)
//   3. Obsidian vault         (default: move to _archived/<VaultName> | with --delete: remove vault)
//   4. Local repo folder      (off by default; ALWAYS requires --confirm "<ProjectName>")
//
// Safety rules:
//   - Any --delete action or any --repo action requires exact --confirm "<ProjectName>" (or typing it interactively).
//   - Refuses to touch /, $HOME, or a directory without supervision.config.json.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const TEMPLATE_ROOT = path.resolve(path.dirname(__filename), '..')

function printHelp() {
  console.log(
    [
      'Usage: supervision archive [options]',
      '',
      'Selectively archive (or permanently delete) a supervision project across Hermes, INDEX.md, Obsidian vault, and/or repo.',
      'Defaults to safe NON-DESTRUCTIVE archiving. In an interactive terminal with no action flags, asks for each step.',
      '',
      'Action Selectors (pick any combination):',
      '  --hermes              Archive project in Hermes projects.db (archived=1; or delete with --delete)',
      '  --index               Mark project archived in <parent>/INDEX.md (or remove row with --delete)',
      '  --vault               Move Obsidian vault into _archived/<VaultName> (or delete with --delete)',
      '  --repo                Also archive/delete the local repository folder (requires --confirm)',
      '  --all-safe            Shortcut for --hermes --index --vault (never touches the local repo)',
      '',
      'Safety & Mode Options:',
      '  --target <dir>        Target repository directory (default: current working directory)',
      '  --delete              Permanently delete selected targets instead of archiving (requires --confirm)',
      '  --confirm <name>      Must exactly match projectName for --delete or --repo actions',
      '  --dry-run             Preview planned actions without modifying anything',
      '  -h, --help            Show this help message',
    ].join('\n'),
  )
}

function parseArgs(argv) {
  const opts = {
    target: process.cwd(),
    hermes: false,
    index: false,
    vault: false,
    repo: false,
    deleteMode: false,
    confirm: '',
    dryRun: false,
    help: false,
  }
  const next = (i, flag) => {
    const val = argv[i + 1]
    if (!val || val.startsWith('-')) throw new Error(`Missing value for ${flag}`)
    return val
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') opts.help = true
    else if (arg === '--hermes') opts.hermes = true
    else if (arg === '--index') opts.index = true
    else if (arg === '--vault') opts.vault = true
    else if (arg === '--repo') opts.repo = true
    else if (arg === '--all-safe') {
      opts.hermes = true
      opts.index = true
      opts.vault = true
    } else if (arg === '--delete') opts.deleteMode = true
    else if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--target') {
      opts.target = path.resolve(next(i, arg))
      i += 1
    } else if (arg.startsWith('--target=')) {
      opts.target = path.resolve(arg.slice('--target='.length))
    } else if (arg === '--confirm') {
      opts.confirm = next(i, arg)
      i += 1
    } else if (arg.startsWith('--confirm=')) {
      opts.confirm = arg.slice('--confirm='.length)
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

function isDangerousPath(targetPath) {
  const resolved = path.resolve(targetPath)
  const home = path.resolve(homedir())
  return resolved === '/' || resolved === home || resolved === TEMPLATE_ROOT
}

function archiveHermes(slug, deleteMode, dryRun) {
  const pyScript = deleteMode
    ? [
        'import sqlite3, sys',
        'db, slug = sys.argv[1:3]',
        'c = sqlite3.connect(db)',
        'cur = c.cursor()',
        'cur.execute("DELETE FROM project_folders WHERE project_id IN (SELECT id FROM projects WHERE slug=?)", (slug,))',
        'cur.execute("DELETE FROM projects WHERE slug=?", (slug,))',
        'c.commit()',
        'print(f"deleted:{cur.rowcount}")',
      ].join('\n')
    : [
        'import sqlite3, sys',
        'db, slug = sys.argv[1:3]',
        'c = sqlite3.connect(db)',
        'cur = c.cursor()',
        'cur.execute("UPDATE projects SET archived = 1 WHERE slug = ?", (slug,))',
        'c.commit()',
        'print(f"archived:{cur.rowcount}")',
      ].join('\n')

  if (dryRun) {
    console.log(`  [dry-run] Hermes projects.db: would ${deleteMode ? 'DELETE' : 'set archived=1 for'} slug="${slug}"`)
    return
  }

  const ps = spawnSync('docker', ['ps', '--format', '{{.Names}}\t{{.Image}}'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  if (!ps.error && ps.status === 0) {
    const line = ps.stdout.split(/\r?\n/).find((l) => /hermes-agent/i.test(l) || /^hermes/i.test(l.split('\t')[0] || ''))
    if (line) {
      const container = line.split('\t')[0].trim()
      const res = spawnSync('docker', ['exec', '-u', 'hermes', container, 'python3', '-c', pyScript, '/opt/data/projects.db', slug], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      if (res.status === 0) {
        console.log(`  ✔ Hermes (${container}): ${res.stdout.trim()}`)
        return
      }
    }
  }

  const localDbs = [
    process.env.SUPERVISION_HERMES_PROJECTS_DB,
    process.env.HERMES_HOME ? path.join(process.env.HERMES_HOME, 'projects.db') : null,
    path.join(homedir(), '.hermes', 'projects.db'),
  ].filter(Boolean)

  for (const dbPath of localDbs) {
    if (!existsSync(dbPath)) continue
    const res = spawnSync('python3', ['-c', pyScript, dbPath, slug], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    if (res.status === 0) {
      console.log(`  ✔ Hermes (${dbPath}): ${res.stdout.trim()}`)
      return
    }
  }

  console.log('  ℹ Hermes: skipped (no local Hermes container or projects.db detected)')
}

function updateIndexForArchive(transport, deleteMode, dryRun) {
  if (!transport) {
    console.log('  ℹ INDEX.md: skipped (no Obsidian target configured)')
    return
  }
  const today = new Date().toISOString().slice(0, 10)

  const transform = (content, vaultName) => {
    const lines = content.split(/\r?\n/)
    const marker = `\`${vaultName}/\``
    if (deleteMode) {
      return `${lines.filter((l) => !l.includes(marker)).join('\n').trimEnd()}\n`
    }
    const updated = lines.map((l) => {
      if (!l.includes(marker)) return l
      const cols = l.split('|')
      if (cols.length >= 5) {
        cols[4] = ` archived (${today}) `
        return cols.join('|')
      }
      return l
    })
    return `${updated.join('\n').trimEnd()}\n`
  }

  if (transport.kind === 'local') {
    const parentDir = path.dirname(transport.path)
    const vaultName = path.basename(transport.path)
    const indexPath = path.join(parentDir, 'INDEX.md')
    if (!existsSync(indexPath)) {
      console.log(`  ℹ INDEX.md: not found at ${indexPath}`)
      return
    }
    if (dryRun) {
      console.log(`  [dry-run] INDEX.md (${indexPath}): would ${deleteMode ? 'remove row' : 'mark archived'} for ${vaultName}`)
      return
    }
    const next = transform(readFileSync(indexPath, 'utf8'), vaultName)
    writeFileSync(indexPath, next, 'utf8')
    console.log(`  ✔ INDEX.md updated: ${indexPath}`)
    return
  }

  const colonIdx = transport.remote.indexOf(':')
  const remotePrefix = transport.remote.slice(0, colonIdx + 1)
  const remotePath = transport.remote.slice(colonIdx + 1).replace(/^\/+|\/+$/g, '')
  const slashIdx = remotePath.lastIndexOf('/')
  if (slashIdx <= 0) return
  const parentRemote = `${remotePrefix}${remotePath.slice(0, slashIdx)}`
  const vaultName = remotePath.slice(slashIdx + 1)
  const remoteIndex = `${parentRemote}/INDEX.md`

  if (dryRun) {
    console.log(`  [dry-run] INDEX.md (${remoteIndex}): would ${deleteMode ? 'remove row' : 'mark archived'} for ${vaultName}`)
    return
  }

  const cat = spawnSync('rclone', ['cat', remoteIndex], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  if (cat.status !== 0) {
    console.log(`  ℹ INDEX.md: not found at ${remoteIndex}`)
    return
  }
  const next = transform(cat.stdout, vaultName)
  const tmpDir = mkdtempSync(path.join(tmpdir(), 'supervision-arch-idx-'))
  try {
    const tmpFile = path.join(tmpDir, 'INDEX.md')
    writeFileSync(tmpFile, next, 'utf8')
    const up = spawnSync('rclone', ['copyto', tmpFile, remoteIndex], { stdio: 'ignore' })
    if (up.status === 0) console.log(`  ✔ INDEX.md updated: ${remoteIndex}`)
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

function archiveVault(transport, deleteMode, dryRun) {
  if (!transport) {
    console.log('  ℹ Obsidian vault: skipped (no target configured)')
    return
  }

  if (transport.kind === 'local') {
    if (!existsSync(transport.path)) {
      console.log(`  ℹ Obsidian vault: not found at ${transport.path}`)
      return
    }
    if (deleteMode) {
      if (dryRun) {
        console.log(`  [dry-run] Obsidian vault: would DELETE ${transport.path}`)
        return
      }
      rmSync(transport.path, { recursive: true, force: true })
      console.log(`  ✔ Deleted local Obsidian vault: ${transport.path}`)
      return
    }
    const parentDir = path.dirname(transport.path)
    const vaultName = path.basename(transport.path)
    const archiveDir = path.join(parentDir, '_archived')
    let dest = path.join(archiveDir, vaultName)
    if (existsSync(dest)) dest = path.join(archiveDir, `${vaultName}-${Date.now()}`)
    if (dryRun) {
      console.log(`  [dry-run] Obsidian vault: would move ${transport.path} -> ${dest}`)
      return
    }
    mkdirSync(archiveDir, { recursive: true })
    renameSync(transport.path, dest)
    console.log(`  ✔ Archived local Obsidian vault: ${dest}`)
    return
  }

  const colonIdx = transport.remote.indexOf(':')
  const remotePrefix = transport.remote.slice(0, colonIdx + 1)
  const remotePath = transport.remote.slice(colonIdx + 1).replace(/^\/+|\/+$/g, '')
  const slashIdx = remotePath.lastIndexOf('/')
  const parentRemote = slashIdx > 0 ? `${remotePrefix}${remotePath.slice(0, slashIdx)}` : remotePrefix
  const vaultName = slashIdx > 0 ? remotePath.slice(slashIdx + 1) : remotePath

  if (deleteMode) {
    if (dryRun) {
      console.log(`  [dry-run] Remote vault: would PURGE ${transport.remote}`)
      return
    }
    const res = spawnSync('rclone', ['purge', transport.remote], { stdio: 'inherit' })
    if (res.status === 0) console.log(`  ✔ Deleted remote vault: ${transport.remote}`)
    else process.exitCode = res.status ?? 1
    return
  }

  const destRemote = `${parentRemote}/_archived/${vaultName}`
  if (dryRun) {
    console.log(`  [dry-run] Remote vault: would move ${transport.remote} -> ${destRemote}`)
    return
  }
  spawnSync('rclone', ['mkdir', `${parentRemote}/_archived`], { stdio: 'ignore' })
  const mv = spawnSync('rclone', ['moveto', transport.remote, destRemote], { stdio: 'inherit' })
  if (mv.status === 0) console.log(`  ✔ Archived remote vault: ${destRemote}`)
  else process.exitCode = mv.status ?? 1
}

function archiveRepo(repoRoot, deleteMode, dryRun) {
  if (deleteMode) {
    if (dryRun) {
      console.log(`  [dry-run] Local repo: would DELETE ${repoRoot}`)
      return
    }
    rmSync(repoRoot, { recursive: true, force: true })
    console.log(`  ✔ Deleted local repo: ${repoRoot}`)
    return
  }
  const parentDir = path.dirname(repoRoot)
  const repoName = path.basename(repoRoot)
  const archiveDir = path.join(parentDir, '_archived')
  let dest = path.join(archiveDir, repoName)
  if (existsSync(dest)) dest = path.join(archiveDir, `${repoName}-${Date.now()}`)
  if (dryRun) {
    console.log(`  [dry-run] Local repo: would move ${repoRoot} -> ${dest}`)
    return
  }
  mkdirSync(archiveDir, { recursive: true })
  renameSync(repoRoot, dest)
  console.log(`  ✔ Archived local repo: ${dest}`)
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    printHelp()
    return
  }

  const root = opts.target
  if (isDangerousPath(root)) {
    console.error(`Refusing to operate on protected path: ${root}`)
    process.exit(1)
  }

  const configPath = path.join(root, 'supervision.config.json')
  if (!existsSync(configPath)) {
    console.error(`supervision archive: supervision.config.json not found in ${root}. Refusing to touch an unmanaged folder.`)
    process.exit(1)
  }

  const config = JSON.parse(readFileSync(configPath, 'utf8'))
  const projectName = config.projectName || path.basename(root)
  const slug = config.slug || path.basename(root)
  const envMap = loadDotEnvMap(root)
  const envVar = config.brain?.envVar || 'SUPERVISION_BRAIN_TARGET'
  const rawTarget = process.env[envVar]?.trim() || envMap[envVar]?.trim() || config.brain?.target?.trim() || ''
  const transport = detectTransport(rawTarget, root)

  const anySelected = opts.hermes || opts.index || opts.vault || opts.repo

  if (!anySelected) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      console.error('No action selected. Pass one or more of: --hermes, --index, --vault, --repo, --all-safe (or run interactively in a TTY).')
      process.exit(1)
    }

    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const ask = async (q, def = 'N') => (await rl.question(`${q} [${def}]: `)).trim() || def
    try {
      console.log(`\n📦 supervision archive — "${projectName}" (${root})\n`)
      console.log('Select which actions to perform (defaults to safe non-destructive archiving):')
      opts.hermes = /^(y|yes)$/i.test(await ask('  1. Archive in Hermes dashboard (projects.db)?', 'N'))
      opts.index = /^(y|yes)$/i.test(await ask('  2. Mark archived in parent INDEX.md?', 'N'))
      opts.vault = /^(y|yes)$/i.test(await ask(`  3. Move Obsidian vault (${rawTarget || 'none'}) to _archived/?`, 'N'))
      opts.repo = /^(y|yes)$/i.test(await ask(`  4. Move local repo folder (${root}) to _archived/?`, 'N'))

      if (!(opts.hermes || opts.index || opts.vault || opts.repo)) {
        console.log('\nNothing selected. Cancelled.')
        return
      }

      if (opts.deleteMode || opts.repo) {
        opts.confirm = (await rl.question(`\nSafety check — type the exact project name "${projectName}" to proceed: `)).trim()
      }
    } finally {
      rl.close()
    }
  }

  // Enforce explicit name confirmation for ANY destructive delete or local repo action (unless --dry-run)
  if ((opts.deleteMode || opts.repo) && !opts.dryRun) {
    if (opts.confirm !== projectName) {
      console.error(
        `Safety check failed: ${opts.deleteMode ? '--delete' : '--repo'} requires --confirm "${projectName}" (exact match). Nothing was modified.`,
      )
      process.exit(1)
    }
  }

  console.log(`\n=== supervision archive: "${projectName}" (${opts.deleteMode ? 'DELETE' : 'ARCHIVE'}${opts.dryRun ? ' · DRY-RUN' : ''}) ===`)
  if (opts.hermes) archiveHermes(slug, opts.deleteMode, opts.dryRun)
  if (opts.index) updateIndexForArchive(transport, opts.deleteMode, opts.dryRun)
  if (opts.vault) archiveVault(transport, opts.deleteMode, opts.dryRun)
  if (opts.repo) archiveRepo(root, opts.deleteMode, opts.dryRun)
  console.log('\nDone.')
}

main()
