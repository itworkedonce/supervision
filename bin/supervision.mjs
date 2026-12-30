#!/usr/bin/env node
// bin/supervision.mjs — Unified zero-dependency CLI for `supervision`
// Works via `bunx github:itworkedonce/supervision <cmd>`, `npx ...`, or `node bin/supervision.mjs <cmd>`.

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const BIN_DIR = path.dirname(__filename)
const TEMPLATE_ROOT = path.resolve(BIN_DIR, '..')
const PKG = JSON.parse(readFileSync(path.join(TEMPLATE_ROOT, 'package.json'), 'utf8'))

function printHelp() {
  console.log(
    [
      `supervision v${PKG.version} — Progressive AI Workflow & Obsidian Project Brain CLI`,
      '',
      'Usage: supervision <command> [options]',
      '',
      'Commands:',
      '  init [options]         Install supervision into a project (guided wizard if no flags)',
      '  doctor [--fix]         Audit repo, Obsidian vault & Hermes health; --fix repairs safe issues',
      '  promote [--to active]  Promote project stage (seed -> active -> mature) & scaffold docs',
      '  archive [options]      Selectively archive/retire Hermes, INDEX.md, Obsidian vault, or repo',
      '  upgrade [options]      Refresh managed engine scripts without touching your docs/rules',
      '  sync [options]         Compile and sync Project Brain bundles (01..05.md) to Obsidian',
      '  pull [options]         Pull proposals from Obsidian inbox/ into docs/research/',
      '  lint [options]         Run doc-lint on the current project',
      '  hermes-setup [opts]    One-time plug-and-play Hermes multi-vault server setup',
      '',
      'Examples:',
      '  supervision init --wizard',
      '  supervision doctor',
      '  supervision doctor --fix',
      '  supervision promote --to active',
      '  supervision upgrade',
      '',
      'Run `supervision <command> --help` for command-specific flags.',
    ].join('\n'),
  )
}

function runScript(scriptPath, args, cwd = process.cwd()) {
  const res = spawnSync(process.execPath, [scriptPath, ...args], { cwd, stdio: 'inherit' })
  if (res.error) {
    console.error(`supervision: failed to execute ${scriptPath}: ${res.error.message}`)
    process.exit(1)
  }
  process.exit(res.status ?? 0)
}

function resolveTargetArg(args) {
  let targetDir = process.cwd()
  const rest = []
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === '--target' && args[i + 1]) {
      targetDir = path.resolve(args[i + 1])
      i += 1
    } else if (arg.startsWith('--target=')) {
      targetDir = path.resolve(arg.slice('--target='.length))
    } else {
      rest.push(arg)
    }
  }
  return { targetDir, rest }
}

function main() {
  const argv = process.argv.slice(2)
  const cmd = argv[0]
  const rest = argv.slice(1)

  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    printHelp()
    return
  }

  if (cmd === '-v' || cmd === '--version' || cmd === 'version') {
    console.log(`supervision v${PKG.version}`)
    return
  }

  switch (cmd) {
    case 'init':
    case 'install':
      runScript(path.join(BIN_DIR, 'install.mjs'), rest)
      return

    case 'upgrade':
      runScript(path.join(BIN_DIR, 'install.mjs'), ['--upgrade', ...rest])
      return

    case 'doctor':
    case 'check':
      runScript(path.join(BIN_DIR, 'doctor.mjs'), rest)
      return

    case 'promote':
      runScript(path.join(BIN_DIR, 'promote.mjs'), rest)
      return

    case 'archive':
    case 'retire':
      runScript(path.join(BIN_DIR, 'archive.mjs'), rest)
      return

    case 'hermes-setup':
    case 'setup-hermes':
      runScript(path.join(TEMPLATE_ROOT, 'hermes', 'setup-hermes.mjs'), rest)
      return

    case 'sync': {
      const { targetDir, rest: passArgs } = resolveTargetArg(rest)
      const localScript = path.join(targetDir, 'scripts', 'sync-notebook.mjs')
      if (!existsSync(localScript)) {
        console.error(`supervision sync: scripts/sync-notebook.mjs not found in ${targetDir}. Run \`supervision init\` first.`)
        process.exit(1)
      }
      runScript(localScript, passArgs, targetDir)
      return
    }

    case 'pull': {
      const { targetDir, rest: passArgs } = resolveTargetArg(rest)
      const localScript = path.join(targetDir, 'scripts', 'sync-notebook.mjs')
      if (!existsSync(localScript)) {
        console.error(`supervision pull: scripts/sync-notebook.mjs not found in ${targetDir}. Run \`supervision init\` first.`)
        process.exit(1)
      }
      runScript(localScript, ['--pull', ...passArgs], targetDir)
      return
    }

    case 'lint': {
      const { targetDir, rest: passArgs } = resolveTargetArg(rest)
      const localScript = path.join(targetDir, 'scripts', 'doc-lint.mjs')
      if (!existsSync(localScript)) {
        console.error(`supervision lint: scripts/doc-lint.mjs not found in ${targetDir}. Run \`supervision init\` first.`)
        process.exit(1)
      }
      runScript(localScript, passArgs, targetDir)
      return
    }

    default:
      // Backwards compatibility: allow legacy flags directly like `supervision --wizard` or `supervision --target ...`
      if (cmd.startsWith('-')) {
        runScript(path.join(BIN_DIR, 'install.mjs'), argv)
        return
      }
      console.error(`Unknown command: "${cmd}"\n`)
      printHelp()
      process.exit(1)
  }
}

main()
