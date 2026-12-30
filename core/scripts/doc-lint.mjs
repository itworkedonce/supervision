#!/usr/bin/env node
// scripts/doc-lint.mjs (managed by supervision)
//
// Enforces the progressive 4-tier AI Harness & living docs structure:
//   Tier 1: AGENTS.md (<= max lines) + CLAUDE.md (@AGENTS.md)
//   Tier 2: .agents/rules/ (required domain rules per stage, no forbidden paths)
//   Tier 3: .agents/skills/*/SKILL.md (valid YAML frontmatter, <= max lines)
//   Tier 4: docs/ (required docs per stage, relative link integrity, INDEX.md coverage)
//   Hygiene: no :Zone.Identifier artifacts anywhere in the repo
//
// Zero external dependencies; portable node:* imports only (Node 20+ and Bun).
// Configured via supervision.config.json in the repository root.
//
// Escape hatches:
//   DOCLINT_SKIP=1                 exit 0 immediately, check nothing
//   --warn-only | DOCLINT_WARN_ONLY=1
//                                  run every rule, print errors, still exit 0

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const ROOT = resolve(dirname(__filename), '..')

if (process.env.DOCLINT_SKIP) {
  console.log('doc-lint skipped (DOCLINT_SKIP is set)')
  process.exit(0)
}

const WARN_ONLY = process.argv.includes('--warn-only') || Boolean(process.env.DOCLINT_WARN_ONLY)

const STAGE_DEFAULTS = {
  seed: {
    requiredRules: [],
    requiredDocs: ['docs/INDEX.md', 'docs/ROADMAP.md', 'docs/research/README.md'],
  },
  active: {
    requiredRules: ['.agents/rules/architecture.md'],
    requiredDocs: [
      'docs/INDEX.md',
      'docs/ARCHITECTURE.md',
      'docs/ROADMAP.md',
      'docs/plans/README.md',
      'docs/research/README.md',
    ],
  },
  mature: {
    requiredRules: ['.agents/rules/architecture.md'],
    requiredDocs: [
      'docs/INDEX.md',
      'docs/ARCHITECTURE.md',
      'docs/ROADMAP.md',
      'docs/plans/README.md',
      'docs/research/README.md',
    ],
  },
}

const DEFAULT_SKIP_WALK_DIRS = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  '.notebook-bundle',
  '.supervision-bundle',
  'storybook-static',
]

function loadConfig() {
  const configPath = join(ROOT, 'supervision.config.json')
  if (!existsSync(configPath)) {
    return {}
  }
  try {
    return JSON.parse(readFileSync(configPath, 'utf8'))
  } catch (error) {
    console.error(`doc-lint: failed to parse supervision.config.json: ${error.message}`)
    process.exit(1)
  }
}

const config = loadConfig()
const stage = config.stage && STAGE_DEFAULTS[config.stage] ? config.stage : 'seed'
const lintCfg = config.lint ?? {}

const AGENTS_MD_MAX_LINES = Number(lintCfg.agentsMdMaxLines ?? 120)
const SKILL_MD_MAX_LINES = Number(lintCfg.skillMdMaxLines ?? 500)
const REQUIRE_CLAUDE_POINTER = lintCfg.requireClaudePointer !== false
const CHECK_SUBDIR_INDEX_COVERAGE = lintCfg.checkSubdirIndexCoverage !== false

const REQUIRED_TIER2_RULES = Array.isArray(lintCfg.requiredRules)
  ? lintCfg.requiredRules
  : STAGE_DEFAULTS[stage].requiredRules

const REQUIRED_TIER4_DOCS = Array.isArray(lintCfg.requiredDocs)
  ? lintCfg.requiredDocs
  : STAGE_DEFAULTS[stage].requiredDocs

const FORBIDDEN_PATHS = Array.isArray(lintCfg.forbiddenPaths) ? lintCfg.forbiddenPaths : []

const SKIP_WALK_DIRS = new Set([...DEFAULT_SKIP_WALK_DIRS, ...(lintCfg.skipWalkDirs ?? [])])

const errors = []
const warnings = []

const err = (msg) => errors.push(msg)
const warn = (msg) => warnings.push(msg)

function readIfExists(filePath) {
  try {
    return readFileSync(filePath, 'utf8')
  } catch {
    return null
  }
}

function countLines(content) {
  return content.split(/\r?\n/).length
}

function isExternalOrAnchorTarget(rawTarget) {
  const trimmed = rawTarget.trim()
  if (!trimmed || trimmed.startsWith('#')) return true
  return /^(?:https?:\/\/|mailto:|file:\/\/|obsidian:\/\/)/i.test(trimmed)
}

function stripCodeBlocksAndSpans(markdown) {
  return markdown.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]+`/g, '')
}

function extractRelativeLinkTargets(markdown) {
  const targets = new Set()
  const cleaned = stripCodeBlocksAndSpans(markdown)
  const linkRe = /\]\(([^)]+)\)/g
  let match = linkRe.exec(cleaned)
  while (match !== null) {
    const rawTarget = match[1].trim().replace(/^<|>$/g, '')
    if (!isExternalOrAnchorTarget(rawTarget)) {
      const withoutFragment = rawTarget.split('#')[0].split('?')[0].trim()
      if (withoutFragment) {
        try {
          targets.add(decodeURIComponent(withoutFragment))
        } catch {
          targets.add(withoutFragment)
        }
      }
    }
    match = linkRe.exec(cleaned)
  }
  return targets
}

function parseFrontmatterField(frontmatter, fieldName) {
  const re = new RegExp(`^${fieldName}:\\s*(.*)$`, 'm')
  const match = re.exec(frontmatter)
  if (!match) return ''
  return match[1].replace(/^['"]|['"]$/g, '').trim()
}

// ---------------- Rule 1: Tier 1 Root Constitution ----------------

const agentsMdPath = join(ROOT, 'AGENTS.md')
const agentsMd = readIfExists(agentsMdPath)

if (agentsMd === null) {
  err('AGENTS.md is missing')
} else {
  const lineCount = countLines(agentsMd)
  if (lineCount > AGENTS_MD_MAX_LINES) {
    err(`AGENTS.md is ${lineCount} lines (must be <= ${AGENTS_MD_MAX_LINES} lines)`)
  }
}

if (REQUIRE_CLAUDE_POINTER) {
  const claudeMdPath = join(ROOT, 'CLAUDE.md')
  const claudeMd = readIfExists(claudeMdPath)

  if (claudeMd === null) {
    err('CLAUDE.md is missing')
  } else if (claudeMd.trim() !== '@AGENTS.md') {
    err('CLAUDE.md must contain only "@AGENTS.md" (trimmed)')
  }
}

// ---------------- Rule 2: Tier 2 Domain Rules & Forbidden Paths ----------------

for (const relPath of REQUIRED_TIER2_RULES) {
  if (!existsSync(join(ROOT, relPath))) {
    err(`Missing required domain rule (stage=${stage}): ${relPath}`)
  }
}

for (const relPath of FORBIDDEN_PATHS) {
  if (existsSync(join(ROOT, relPath))) {
    err(`Forbidden/deprecated path must not exist: ${relPath}`)
  }
}

// ---------------- Rule 3: Tier 3 On-Demand Skills ----------------

const skillsDir = join(ROOT, '.agents/skills')
if (existsSync(skillsDir)) {
  const skillEntries = readdirSync(skillsDir, { withFileTypes: true })
  for (const entry of skillEntries) {
    if (!entry.isDirectory()) continue

    const skillMdRel = `.agents/skills/${entry.name}/SKILL.md`
    const skillMdPath = join(skillsDir, entry.name, 'SKILL.md')
    const skillContent = readIfExists(skillMdPath)

    if (skillContent === null) {
      err(`Missing ${skillMdRel}`)
      continue
    }

    const lineCount = countLines(skillContent)
    if (lineCount > SKILL_MD_MAX_LINES) {
      err(`${skillMdRel} is ${lineCount} lines (must be <= ${SKILL_MD_MAX_LINES} lines)`)
    }

    const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(skillContent)
    if (!fmMatch) {
      err(`${skillMdRel} is missing valid YAML frontmatter (--- ... ---)`)
      continue
    }

    const frontmatter = fmMatch[1]
    const skillName = parseFrontmatterField(frontmatter, 'name')
    const skillDescription = parseFrontmatterField(frontmatter, 'description')

    if (!skillName) {
      err(`${skillMdRel} frontmatter must define a non-empty "name:" field`)
    }
    if (!skillDescription) {
      err(`${skillMdRel} frontmatter must define a non-empty "description:" field`)
    }
  }
}

// ---------------- Rule 4: Tier 4 Unified Docs & Link Integrity ----------------

for (const relPath of REQUIRED_TIER4_DOCS) {
  if (!existsSync(join(ROOT, relPath))) {
    err(`Missing required doc (stage=${stage}): ${relPath}`)
  }
}

const linkCheckFiles = ['AGENTS.md', 'docs/INDEX.md', 'docs/ARCHITECTURE.md', 'docs/ROADMAP.md']

const rulesDir = join(ROOT, '.agents/rules')
if (existsSync(rulesDir)) {
  for (const entry of readdirSync(rulesDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.md')) {
      linkCheckFiles.push(`.agents/rules/${entry.name}`)
    }
  }
}

const docsIndexLinkedAbsolutePaths = new Set()

for (const relPath of linkCheckFiles) {
  const fullPath = join(ROOT, relPath)
  const content = readIfExists(fullPath)
  if (content === null) continue

  const fileDir = dirname(fullPath)
  const targets = extractRelativeLinkTargets(content)

  for (const target of targets) {
    const resolvedTarget = resolve(fileDir, target)
    if (relPath === 'docs/INDEX.md') {
      docsIndexLinkedAbsolutePaths.add(resolvedTarget)
    }
    if (!existsSync(resolvedTarget)) {
      err(`${relPath} has broken relative link "${target}"`)
    }
  }
}

function checkIndexCoverage(relDir, skipNames = []) {
  const fullDir = join(ROOT, relDir)
  if (!existsSync(fullDir)) return
  for (const entry of readdirSync(fullDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md') || skipNames.includes(entry.name)) {
      continue
    }
    const docAbsPath = resolve(fullDir, entry.name)
    if (!docsIndexLinkedAbsolutePaths.has(docAbsPath)) {
      warn(`${relDir}/${entry.name} is not linked from docs/INDEX.md`)
    }
  }
}

checkIndexCoverage('docs', ['INDEX.md'])
if (CHECK_SUBDIR_INDEX_COVERAGE) {
  checkIndexCoverage('docs/plans', ['README.md'])
  checkIndexCoverage('docs/research', ['README.md'])
}

// ---------------- Rule 5: Repo Hygiene ----------------

function checkRepoHygiene(dir) {
  const entries = readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name.endsWith(':Zone.Identifier')) {
      err(`Forbidden Zone.Identifier file found: ${relative(ROOT, join(dir, entry.name))}`)
    }
    if (entry.isDirectory()) {
      if (SKIP_WALK_DIRS.has(entry.name)) continue
      checkRepoHygiene(join(dir, entry.name))
    }
  }
}

checkRepoHygiene(ROOT)

// ---------------- Report ----------------

if (warnings.length > 0) {
  console.log('doc-lint warnings:')
  for (const w of warnings) {
    console.log(`  ! ${w}`)
  }
  console.log('')
}

if (errors.length > 0) {
  console.log('doc-lint errors:')
  for (const e of errors) {
    console.log(`  x ${e}`)
  }
  if (WARN_ONLY) {
    console.log(`\ndoc-lint: ${errors.length} error(s), not failing (--warn-only)`)
    process.exit(0)
  }
  console.log(`\ndoc-lint failed (stage=${stage}): ${errors.length} error(s)`)
  process.exit(1)
}

console.log(`doc-lint passed (stage=${stage}, ${warnings.length} warning(s))`)
