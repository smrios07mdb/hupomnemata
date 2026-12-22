// Hupomnemata fork only (not upstream). Says how many OpenTodo releases this branch is
// behind, and which of them fix security problems. Run monthly by
// .github/workflows/hupo-upstream.yml; by hand: node scripts/hupo-upstream-gap.mjs
// It exits 1 (a red run) on a security fix, on 3 or more releases, or when it cannot tell.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const UPSTREAM = 'https://github.com/OpenTodoApp/OpenTodo.git'
const RED_AT = 3

const git = (cwd, ...args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
  })

const compare = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`

// Final tags only (v1.2.3, never v1.2.3-rc.1), each with the commit it names.
function finalTags(upstream) {
  const tags = new Map()
  for (const line of git(tmpdir(), 'ls-remote', '--tags', upstream).split('\n')) {
    const m = line.match(/^([0-9a-f]+)\trefs\/tags\/v(\d+\.\d+\.\d+)(\^\{\})?$/)
    // An annotated tag is listed twice; the ^{} line is the commit.
    if (m && (m[3] || !tags.has(m[2]))) tags.set(m[2], m[1])
  }
  return tags
}

function changelogAt(upstream, version) {
  const dir = mkdtempSync(path.join(tmpdir(), 'hupo-upstream-'))
  try {
    git(dir, 'init', '--quiet', '--bare')
    git(dir, 'fetch', '--quiet', '--depth=1', '--no-tags', upstream, `refs/tags/v${version}`)
    return git(dir, 'show', 'FETCH_HEAD:CHANGELOG.md')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// The final releases a changelog lists, each with the number of its "Security" entries.
export function parseChangelog(text) {
  const releases = []
  let release = null
  let security = null
  const close = () => {
    // A Security section written as plain text, not a list, still counts as one fix.
    if (release && security) release.security += security.bullets || (security.text ? 1 : 0)
    security = null
  }
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      close()
      release = null
      const m = line.match(/^## \[?v?(\d+\.\d+\.\d+)(-[0-9A-Za-z.-]+)?\]?(\s|$)/)
      // A version written some other way would be left out silently: refuse instead.
      if (!m && /\d+\.\d+/.test(line)) throw new Error(`the changelog has a heading this check cannot read: ${line}`)
      if (m && !m[2]) releases.push((release = { version: m[1], security: 0 }))
    } else if (line.startsWith('### ')) {
      close()
      if (/^### security\s*$/i.test(line)) security = { bullets: 0, text: false }
    } else if (security) {
      if (/^[-*] /.test(line)) security.bullets++
      if (line.trim()) security.text = true
    }
  }
  close()
  return releases
}

function gap(repo, upstream, ref) {
  if (git(repo, 'rev-parse', '--is-shallow-repository').trim() === 'true') {
    throw new Error('this checkout has only part of the history (fetch all of it)')
  }
  const tags = finalTags(upstream)
  const versions = [...tags.keys()].sort(compare)
  if (!versions.length) throw new Error('upstream lists no release tags')
  // Where the fork stands is what its history holds: a squashed merge brings no
  // upstream commit with it, so it still counts as behind.
  const history = new Set(git(repo, 'rev-list', ref).split('\n'))
  const current = versions.findLast((v) => history.has(tags.get(v)))
  if (!current) throw new Error('no upstream release is in the history of this branch')
  const newest = versions.at(-1)
  const releases = parseChangelog(changelogAt(upstream, newest))
  // A changelog that stops short of where the fork stands would hide part of the gap.
  if (!releases.some((r) => compare(r.version, current) <= 0)) {
    throw new Error(`the changelog of v${newest} does not reach back to v${current}`)
  }
  const behind = releases.filter((r) => compare(r.version, current) > 0).sort((a, b) => compare(a.version, b.version))
  return { current, newest, behind }
}

export function check({ repo = process.cwd(), upstream = UPSTREAM, ref = 'HEAD' } = {}) {
  let found
  try {
    found = gap(repo, upstream, ref)
  } catch (err) {
    const reason = (err.stderr?.trim() || err.message).replace(/\s*\n\s*/g, ' ')
    return { red: true, summary: `Upstream could not be checked, so how far behind the fork is is unknown.\n\nReason: ${reason}\n` }
  }
  const { current, newest, behind } = found
  const unsafe = behind.filter((r) => r.security)
  const fixes = unsafe.reduce((n, r) => n + r.security, 0)
  let summary = `On v${current}. Newest is v${newest}. ${count(behind.length, 'release', 'releases')} behind, ${count(fixes, 'security fix', 'security fixes')}.\n`
  if (unsafe.length) {
    summary += '\nReleases with security fixes:\n\n'
    for (const r of unsafe) {
      summary += `- [v${r.version}](https://github.com/OpenTodoApp/OpenTodo/releases/tag/v${r.version}): ${count(r.security, 'security fix', 'security fixes')}\n`
    }
  }
  return { red: unsafe.length > 0 || behind.length >= RED_AT, summary }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { red, summary } = check({ upstream: process.env.HUPO_UPSTREAM_URL || UPSTREAM })
  process.stdout.write(summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
  process.exitCode = red ? 1 : 0
}
