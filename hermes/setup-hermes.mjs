#!/usr/bin/env node
// hermes/setup-hermes.mjs — Plug-and-play one-time Hermes multi-vault setup helper
//
// Automates wiring a shared vault root for unlimited per-project Obsidian vaults:
//   1. Creates <vaultRoot>/projects/
//   2. Writes <vaultRoot>/projects/.hermes.md (so Hermes discovers & creates vaults automatically)
//   3. Writes/updates <vaultRoot>/projects/INDEX.md (auto-detecting existing *-Brain vaults)
//   4. Adds a 1-line discovery pointer to <personalVault>/.hermes.md (if found)
//   5. Checks HERMES_WRITE_SAFE_ROOT in a Hermes docker-compose / Coolify YAML file
//      (and patches it safely with a .bak backup when --apply is passed)
//   6. Checks whether rclone is installed and has a remote configured
//
// Zero external dependencies; portable node:* imports only.

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

function printHelp() {
  console.log(
    [
      'Usage: node hermes/setup-hermes.mjs [options]',
      '',
      'Options:',
      '  --vault-root <dir>      Host path mounted as /vault in Hermes (auto-detects ~/vault)',
      '  --personal-vault <dir>  Personal vault subfolder name inside vault-root (auto-detects)',
      '  --compose <file>        Hermes compose YAML to check/update HERMES_WRITE_SAFE_ROOT',
      '  --remote <name>         rclone remote name pointing to vault-root (auto-detects)',
      '  --apply                 Apply changes (default is preview / --dry-run)',
      '  --force                 Overwrite existing projects/.hermes.md when applying',
      '  --dry-run               Preview all planned actions without writing files (default)',
      '  -h, --help              Show this help message',
    ].join('\n'),
  )
}

function parseArgs(argv) {
  const opts = {
    vaultRoot: '',
    personalVault: '',
    compose: '',
    remote: '',
    apply: false,
    force: false,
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
    else if (arg === '--apply') opts.apply = true
    else if (arg === '--force') opts.force = true
    else if (arg === '--dry-run') opts.apply = false
    else if (arg === '--vault-root') {
      opts.vaultRoot = path.resolve(next(i, arg))
      i += 1
    } else if (arg.startsWith('--vault-root=')) {
      opts.vaultRoot = path.resolve(arg.slice('--vault-root='.length))
    } else if (arg === '--personal-vault') {
      opts.personalVault = next(i, arg)
      i += 1
    } else if (arg.startsWith('--personal-vault=')) {
      opts.personalVault = arg.slice('--personal-vault='.length)
    } else if (arg === '--compose') {
      opts.compose = path.resolve(next(i, arg))
      i += 1
    } else if (arg.startsWith('--compose=')) {
      opts.compose = path.resolve(arg.slice('--compose='.length))
    } else if (arg === '--remote') {
      opts.remote = next(i, arg).replace(/:$/, '')
      i += 1
    } else if (arg.startsWith('--remote=')) {
      opts.remote = arg.slice('--remote='.length).replace(/:$/, '')
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return opts
}

function detectVaultRoot(explicit) {
  if (explicit) return explicit
  const candidates = [path.join(homedir(), 'vault'), '/vault']
  for (const dir of candidates) {
    if (existsSync(dir)) return dir
  }
  return path.join(homedir(), 'vault')
}

function detectComposeFile(explicit) {
  if (explicit) return explicit
  const home = homedir()
  const candidates = [
    path.join(home, 'coolify-hermes.yml'),
    path.join(home, 'docker-compose.hermes.yml'),
    path.join(home, 'hermes', 'docker-compose.yml'),
  ]
  for (const file of candidates) {
    if (existsSync(file)) return file
  }
  return ''
}

function detectRcloneRemote(explicit) {
  if (explicit) return explicit
  const res = spawnSync('rclone', ['listremotes'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  if (res.error || res.status !== 0) return ''
  const first = res.stdout
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/:$/, ''))
    .find(Boolean)
  return first || ''
}

function detectVaultLayout(vaultRoot, explicitPersonal) {
  const legacyBrains = []
  let personalVault = explicitPersonal

  if (existsSync(vaultRoot)) {
    for (const entry of readdirSync(vaultRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'projects') continue
      if (/(?:project-)?brain$/i.test(entry.name)) {
        legacyBrains.push(entry.name)
      } else if (!personalVault && existsSync(path.join(vaultRoot, entry.name, '.hermes.md'))) {
        personalVault = entry.name
      }
    }
  }

  return { personalVault, legacyBrains }
}

function buildProjectsHermesMd(remoteName) {
  const remotePrefix = remoteName ? `${remoteName}:projects/` : '<your-remote>:projects/'
  return `# Project Brains Root (\`/vault/projects\`)

## Discovery
- \`/vault/projects/INDEX.md\` lists every active per-project Obsidian vault.
- Always check \`/vault/projects/INDEX.md\` first when the user mentions a project or asks to save a proposal.
- Before answering questions or saving notes for a project, read that vault's \`BRAIN_RULES.md\` (or \`.hermes.md\`) and its \`01..05.md\` reference files.
- Treat \`01..05.md\`, \`BRAIN_RULES.md\`, and \`.hermes.md\` as **strictly read-only** — they are synced from each project's repository.

## Creating a New Project Brain Vault on Command
When the user asks to **"create a new Project Brain for <Name>"**:
1. Create \`/vault/projects/<Name>-Brain/{inbox,inbox/processed,notes}\`.
2. Create starter files (without overwriting existing files):
   - \`BRAIN_RULES.md\` and \`.hermes.md\` (vault boundary, read-only \`01..05.md\`, notes in \`notes/\`, proposals in \`inbox/<kebab-case-topic>.md\` with \`status: proposed\`).
   - \`Proposals.base\` (Obsidian Bases Pending Inbox vs. Processed views).
   - \`notes/Proposal Template.md\` (Templater proposal template).
   - \`HOME.md\` (dashboard linking \`01..05.md\`, \`BRAIN_RULES\`, \`Proposals.base\`).
3. Add a row to \`/vault/projects/INDEX.md\` with status \`idea-only\`.
4. Reply with:
   - Vault path: \`/vault/projects/<Name>-Brain\`
   - Sync target for \`supervision\`: \`${remotePrefix}<Name>-Brain\`
   - Obsidian WebDAV subfolder: \`projects/<Name>-Brain\`
`
}

function buildInitialIndex(remoteName, legacyBrains, existingContent) {
  const header = [
    '# Project Brains Index',
    '',
    'Registry of dedicated per-project Obsidian vaults managed by `supervision`.',
    '',
    '| Project | Vault Folder | Sync Target | Status |',
    '| --- | --- | --- | --- |',
  ].join('\n')

  let content = existingContent ? existingContent.trimEnd() : header
  for (const name of legacyBrains) {
    if (content.includes(`/${name}`) || content.includes(`\`${name}/\` `)) continue
    const display = name.replace(/-(?:Project-)?Brain$/i, '')
    const target = remoteName ? `${remoteName}:${name}` : `/vault/${name}`
    content += `\n| **${display}** | \`../${name}/\` | \`${target}\` | active (legacy root) |`
  }
  return `${content}\n`
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    printHelp()
    return
  }

  const mode = opts.apply ? 'APPLY' : 'PREVIEW (pass --apply to write changes)'
  const vaultRoot = detectVaultRoot(opts.vaultRoot)
  const composeFile = detectComposeFile(opts.compose)
  const remoteName = detectRcloneRemote(opts.remote)
  const { personalVault, legacyBrains } = detectVaultLayout(vaultRoot, opts.personalVault)

  console.log(`=== supervision Hermes Setup [${mode}] ===`)
  console.log(`  Vault root:     ${vaultRoot}`)
  console.log(`  Personal vault: ${personalVault || '(none detected)'}`)
  console.log(`  Legacy brains:  ${legacyBrains.length > 0 ? legacyBrains.join(', ') : '(none)'}`)
  console.log(`  Compose file:   ${composeFile || '(none detected)'}`)
  console.log(`  rclone remote:  ${remoteName ? `${remoteName}:` : '(not configured)'}\n`)

  const projectsDir = path.join(vaultRoot, 'projects')
  const projectsHermesMd = path.join(projectsDir, '.hermes.md')
  const projectsIndexMd = path.join(projectsDir, 'INDEX.md')

  // 1. /vault/projects/ + .hermes.md + INDEX.md
  if (opts.apply) {
    mkdirSync(projectsDir, { recursive: true })
    if (!existsSync(projectsHermesMd) || opts.force) {
      writeFileSync(projectsHermesMd, buildProjectsHermesMd(remoteName), 'utf8')
      console.log(`✔ Wrote: ${projectsHermesMd}`)
    } else {
      console.log(`✔ Exists (preserved): ${projectsHermesMd} (pass --force to overwrite)`)
    }
    const existingIdx = existsSync(projectsIndexMd) ? readFileSync(projectsIndexMd, 'utf8') : null
    writeFileSync(projectsIndexMd, buildInitialIndex(remoteName, legacyBrains, existingIdx), 'utf8')
    console.log(`✔ Ready: ${projectsDir}`)
    console.log(`✔ Wrote: ${projectsIndexMd}`)
  } else {
    console.log(`[plan] Ensure directory: ${projectsDir}`)
    console.log(
      existsSync(projectsHermesMd) && !opts.force
        ? `[plan] Preserve existing: ${projectsHermesMd}`
        : `[plan] Write: ${projectsHermesMd}`,
    )
    console.log(`[plan] Write/update: ${projectsIndexMd}`)
  }

  // 2. Personal vault .hermes.md pointer
  if (personalVault) {
    const personalRulePath = path.join(vaultRoot, personalVault, '.hermes.md')
    if (existsSync(personalRulePath)) {
      const current = readFileSync(personalRulePath, 'utf8')
      const pointerLine =
        '- Dedicated Project Brains live under `/vault/projects/` — check `/vault/projects/INDEX.md` and `/vault/projects/.hermes.md` before creating or saving project notes.'
      if (current.includes('/vault/projects/INDEX.md')) {
        console.log(`✔ Up to date: ${personalRulePath}`)
      } else if (opts.apply) {
        const updated = `${current.trimEnd()}\n${pointerLine}\n`
        writeFileSync(personalRulePath, updated, 'utf8')
        console.log(`✔ Updated: ${personalRulePath} (added /vault/projects/INDEX.md pointer)`)
      } else {
        console.log(`[plan] Append /vault/projects/INDEX.md pointer to: ${personalRulePath}`)
      }
    }
  }

  // 3. Check / patch HERMES_WRITE_SAFE_ROOT in compose file (supports KEY=VAL, KEY="VAL", and KEY: VAL)
  let needsContainerRestart = false
  if (composeFile && existsSync(composeFile)) {
    const yaml = readFileSync(composeFile, 'utf8')
    const match = /(HERMES_WRITE_SAFE_ROOT)(\s*[:=]\s*)(['"]?)([^\r\n'"]+)(\3)/.exec(yaml)
    if (!match) {
      console.log(`ℹ No HERMES_WRITE_SAFE_ROOT found in ${composeFile}.`)
    } else {
      const [fullMatch, key, sep, quote, rawVal] = match
      const cleanVal = rawVal.trim()
      if (cleanVal.split(':').includes('/vault/projects')) {
        console.log(`✔ HERMES_WRITE_SAFE_ROOT already allows /vault/projects in ${composeFile}`)
      } else {
        const updatedLine = `${key}${sep}${quote}${cleanVal}:/vault/projects${quote}`
        needsContainerRestart = true
        if (opts.apply) {
          copyFileSync(composeFile, `${composeFile}.bak`)
          const patched = yaml.replace(fullMatch, updatedLine)
          writeFileSync(composeFile, patched, 'utf8')
          console.log(`✔ Patched ${composeFile} (backup saved to ${composeFile}.bak)`)
          console.log(`  New value: ${updatedLine}`)
        } else {
          console.log(`[plan] Patch HERMES_WRITE_SAFE_ROOT in ${composeFile}:`)
          console.log(`  - ${fullMatch}`)
          console.log(`  + ${updatedLine}`)
        }
      }
    }
  } else {
    console.log('ℹ If Hermes uses HERMES_WRITE_SAFE_ROOT, append `:/vault/projects` in your Docker/Coolify env.')
  }

  // 4. Final friendly checklist
  console.log('')
  if (!opts.apply) {
    console.log('Nothing was modified yet. Run again with `--apply` to apply these changes.')
  } else if (needsContainerRestart) {
    console.log(
      'Next (one-time): redeploy/restart Hermes so it picks up HERMES_WRITE_SAFE_ROOT.\n' +
        '  Note for Coolify users: if Coolify stores compose YAML in its web UI, also append `:/vault/projects` there before clicking Redeploy.',
    )
  } else {
    console.log('All set! Hermes is ready to discover and create Project Brains under /vault/projects/.')
  }
}

main()
