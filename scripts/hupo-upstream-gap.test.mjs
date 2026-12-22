// Hupomnemata fork only (not upstream). Each case builds a real upstream repository and a
// fork of it in a temporary folder, with no network.
// Run: node --test scripts/hupo-upstream-gap.test.mjs
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { check, parseChangelog } from './hupo-upstream-gap.mjs'

// The runner's own git settings (signing, hooks) must not reach the fixtures.
Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
})

const script = fileURLToPath(new URL('./hupo-upstream-gap.mjs', import.meta.url))
const root = mkdtempSync(path.join(tmpdir(), 'hupo-gap-test-'))
after(() => rmSync(root, { recursive: true, force: true }))

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

const section = (version, security = 0) =>
  `## [${version}] - 2026-01-01\n\n` +
  (security ? `### Security\n\n${'- **A fix.** Details.\n'.repeat(security)}\n` : '') +
  '### Fixed\n\n- **Something.** Details.\n\n'

// releases: [version, security entries], oldest first. Every one is a commit and an
// annotated tag, and its changelog lists it and every release before it.
function upstreamWith(releases) {
  const dir = mkdtempSync(path.join(root, 'upstream-'))
  git(dir, 'init', '--quiet', '-b', 'main')
  let log = ''
  for (const [version, security] of releases) {
    if (!version.includes('-')) log = section(version, security) + log
    writeFileSync(path.join(dir, 'CHANGELOG.md'), `# Changelog\n\n## [Unreleased]\n\n${log}`)
    writeFileSync(path.join(dir, 'version'), version)
    git(dir, 'add', '.')
    git(dir, 'commit', '--quiet', '-m', version)
    git(dir, 'tag', '-a', `v${version}`, '-m', version)
  }
  return dir
}

function forkAt(upstream, version) {
  const dir = mkdtempSync(path.join(root, 'fork-'))
  git(root, 'clone', '--quiet', upstream, dir)
  git(dir, 'checkout', '--quiet', '-B', 'hupo', `v${version}`)
  writeFileSync(path.join(dir, 'ours'), 'fork change')
  git(dir, 'add', '.')
  git(dir, 'commit', '--quiet', '-m', 'fork change')
  return dir
}

test('no gap is green', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0', 1]])
  const { red, summary } = check({ upstream, repo: forkAt(upstream, '1.1.0') })
  assert.equal(red, false)
  assert.equal(summary, 'On v1.1.0. Newest is v1.1.0. 0 releases behind, 0 security fixes.\n')
})

test('a gap of two releases without security fixes is green', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0'], ['1.2.0']])
  const { red, summary } = check({ upstream, repo: forkAt(upstream, '1.0.0') })
  assert.equal(red, false)
  assert.equal(summary, 'On v1.0.0. Newest is v1.2.0. 2 releases behind, 0 security fixes.\n')
})

test('a gap of three releases is red without any security fix', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0'], ['1.2.0'], ['1.10.0']])
  const { red, summary } = check({ upstream, repo: forkAt(upstream, '1.0.0') })
  assert.equal(red, true)
  assert.match(summary, /^On v1\.0\.0\. Newest is v1\.10\.0\. 3 releases behind, 0 security fixes\.\n$/)
})

test('a gap with a security fix is red and names the release', () => {
  // The fix already in the fork (1.0.0) is not counted.
  const upstream = upstreamWith([['1.0.0', 1], ['1.1.0', 2]])
  const { red, summary } = check({ upstream, repo: forkAt(upstream, '1.0.0') })
  assert.equal(red, true)
  assert.equal(
    summary,
    'On v1.0.0. Newest is v1.1.0. 1 release behind, 2 security fixes.\n\n' +
      'Releases with security fixes:\n\n' +
      '- [v1.1.0](https://github.com/OpenTodoApp/OpenTodo/releases/tag/v1.1.0): 2 security fixes\n',
  )
})

test('a release candidate does not count, as a tag or in the changelog', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0-rc.1']])
  writeFileSync(path.join(upstream, 'CHANGELOG.md'), `## [1.1.0-rc.1] - 2026-01-02\n\n### Security\n\n- A fix.\n\n${section('1.0.0')}`)
  git(upstream, 'commit', '--quiet', '-am', 'list the candidate')
  git(upstream, 'tag', '-f', '-a', 'v1.0.0', '-m', '1.0.0')
  const { red, summary } = check({ upstream, repo: forkAt(upstream, '1.0.0') })
  assert.equal(red, false)
  assert.equal(summary, 'On v1.0.0. Newest is v1.0.0. 0 releases behind, 0 security fixes.\n')
})

test('a squashed merge still counts as behind', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0', 1]])
  const repo = forkAt(upstream, '1.0.0')
  git(repo, 'merge', '--quiet', '--squash', 'v1.1.0')
  git(repo, 'commit', '--quiet', '-m', 'take 1.1.0, squashed')
  assert.match(check({ upstream, repo }).summary, /^On v1\.0\.0\. Newest is v1\.1\.0\. 1 release behind/)
  git(repo, 'merge', '--quiet', '--no-edit', 'v1.1.0')
  assert.match(check({ upstream, repo }).summary, /^On v1\.1\.0\. Newest is v1\.1\.0\. 0 releases behind/)
})

test('upstream that cannot be read is red and says so', () => {
  const upstream = upstreamWith([['1.0.0']])
  const repo = forkAt(upstream, '1.0.0')
  const { red, summary } = check({ upstream: path.join(root, 'missing'), repo })
  assert.equal(red, true)
  assert.match(summary, /^Upstream could not be checked, so how far behind the fork is is unknown\.\n\nReason: \S/)
})

test('a changelog that would hide part of the gap is red', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0']])
  const repo = forkAt(upstream, '1.0.0')
  writeFileSync(path.join(upstream, 'CHANGELOG.md'), section('1.1.0'))
  git(upstream, 'commit', '--quiet', '-am', 'trim the changelog')
  git(upstream, 'tag', '-f', '-a', 'v1.1.0', '-m', '1.1.0')
  const { red, summary } = check({ upstream, repo })
  assert.equal(red, true)
  assert.match(summary, /does not reach back to v1\.0\.0/)
  assert.throws(() => parseChangelog('## Version 1.1.0\n'), /cannot read/)
})

test('a shallow checkout is red, not a wrong answer', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0']])
  const repo = mkdtempSync(path.join(root, 'shallow-'))
  git(root, 'clone', '--quiet', '--depth=1', pathToFileURL(upstream).href, repo)
  const { red, summary } = check({ upstream, repo })
  assert.equal(red, true)
  assert.match(summary, /only part of the history/)
})

test('a Security section counts its entries, or one when it is plain text', () => {
  const releases = parseChangelog(
    '## [1.2.0]\n### Security\n- one\n  - a detail\n- two\n### Fixed\n- not this\n## [1.1.0]\n### Security\n\nUpdate now.\n## [1.0.0]\n### Security\n\n',
  )
  assert.deepEqual(releases.map((r) => r.security), [2, 1, 0])
})

test('the command writes the run summary and exits 1 on red', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0', 1]])
  const file = path.join(root, 'step-summary.md')
  const run = spawnSync(process.execPath, [script], {
    cwd: forkAt(upstream, '1.0.0'),
    encoding: 'utf8',
    env: { ...process.env, HUPO_UPSTREAM_URL: upstream, GITHUB_STEP_SUMMARY: file },
  })
  assert.equal(run.status, 1)
  assert.equal(readFileSync(file, 'utf8'), run.stdout)
  assert.match(run.stdout, /1 release behind, 1 security fix\./)
})
