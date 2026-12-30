#!/usr/bin/env node
// tests/smoke.test.mjs — End-to-end verification of `supervision` installer,
// doc-lint, sync-notebook (seed/active/pull/init-vault), packs, and --upgrade.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const REPO_ROOT = path.resolve(path.dirname(__filename), '..')
const INSTALLER = path.join(REPO_ROOT, 'bin', 'install.mjs')
const CLI = path.join(REPO_ROOT, 'bin', 'supervision.mjs')

function runNode(args, cwd, extraEnv = {}) {
  const res = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env: { ...process.env, ...extraEnv } })
  if (res.status !== 0) {
    throw new Error(
      `Command failed (exit ${res.status}): node ${args.join(' ')}\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`,
    )
  }
  return res.stdout
}

const sandbox = mkdtempSync(path.join(tmpdir(), 'supervision-smoke-'))
try {
  // ---------------- Test 1: Greenfield non-tech `seed` project + Local Obsidian Vault ----------------
  console.log('1. Testing seed (non-tech) install + local Obsidian vault init/sync/pull...')
  const seedRepo = path.join(sandbox, 'creative-book')
  const vaultsRoot = path.join(sandbox, 'obsidian-vaults', 'projects')
  const seedVault = path.join(vaultsRoot, 'Creative-Book-Brain')
  mkdirSync(seedRepo, { recursive: true })

  runNode(
    [
      INSTALLER,
      '--target',
      seedRepo,
      '--name',
      'Creative Book',
      '--stage',
      'seed',
      '--brain',
      seedVault,
      '--init-vault',
    ],
    REPO_ROOT,
    { DOCKER_HOST: 'unix:///nonexistent.sock' },
  )

  assert.ok(existsSync(path.join(seedRepo, 'AGENTS.md')), 'AGENTS.md created')
  assert.equal(readFileSync(path.join(seedRepo, 'CLAUDE.md'), 'utf8').trim(), '@AGENTS.md')
  assert.ok(!existsSync(path.join(seedRepo, 'docs', 'ARCHITECTURE.md')), 'seed omits ARCHITECTURE.md')
  assert.ok(existsSync(path.join(seedVault, 'BRAIN_RULES.md')), 'vault BRAIN_RULES.md created')
  assert.ok(!existsSync(path.join(seedVault, '.hermes.md')), 'plain Obsidian Sync user does NOT get .hermes.md')
  assert.ok(!existsSync(path.join(vaultsRoot, 'INDEX.md')), 'plain local vault does NOT pollute parent folder with INDEX.md')
  assert.ok(existsSync(path.join(seedVault, 'Proposals.base')), 'vault Proposals.base created')
  assert.ok(existsSync(path.join(seedVault, 'notes', 'Proposal Template.md')), 'vault Proposal Template.md created')
  assert.ok(existsSync(path.join(seedVault, 'HOME.md')), 'vault HOME.md created')

  // Run doc-lint on seed project
  const seedLintOut = runNode(['scripts/doc-lint.mjs'], seedRepo)
  assert.match(seedLintOut, /doc-lint passed \(stage=seed/)

  // Run outbound sync -> local vault
  runNode(['scripts/sync-notebook.mjs'], seedRepo)
  assert.ok(existsSync(path.join(seedVault, '01-constitution-and-rules.md')), '01 bundle synced')
  assert.ok(!existsSync(path.join(seedVault, '02-architecture-and-contracts.md')), '02 omitted at seed stage')
  assert.ok(existsSync(path.join(seedVault, '03-roadmap-and-active-plans.md')), '03 bundle synced')
  assert.ok(existsSync(path.join(seedVault, '04-research-and-decisions.md')), '04 bundle synced')
  assert.ok(existsSync(path.join(seedVault, '05-project-map.md')), '05 bundle synced')

  // Simulate Hermes dropping a proposal in inbox/, then pull it into repo
  writeFileSync(
    path.join(seedVault, 'inbox', 'Chapter Outline Idea.md'),
    '---\ntopic: chapter-outline-idea\ndate: 2026-12-30\nstatus: proposed\n---\n\n# Chapter Outline\n',
    'utf8',
  )
  const pullOut = runNode(['scripts/sync-notebook.mjs', '--pull'], seedRepo)
  assert.match(pullOut, /NEW \(1\): docs\/research\/chapter-outline-idea\.md/)
  assert.ok(existsSync(path.join(seedRepo, 'docs', 'research', 'chapter-outline-idea.md')))
  assert.ok(existsSync(path.join(seedVault, 'inbox', 'processed', 'Chapter Outline Idea.md')))
  assert.ok(!existsSync(path.join(seedVault, 'inbox', 'Chapter Outline Idea.md')))

  // Mark pulled note as adopted, then drop a same-named follow-up + non-Latin note in inbox/
  const adoptedContent = '---\ntopic: chapter-outline-idea\ndate: 2026-12-30\nstatus: adopted\n---\n\n# Adopted Final\n'
  writeFileSync(path.join(seedRepo, 'docs', 'research', 'chapter-outline-idea.md'), adoptedContent, 'utf8')
  writeFileSync(
    path.join(seedVault, 'inbox', 'Chapter Outline Idea.md'),
    '---\ntopic: chapter-outline-idea\ndate: 2026-12-30\nstatus: proposed\n---\n\n# Revised Idea v2\n',
    'utf8',
  )
  writeFileSync(path.join(seedVault, 'inbox', '日本語メモ.md'), '# Memo 1\n', 'utf8')
  writeFileSync(path.join(seedVault, 'inbox', '提案2.md'), '# Memo 2\n', 'utf8')

  const pull2Out = runNode(['scripts/sync-notebook.mjs', '--pull'], seedRepo)
  assert.match(pull2Out, /CONFLICT-SAFE \(1\)/, 'adopted note collision handled safely')
  assert.equal(
    readFileSync(path.join(seedRepo, 'docs', 'research', 'chapter-outline-idea.md'), 'utf8'),
    adoptedContent,
    'adopted doc was NOT overwritten',
  )
  assert.ok(!existsSync(path.join(seedRepo, 'docs', 'research', 'project.md')), 'non-Latin never collapses to project.md')

  // Verify doc-lint handles %20 URL-encoded spaces and inline backtick examples cleanly
  writeFileSync(path.join(seedRepo, 'docs', 'My Space Doc.md'), '# Space Doc\n', 'utf8')
  const idxPath = path.join(seedRepo, 'docs', 'INDEX.md')
  writeFileSync(
    idxPath,
    `${readFileSync(idxPath, 'utf8')}\n- [My Space Doc](./My%20Space%20Doc.md) — inline example \`[fake](./nope.md)\`\n`,
    'utf8',
  )
  assert.match(runNode(['scripts/doc-lint.mjs'], seedRepo), /doc-lint passed/)

  // Verify HOME.md does not emit broken [[02-architecture-and-contracts]] wikilink at seed stage
  assert.ok(!readFileSync(path.join(seedVault, 'HOME.md'), 'utf8').includes('[[02-architecture-and-contracts]]'))

  // ---------------- Test 2: Existing `active` Vite + TS repo with packs + safe upgrade ----------------
  console.log('2. Testing active Vite+TS install with packs + non-destructive merge + --upgrade...')
  const viteRepo = path.join(sandbox, 'my-vite-app')
  const viteVault = path.join(vaultsRoot, 'My-Vite-App-Brain')
  mkdirSync(path.join(viteRepo, 'src'), { recursive: true })
  writeFileSync(
    path.join(viteRepo, 'package.json'),
    JSON.stringify({ name: 'my-vite-app', scripts: { dev: 'vite', build: 'vite build' } }, null, 2),
    'utf8',
  )
  writeFileSync(path.join(viteRepo, 'bun.lock'), '', 'utf8')

  runNode(
    [
      INSTALLER,
      '--target',
      viteRepo,
      '--name',
      'My Vite App',
      '--stage',
      'active',
      '--packs',
      'vite-ts,visual-audit,upstream-audit,github-ci,hermes',
      '--brain',
      viteVault,
      '--init-vault',
    ],
    REPO_ROOT,
    { DOCKER_HOST: 'unix:///nonexistent.sock' },
  )

  const mergedPkg = JSON.parse(readFileSync(path.join(viteRepo, 'package.json'), 'utf8'))
  assert.equal(mergedPkg.scripts.dev, 'vite', 'existing script preserved')
  assert.ok(mergedPkg.scripts['doc-lint'], 'doc-lint script added')
  assert.ok(mergedPkg.scripts['verify:fast'].includes('bun run'), 'bun runner detected')
  assert.ok(mergedPkg.scripts['upstream:check'], 'upstream-audit script added')
  assert.ok(existsSync(path.join(viteRepo, '.oxlintrc.json')), 'vite-ts pack installed')
  assert.ok(existsSync(path.join(viteRepo, '.agents', 'skills', 'visual-audit', 'SKILL.md')))
  assert.ok(existsSync(path.join(viteRepo, '.github', 'workflows', 'supervision-ci.yml')))
  assert.match(readFileSync(path.join(viteRepo, '.husky', 'pre-commit'), 'utf8'), /bunx lint-staged/)

  const activeLintOut = runNode(['scripts/doc-lint.mjs'], viteRepo)
  assert.match(activeLintOut, /doc-lint passed \(stage=active/)

  runNode(['scripts/sync-notebook.mjs'], viteRepo)
  assert.ok(existsSync(path.join(viteVault, '02-architecture-and-contracts.md')), '02 included at active stage')
  assert.ok(existsSync(path.join(viteVault, '.hermes.md')), 'hermes pack creates .hermes.md')
  assert.ok(existsSync(path.join(vaultsRoot, 'INDEX.md')), 'hermes pack updates parent INDEX.md')
  assert.match(readFileSync(path.join(vaultsRoot, 'INDEX.md'), 'utf8'), /My Vite App.*synced \(active/)

  // Verify --upgrade refreshes engine scripts without touching customized AGENTS.md
  const customAgents = `${readFileSync(path.join(viteRepo, 'AGENTS.md'), 'utf8')}\n<!-- custom user line -->\n`
  writeFileSync(path.join(viteRepo, 'AGENTS.md'), customAgents, 'utf8')
  writeFileSync(path.join(viteRepo, 'scripts', 'doc-lint.mjs'), '// stale engine script\n', 'utf8')

  runNode([INSTALLER, '--target', viteRepo, '--upgrade'], REPO_ROOT)
  assert.equal(readFileSync(path.join(viteRepo, 'AGENTS.md'), 'utf8'), customAgents, 'AGENTS.md preserved on upgrade')
  assert.match(readFileSync(path.join(viteRepo, 'scripts', 'doc-lint.mjs'), 'utf8'), /managed by supervision/)

  // ---------------- Test 3: Python / ComfyUI pack ----------------
  console.log('3. Testing python pack install (ComfyUI custom node style)...')
  const pyRepo = path.join(sandbox, 'comfyui-my-nodes')
  mkdirSync(pyRepo, { recursive: true })
  writeFileSync(path.join(pyRepo, '__init__.py'), 'NODE_CLASS_MAPPINGS = {}\n', 'utf8')

  runNode(
    [INSTALLER, '--target', pyRepo, '--name', 'ComfyUI My Nodes', '--stage', 'seed', '--packs', 'python'],
    REPO_ROOT,
    { DOCKER_HOST: 'unix:///nonexistent.sock' },
  )
  assert.ok(existsSync(path.join(pyRepo, 'Makefile')), 'python Makefile installed')
  assert.ok(existsSync(path.join(pyRepo, '.agents', 'rules', 'python.md')), 'python rules installed')
  const pyLintOut = runNode(['scripts/doc-lint.mjs'], pyRepo)
  assert.match(pyLintOut, /doc-lint passed \(stage=seed/)

  // Verify parent INDEX.md has My Vite App (hermes pack) and NOT Creative Book (plain local Obsidian)
  const parentIndex = readFileSync(path.join(vaultsRoot, 'INDEX.md'), 'utf8')
  assert.match(parentIndex, /My Vite App/)
  assert.ok(!parentIndex.includes('Creative Book'), 'non-hermes local vault did not write parent INDEX.md')

  // ---------------- Test 4: Plug-and-play Hermes one-time setup helper + auto projects.db registration ----------------
  console.log('4. Testing hermes/setup-hermes.mjs (quoted/YAML/idempotency) & auto projects.db registration...')
  const mockVaultRoot = path.join(sandbox, 'mock-hermes-vault')
  mkdirSync(path.join(mockVaultRoot, 'Personal'), { recursive: true })
  mkdirSync(path.join(mockVaultRoot, 'LegacyApp-Project-Brain'), { recursive: true })
  writeFileSync(path.join(mockVaultRoot, 'Personal', '.hermes.md'), '# Personal Vault\n', 'utf8')
  const mockCompose = path.join(sandbox, 'coolify-hermes.yml')
  writeFileSync(
    mockCompose,
    'services:\n  hermes:\n    environment:\n      - HERMES_WRITE_SAFE_ROOT="/opt/data:/vault/Personal"\n',
    'utf8',
  )

  const hermesSetup = path.join(REPO_ROOT, 'hermes', 'setup-hermes.mjs')
  const previewOut = runNode(
    [hermesSetup, '--vault-root', mockVaultRoot, '--compose', mockCompose, '--remote', 'myvault'],
    REPO_ROOT,
    { DOCKER_HOST: 'unix:///nonexistent.sock' },
  )
  assert.match(previewOut, /PREVIEW/)
  assert.ok(!existsSync(path.join(mockVaultRoot, 'projects', '.hermes.md')), 'dry-run wrote nothing')

  runNode(
    [hermesSetup, '--vault-root', mockVaultRoot, '--compose', mockCompose, '--remote', 'myvault', '--apply'],
    REPO_ROOT,
    { DOCKER_HOST: 'unix:///nonexistent.sock' },
  )
  assert.ok(existsSync(path.join(mockVaultRoot, 'projects', '.hermes.md')), 'projects/.hermes.md created')
  assert.match(readFileSync(path.join(mockVaultRoot, 'projects', 'INDEX.md'), 'utf8'), /LegacyApp/)
  assert.match(readFileSync(path.join(mockVaultRoot, 'Personal', '.hermes.md'), 'utf8'), /\/vault\/projects\/INDEX\.md/)
  assert.match(
    readFileSync(mockCompose, 'utf8'),
    /HERMES_WRITE_SAFE_ROOT="\/opt\/data:\/vault\/Personal:\/vault\/projects"/,
    'quoted HERMES_WRITE_SAFE_ROOT preserved quotes cleanly',
  )
  assert.ok(existsSync(`${mockCompose}.bak`), 'compose backup created')

  // Verify idempotency: custom edits in projects/.hermes.md survive second --apply
  const customProjectsRules = `${readFileSync(path.join(mockVaultRoot, 'projects', '.hermes.md'), 'utf8')}\n<!-- keep me -->\n`
  writeFileSync(path.join(mockVaultRoot, 'projects', '.hermes.md'), customProjectsRules, 'utf8')
  runNode(
    [hermesSetup, '--vault-root', mockVaultRoot, '--compose', mockCompose, '--remote', 'myvault', '--apply'],
    REPO_ROOT,
    { DOCKER_HOST: 'unix:///nonexistent.sock' },
  )
  assert.equal(readFileSync(path.join(mockVaultRoot, 'projects', '.hermes.md'), 'utf8'), customProjectsRules)

  // Verify greenfield --packs vite-ts,hermes creates package.json without broken build AND registers Hermes projects.db
  const greenViteRepo = path.join(sandbox, 'fresh-vite')
  const greenVault = path.join(mockVaultRoot, 'projects', 'Fresh-Vite-Brain')
  mkdirSync(greenViteRepo, { recursive: true })
  const mockDb = path.join(sandbox, 'mock-projects.db')
  spawnSync(
    'python3',
    [
      '-c',
      `import sqlite3; c=sqlite3.connect('${mockDb}'); c.executescript("CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT, icon TEXT, color TEXT, board_slug TEXT, primary_path TEXT, created_at INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0); CREATE TABLE project_folders (project_id TEXT NOT NULL, path TEXT NOT NULL, label TEXT, is_primary INTEGER NOT NULL DEFAULT 0, added_at INTEGER NOT NULL, PRIMARY KEY (project_id, path));"); c.commit()`,
    ],
    { stdio: 'inherit' },
  )

  runNode(
    [
      INSTALLER,
      '--target',
      greenViteRepo,
      '--name',
      'Fresh Vite',
      '--stage',
      'seed',
      '--packs',
      'vite-ts,hermes',
      '--brain',
      greenVault,
      '--init-vault',
    ],
    REPO_ROOT,
    { SUPERVISION_HERMES_PROJECTS_DB: mockDb, DOCKER_HOST: 'unix:///nonexistent.sock' },
  )
  const freshPkg = JSON.parse(readFileSync(path.join(greenViteRepo, 'package.json'), 'utf8'))
  assert.ok(freshPkg.scripts['doc-lint'], 'greenfield vite-ts created package.json with scripts')
  assert.ok(!freshPkg.scripts['verify:all'].includes('build'), 'verify:all omits build when no build script exists')

  const dbCheck = spawnSync(
    'python3',
    ['-c', `import sqlite3; c=sqlite3.connect('${mockDb}'); print(c.execute("SELECT slug, name, primary_path FROM projects").fetchall())`],
    { encoding: 'utf8' },
  )
  assert.match(dbCheck.stdout, /fresh-vite.*Fresh Vite/, 'Hermes projects.db auto-registered!')

  // Verify re-running --init-vault preserves synced status in INDEX.md
  runNode(['scripts/sync-notebook.mjs'], greenViteRepo)
  runNode(['scripts/sync-notebook.mjs', '--init-vault'], greenViteRepo, {
    SUPERVISION_HERMES_PROJECTS_DB: mockDb,
    DOCKER_HOST: 'unix:///nonexistent.sock',
  })
  assert.match(
    readFileSync(path.join(mockVaultRoot, 'projects', 'INDEX.md'), 'utf8'),
    /Fresh Vite.*synced \(seed/,
    're-running --init-vault preserved synced status',
  )

  // ---------------- Test 5: Smart non-blocking nudges in doc-lint.mjs ----------------
  console.log('5. Testing smart non-blocking nudges (seed->active, placeholders, stale brain)...')
  const nudgeRepo = path.join(sandbox, 'nudge-test')
  mkdirSync(nudgeRepo, { recursive: true })
  runNode([INSTALLER, '--target', nudgeRepo, '--name', 'Nudge Test', '--stage', 'seed'], REPO_ROOT, {
    DOCKER_HOST: 'unix:///nonexistent.sock',
  })

  // Fresh empty seed repo should have 0 warnings (no noise on Day 0)
  const freshLint = runNode(['scripts/doc-lint.mjs'], nudgeRepo)
  assert.match(freshLint, /doc-lint passed \(stage=seed, 0 warning\(s\)\)/)

  // Add 5 real source files -> should warn on seed->active AND unfilled placeholders (still exit 0)
  mkdirSync(path.join(nudgeRepo, 'src'), { recursive: true })
  for (let i = 1; i <= 5; i += 1) {
    writeFileSync(path.join(nudgeRepo, 'src', `mod${i}.ts`), `export const n = ${i}\n`, 'utf8')
  }
  const grownLint = runNode(['scripts/doc-lint.mjs'], nudgeRepo)
  assert.match(grownLint, /consider promoting to stage="active"/)
  assert.match(grownLint, /AGENTS\.md still has starter placeholder text/)
  assert.match(grownLint, /docs\/ROADMAP\.md still has starter placeholder text/)

  // Build bundle, then backdate bundle by 10s so docs appear newer -> stale brain warning fires
  runNode(['scripts/sync-notebook.mjs', '--dry-run'], nudgeRepo)
  const probe = path.join(nudgeRepo, '.notebook-bundle', '01-constitution-and-rules.md')
  const past = new Date(Date.now() - 10_000)
  utimesSync(probe, past, past)
  const staleLint = runNode(['scripts/doc-lint.mjs'], nudgeRepo)
  assert.match(staleLint, /Docs\/rules changed since last Project Brain sync/)

  // Re-sync refreshes bundle timestamp -> stale brain warning clears
  runNode(['scripts/sync-notebook.mjs', '--dry-run'], nudgeRepo)
  const freshSyncedLint = runNode(['scripts/doc-lint.mjs'], nudgeRepo)
  assert.ok(!freshSyncedLint.includes('Docs/rules changed since last Project Brain sync'))

  // ---------------- Test 6: Unified CLI (init, promote, doctor, doctor --fix, sync, lint) ----------------
  console.log('6. Testing unified CLI (init, promote, doctor, doctor --fix, --json)...')
  const cliRepo = path.join(sandbox, 'cli-demo')
  const cliVault = path.join(sandbox, 'cli-vaults', 'Cli-Demo-Brain')
  mkdirSync(cliRepo, { recursive: true })

  // Init via unified CLI
  runNode(
    [CLI, 'init', '--target', cliRepo, '--name', 'Cli Demo', '--stage', 'seed', '--brain', cliVault, '--init-vault'],
    REPO_ROOT,
    { DOCKER_HOST: 'unix:///nonexistent.sock' },
  )

  // Promote seed -> active via unified CLI
  runNode([CLI, 'promote', '--target', cliRepo], REPO_ROOT)
  const promotedCfg = JSON.parse(readFileSync(path.join(cliRepo, 'supervision.config.json'), 'utf8'))
  assert.equal(promotedCfg.stage, 'active', 'promote bumped stage to active')
  assert.ok(existsSync(path.join(cliRepo, 'docs', 'ARCHITECTURE.md')), 'promote created docs/ARCHITECTURE.md')
  assert.ok(existsSync(path.join(cliRepo, '.agents', 'rules', 'architecture.md')), 'promote created architecture.md rule')
  assert.ok(existsSync(path.join(cliRepo, 'docs', 'plans', 'README.md')), 'promote created plans/README.md')

  // Sync via unified CLI -> 02-architecture-and-contracts.md should now exist in vault!
  runNode([CLI, 'sync', '--target', cliRepo], REPO_ROOT)
  assert.ok(existsSync(path.join(cliVault, '02-architecture-and-contracts.md')), '02 appeared in vault after promote + sync')

  // Introduce real-world drift: Zone.Identifier junk, unlinked doc, stale proposed note (>30d),
  // missing .gitignore entry, unpulled inbox proposal, and bloated AGENTS.md (>90 lines)
  writeFileSync(path.join(cliRepo, 'junk.txt:Zone.Identifier'), '[ZoneTransfer]\n', 'utf8')
  writeFileSync(path.join(cliRepo, 'docs', 'orphan-note.md'), '# Orphan\n', 'utf8')
  writeFileSync(
    path.join(cliRepo, 'docs', 'research', 'old-idea.md'),
    '---\ntopic: old-idea\ndate: 2025-01-01\nstatus: proposed\n---\n\n# Old Idea\n',
    'utf8',
  )
  writeFileSync(path.join(cliRepo, '.gitignore'), 'node_modules/\n', 'utf8')
  writeFileSync(path.join(cliVault, 'inbox', 'pending-feature.md'), '# Pending\n', 'utf8')
  const bloatedAgents = `${readFileSync(path.join(cliRepo, 'AGENTS.md'), 'utf8')}\n${Array.from({ length: 65 }, (_, i) => `- Note ${i}`).join('\n')}\n`
  writeFileSync(path.join(cliRepo, 'AGENTS.md'), bloatedAgents, 'utf8')

  // Doctor (read-only) should exit 1 (because of :Zone.Identifier error) and report all issues in JSON
  const docJsonRes = spawnSync(process.execPath, [CLI, 'doctor', '--target', cliRepo, '--json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, DOCKER_HOST: 'unix:///nonexistent.sock' },
  })
  assert.equal(docJsonRes.status, 1, 'doctor exits 1 when errors exist')
  const docReport = JSON.parse(docJsonRes.stdout)
  assert.ok(docReport.findings.some((f) => f.message.includes('Zone.Identifier')), 'detected Zone.Identifier')
  assert.ok(docReport.findings.some((f) => f.message.includes('approaching budget')), 'detected AGENTS.md bloat pressure')
  assert.ok(docReport.findings.some((f) => f.message.includes('not linked in docs/INDEX.md')), 'detected unlinked docs')
  assert.ok(docReport.findings.some((f) => f.message.includes('Stale proposal')), 'detected stale proposed note')
  assert.ok(docReport.findings.some((f) => f.message.includes('unpulled proposal')), 'detected pending inbox proposal')

  // Doctor --fix should safely repair mechanical issues (Zone.Identifier, .gitignore, INDEX.md links, stale sync)
  // while leaving judgment calls (old-idea.md, AGENTS.md lines) intact!
  const fixOut = runNode([CLI, 'doctor', '--target', cliRepo, '--fix'], REPO_ROOT, {
    DOCKER_HOST: 'unix:///nonexistent.sock',
  })
  assert.match(fixOut, /AUTO-FIXED/)
  assert.ok(!existsSync(path.join(cliRepo, 'junk.txt:Zone.Identifier')), 'doctor --fix removed Zone.Identifier')
  assert.match(readFileSync(path.join(cliRepo, '.gitignore'), 'utf8'), /\.notebook-bundle\//, 'doctor --fix repaired .gitignore')
  assert.match(readFileSync(path.join(cliRepo, 'docs', 'INDEX.md'), 'utf8'), /orphan-note\.md/, 'doctor --fix linked orphan doc')
  assert.ok(existsSync(path.join(cliRepo, 'docs', 'research', 'old-idea.md')), 'doctor --fix never deletes user research notes')

  // Lint via unified CLI should now pass cleanly
  assert.match(runNode([CLI, 'lint', '--target', cliRepo], REPO_ROOT), /doc-lint passed/)

  // ---------------- Test 7: v0.3.1 compact 04, live processed status sync, bundle budget & git drift ----------------
  console.log('7. Testing v0.3.1 compact 04 research, processed status sync, bundle size & git drift...')
  const v31Repo = path.join(sandbox, 'v31-demo')
  const v31Vault = path.join(sandbox, 'v31-vaults', 'V31-Demo-Brain')
  mkdirSync(v31Repo, { recursive: true })

  runNode(
    [CLI, 'init', '--target', v31Repo, '--name', 'V31 Demo', '--stage', 'seed', '--brain', v31Vault, '--init-vault'],
    REPO_ROOT,
    { DOCKER_HOST: 'unix:///nonexistent.sock' },
  )

  // Drop 3 proposals into vault inbox, pull them, then mark one adopted & one superseded
  writeFileSync(
    path.join(v31Vault, 'inbox', 'active-feature.md'),
    '---\ntopic: active-feature\ndate: 2026-12-30\nstatus: proposed\n---\n\n# Active Feature\n\nUNIQUE_PROPOSED_BODY_TOKEN\n',
    'utf8',
  )
  writeFileSync(
    path.join(v31Vault, 'inbox', 'shipped-design.md'),
    '---\ntopic: shipped-design\ndate: 2026-12-20\nstatus: proposed\n---\n\n# Shipped Design\n\nShipped cleanly.\n\nVERBOSE_ADOPTED_BODY_SHOULD_NOT_APPEAR\n',
    'utf8',
  )
  writeFileSync(
    path.join(v31Vault, 'inbox', 'dead-end.md'),
    '---\ntopic: dead-end\ndate: 2026-12-10\nstatus: proposed\n---\n\n# Dead End Idea\n\nRejected because too slow.\n\nVERBOSE_SUPERSEDED_BODY_SHOULD_NOT_APPEAR\n',
    'utf8',
  )

  runNode([CLI, 'pull', '--target', v31Repo], REPO_ROOT)

  // Flip shipped-design -> adopted and dead-end -> superseded in docs/research/
  const shippedPath = path.join(v31Repo, 'docs', 'research', 'shipped-design.md')
  writeFileSync(shippedPath, readFileSync(shippedPath, 'utf8').replace('status: proposed', 'status: adopted'), 'utf8')
  const deadEndPath = path.join(v31Repo, 'docs', 'research', 'dead-end.md')
  writeFileSync(deadEndPath, readFileSync(deadEndPath, 'utf8').replace('status: proposed', 'status: superseded'), 'utf8')

  // Sync outbound -> verify 04 compaction, warning callout, and inbox/processed/ status mirroring!
  runNode([CLI, 'sync', '--target', v31Repo], REPO_ROOT)

  const b04 = readFileSync(path.join(v31Vault, '04-research-and-decisions.md'), 'utf8')
  assert.match(b04, /> \[!warning\] Auto-generated from Git/, 'read-only Obsidian callout banner present')
  assert.match(b04, /UNIQUE_PROPOSED_BODY_TOKEN/, 'proposed note included in full')
  assert.match(b04, /Adopted Research & Decisions \(1\)/, 'adopted summary table present')
  assert.match(b04, /Superseded \/ Rejected Ideas \(1/, 'superseded dead-ends table present')
  assert.ok(!b04.includes('VERBOSE_ADOPTED_BODY_SHOULD_NOT_APPEAR'), 'adopted body compacted out')
  assert.ok(!b04.includes('VERBOSE_SUPERSEDED_BODY_SHOULD_NOT_APPEAR'), 'superseded body compacted out')

  // Verify inbox/processed/ frontmatter mirrored adopted & superseded automatically for Proposals.base
  assert.match(
    readFileSync(path.join(v31Vault, 'inbox', 'processed', 'shipped-design.md'), 'utf8'),
    /^status: adopted$/m,
    'inbox/processed/ shipped-design mirrored status: adopted',
  )
  assert.match(
    readFileSync(path.join(v31Vault, 'inbox', 'processed', 'dead-end.md'), 'utf8'),
    /^status: superseded$/m,
    'inbox/processed/ dead-end mirrored status: superseded',
  )
  assert.match(
    readFileSync(path.join(v31Vault, 'inbox', 'processed', 'active-feature.md'), 'utf8'),
    /^status: proposed$/m,
    'inbox/processed/ active-feature stayed status: proposed',
  )

  // Verify doctor git drift check (>= 15 commits since doc update) & 40KB bundle size warning
  const runGit = (args) =>
    spawnSync('git', args, {
      cwd: v31Repo,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    })
  runGit(['init', '-b', 'main'])
  runGit(['add', '-A'])
  runGit(['commit', '-m', 'chore: initial'])
  for (let i = 1; i <= 15; i += 1) {
    writeFileSync(path.join(v31Repo, `file${i}.txt`), `v${i}\n`, 'utf8')
    runGit(['add', `file${i}.txt`])
    runGit(['commit', '-m', `feat: step ${i}`])
  }
  // Artificially inflate bundle file over 40 KB to test bundle size warning
  writeFileSync(path.join(v31Repo, '.notebook-bundle', '04-research-and-decisions.md'), 'x'.repeat(45 * 1024), 'utf8')

  const driftRes = spawnSync(process.execPath, [CLI, 'doctor', '--target', v31Repo, '--json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, DOCKER_HOST: 'unix:///nonexistent.sock' },
  })
  const driftJson = JSON.parse(driftRes.stdout)
  assert.ok(
    driftJson.findings.some((f) => f.message.includes('15 commits landed since core docs')),
    'doctor detected 15-commit code-vs-docs drift',
  )
  assert.ok(
    driftJson.findings.some((f) => f.message.includes('exceeds 40 KB token-efficiency target')),
    'doctor detected oversized bundle > 40 KB',
  )

  // Verify status cache was written in .notebook-bundle/.status-cache.json
  const statusCache = JSON.parse(readFileSync(path.join(v31Repo, '.notebook-bundle', '.status-cache.json'), 'utf8'))
  assert.equal(statusCache['shipped-design.md'], 'adopted', 'status cache recorded adopted status')
  assert.equal(statusCache['dead-end.md'], 'superseded', 'status cache recorded superseded status')

  // ---------------- Test 8: v0.4.0 vite-ts dep doctor warning & selective safety-first archive ----------------
  console.log('8. Testing v0.4.0 vite-ts dep check & selective safety-first supervision archive...')
  const archBase = path.join(sandbox, 'arch-workspace')
  const archRepo = path.join(archBase, 'archive-me')
  const archVaultsRoot = path.join(sandbox, 'arch-vaults', 'projects')
  const archVault = path.join(archVaultsRoot, 'Archive-Me-Brain')
  mkdirSync(archRepo, { recursive: true })
  const archDb = path.join(sandbox, 'arch-projects.db')
  spawnSync(
    'python3',
    [
      '-c',
      `import sqlite3; c=sqlite3.connect('${archDb}'); c.executescript("CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT, icon TEXT, color TEXT, board_slug TEXT, primary_path TEXT, created_at INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0); CREATE TABLE project_folders (project_id TEXT NOT NULL, path TEXT NOT NULL, label TEXT, is_primary INTEGER NOT NULL DEFAULT 0, added_at INTEGER NOT NULL, PRIMARY KEY (project_id, path));"); c.commit()`,
    ],
    { stdio: 'inherit' },
  )

  runNode(
    [
      CLI,
      'init',
      '--target',
      archRepo,
      '--name',
      'Archive Me',
      '--stage',
      'seed',
      '--packs',
      'vite-ts,hermes',
      '--brain',
      archVault,
      '--init-vault',
    ],
    REPO_ROOT,
    { SUPERVISION_HERMES_PROJECTS_DB: archDb, DOCKER_HOST: 'unix:///nonexistent.sock' },
  )

  // Doctor should flag missing oxlint for vite-ts pack before deps are installed
  const viteDocRes = spawnSync(process.execPath, [CLI, 'doctor', '--target', archRepo, '--json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, DOCKER_HOST: 'unix:///nonexistent.sock' },
  })
  const viteDocJson = JSON.parse(viteDocRes.stdout)
  assert.ok(
    viteDocJson.findings.some((f) => f.message.includes('oxlint is not installed yet')),
    'doctor flagged missing vite-ts oxlint dependency',
  )

  // Safety check: archive --delete without --confirm MUST fail and touch nothing
  const refusedDelete = spawnSync(process.execPath, [CLI, 'archive', '--target', archRepo, '--vault', '--delete'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, DOCKER_HOST: 'unix:///nonexistent.sock' },
  })
  assert.equal(refusedDelete.status, 1, 'archive --delete refused without --confirm')
  assert.ok(existsSync(archVault), 'vault untouched after refused delete')

  // Safety check: archive --repo without --confirm MUST fail and touch nothing
  const refusedRepo = spawnSync(process.execPath, [CLI, 'archive', '--target', archRepo, '--repo'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, DOCKER_HOST: 'unix:///nonexistent.sock' },
  })
  assert.equal(refusedRepo.status, 1, 'archive --repo refused without --confirm')
  assert.ok(existsSync(archRepo), 'repo untouched after refused archive')

  // Safe non-destructive --all-safe (--hermes --index --vault): preserves repo, archives vault/INDEX/Hermes
  runNode([CLI, 'archive', '--target', archRepo, '--all-safe'], REPO_ROOT, {
    SUPERVISION_HERMES_PROJECTS_DB: archDb,
    DOCKER_HOST: 'unix:///nonexistent.sock',
  })
  assert.ok(existsSync(archRepo), 'local repo preserved by --all-safe')
  assert.ok(!existsSync(archVault), 'vault moved out of active folder')
  assert.ok(existsSync(path.join(archVaultsRoot, '_archived', 'Archive-Me-Brain')), 'vault archived into _archived/')
  assert.match(readFileSync(path.join(archVaultsRoot, 'INDEX.md'), 'utf8'), /archived \(/, 'INDEX.md marked archived')
  const dbArch = spawnSync(
    'python3',
    ['-c', `import sqlite3; c=sqlite3.connect('${archDb}'); print(c.execute("SELECT slug, archived FROM projects").fetchall())`],
    { encoding: 'utf8' },
  )
  assert.match(dbArch.stdout, /'archive-me', 1/, 'Hermes projects.db set archived=1 (non-destructive)')

  // Confirmed --repo moves repo safely into _archived/
  runNode([CLI, 'archive', '--target', archRepo, '--repo', '--confirm', 'Archive Me'], REPO_ROOT, {
    DOCKER_HOST: 'unix:///nonexistent.sock',
  })
  assert.ok(!existsSync(archRepo), 'repo moved out of active workspace')
  assert.ok(existsSync(path.join(archBase, '_archived', 'archive-me')), 'repo archived into _archived/')

  console.log('\nALL SMOKE TESTS PASSED!')
} finally {
  rmSync(sandbox, { recursive: true, force: true })
}
