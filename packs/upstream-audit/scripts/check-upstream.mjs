#!/usr/bin/env node
// scripts/check-upstream.mjs (managed by supervision upstream-audit pack)
// Zero-dependency watermarked git upstream commit digest.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const ROOT = path.resolve(path.dirname(__filename), '..')
const STATE_PATH = path.join(ROOT, '.agents', 'skills', 'upstream-audit', 'state.json')

function runGit(args) {
  const res = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  return { ok: res.status === 0, stdout: (res.stdout || '').trim(), stderr: (res.stderr || '').trim() }
}

function loadState() {
  if (!existsSync(STATE_PATH)) {
    return { remote: 'upstream', branch: 'main', lastAuditedSha: null, notes: [] }
  }
  return JSON.parse(readFileSync(STATE_PATH, 'utf8'))
}

function saveState(state) {
  mkdirSync(path.dirname(STATE_PATH), { recursive: true })
  writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
}

const args = process.argv.slice(2)
const noFetch = args.includes('--no-fetch')
const asJson = args.includes('--json')
const mark = args.includes('--mark')
const sinceIdx = args.indexOf('--since')
const noteIdx = args.indexOf('--note')
const sinceOverride = sinceIdx >= 0 ? args[sinceIdx + 1] : null
const noteText = noteIdx >= 0 ? args[noteIdx + 1] : ''

const state = loadState()
const ref = `${state.remote}/${state.branch}`

if (!noFetch) {
  const fetched = runGit(['fetch', state.remote, state.branch])
  if (!fetched.ok) {
    console.error(`Failed to fetch ${ref}: ${fetched.stderr || 'ensure upstream remote is configured'}`)
    process.exit(1)
  }
}

const headRes = runGit(['rev-parse', ref])
if (!headRes.ok) {
  console.error(`Cannot resolve ${ref}. Configure an upstream remote with: git remote add upstream <url>`)
  process.exit(1)
}
const upstreamHead = headRes.stdout

if (mark) {
  state.lastAuditedSha = upstreamHead
  state.lastAuditedAt = new Date().toISOString()
  if (noteText) {
    state.notes = state.notes || []
    state.notes.push({ sha: upstreamHead.slice(0, 10), at: state.lastAuditedAt, note: noteText })
  }
  saveState(state)
  console.log(`Watermark updated to ${upstreamHead.slice(0, 10)} (${ref})`)
  process.exit(0)
}

const base = sinceOverride || state.lastAuditedSha
if (!base) {
  console.log(`No watermark yet. Current ${ref} is ${upstreamHead.slice(0, 10)}.`)
  console.log('Set initial watermark with: node scripts/check-upstream.mjs --mark --note "Initial baseline"')
  process.exit(0)
}

const logRes = runGit(['log', '--oneline', `${base}..${upstreamHead}`])
const commits = logRes.ok && logRes.stdout ? logRes.stdout.split(/\r?\n/) : []

if (asJson) {
  console.log(JSON.stringify({ ref, base, upstreamHead, ahead_by: commits.length, commits }, null, 2))
} else {
  console.log(`Upstream range: ${base.slice(0, 10)}..${upstreamHead.slice(0, 10)} (${commits.length} commit(s))`)
  for (const line of commits) console.log(`  - ${line}`)
}
