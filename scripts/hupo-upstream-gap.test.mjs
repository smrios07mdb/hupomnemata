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

// Every case is read on this day.
const now = new Date('2026-03-01T12:00:00Z')

const section = (version, security = 0, date = '2026-02-27') =>
  `## [${version}] - ${date}\n\n` +
  (security ? `### Security\n\n${'- **A fix.** Details.\n'.repeat(security)}\n` : '') +
  '### Fixed\n\n- **Something.** Details.\n\n'

// releases: [version, security entries, date], oldest first. Every one is a commit and an
// annotated tag, and its changelog lists it and every release before it.
function upstreamWith(releases) {
  const dir = mkdtempSync(path.join(root, 'upstream-'))
  git(dir, 'init', '--quiet', '-b', 'main')
  let log = ''
  for (const [version, security, date] of releases) {
    if (!version.includes('-')) log = section(version, security, date) + log
    writeFileSync(path.join(dir, 'CHANGELOG.md'), `# Changelog\n\n## [Unreleased]\n\n${log}`)
    writeFileSync(path.join(dir, 'version'), version)
    git(dir, 'add', '.')
    git(dir, 'commit', '--quiet', '-m', version)
    git(dir, 'tag', '-a', `v${version}`, '-m', version)
  }
  return dir
}

// The fork is its own origin, so a tag made in it is a tag on origin.
function forkAt(upstream, version) {
  const dir = mkdtempSync(path.join(root, 'fork-'))
  git(root, 'clone', '--quiet', upstream, dir)
  git(dir, 'remote', 'set-url', 'origin', dir)
  git(dir, 'checkout', '--quiet', '-B', 'hupo', `v${version}`)
  writeFileSync(path.join(dir, 'ours'), 'fork change')
  git(dir, 'add', '.')
  git(dir, 'commit', '--quiet', '-m', 'fork change')
  return dir
}

// Merges an upstream release as a pull request does: on a branch, then into hupo.
function merge(repo, version, { daysAgo = 0, branchDaysAgo = daysAgo } = {}) {
  const at = (days) => ({ ...process.env, GIT_COMMITTER_DATE: new Date(now - days * 86_400_000).toISOString() })
  const run = (env, ...args) => execFileSync('git', args, { cwd: repo, env, stdio: 'ignore' })
  run(process.env, 'checkout', '--quiet', '-b', `merge-${version}`)
  run(at(branchDaysAgo), 'merge', '--quiet', '--no-ff', '--no-edit', `v${version}`)
  run(process.env, 'checkout', '--quiet', 'hupo')
  run(at(daysAgo), 'merge', '--quiet', '--no-ff', '--no-edit', `merge-${version}`)
}

const deploy = (repo, day, ref = 'HEAD') => {
  const commit = git(repo, 'rev-parse', ref).trim()
  git(repo, 'tag', `deployed-${day}-${commit.slice(0, 7)}`, commit)
  return `deployed-${day}-${commit.slice(0, 7)}`
}

const read = (upstream, repo) => check({ upstream, repo, now })
const link = (v) => `[v${v}](https://github.com/OpenTodoApp/OpenTodo/releases/tag/v${v})`

test('with no deploy tag and nothing to merge, it is green but says what is live is unknown', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0', 1]])
  const { red, summary } = read(upstream, forkAt(upstream, '1.1.0'))
  assert.equal(red, false)
  assert.equal(
    summary,
    '**Next step: deploy, with `scripts/hupo-deploy.sh`.**\n\n' +
      'What is live is unknown until the first deploy with the script.\n\n' +
      'No `deployed-*` tag exists yet, so the merged release v1.1.0 is taken as live. Merged is v1.1.0. Newest upstream is v1.1.0.\n',
  )
})

test('a deploy tag on the newest release leaves nothing to do', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0', 1]])
  const repo = forkAt(upstream, '1.1.0')
  const tag = deploy(repo, '20260101')
  const { red, summary } = read(upstream, repo)
  assert.equal(red, false)
  assert.equal(summary, `**Nothing to do.**\n\nLive is v1.1.0, from the tag \`${tag}\`. Merged is v1.1.0. Newest upstream is v1.1.0.\n`)
})

test('many new releases without security fixes are green', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0'], ['1.2.0'], ['1.3.0'], ['1.10.0']])
  const { red, summary } = read(upstream, forkAt(upstream, '1.0.0'))
  assert.equal(red, false)
  assert.match(summary, /^\*\*Next step: merge the tag v1\.10\.0 into `hupo`, with a merge commit\.\*\*\n\nWhat is live is unknown/)
  assert.match(summary, /Newest upstream is v1\.10\.0\.\n$/)
})

test('a security fix that is not merged is red and names the release', () => {
  // The fix already in the fork (1.0.0) is not counted.
  const upstream = upstreamWith([['1.0.0', 1], ['1.1.0', 2, '2026-02-26'], ['1.2.0']])
  const { red, summary } = read(upstream, forkAt(upstream, '1.0.0'))
  assert.equal(red, true)
  assert.equal(
    summary,
    '**Next step: merge the tag v1.2.0 into `hupo`, with a merge commit.**\n\n' +
      'Red because:\n\n- 1 release with security fixes is not live.\n\n' +
      'No `deployed-*` tag exists yet, so the merged release v1.0.0 is taken as live. Merged is v1.0.0. Newest upstream is v1.2.0.\n' +
      '\nReleases with security fixes that are not live:\n\n' +
      `- ${link('1.1.0')}: 2 security fixes, waiting 3 days, not merged\n`,
  )
})

test('a merged security fix that is not deployed is red, and the step is to deploy', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0', 1], ['1.2.0']])
  const repo = forkAt(upstream, '1.0.0')
  const tag = deploy(repo, '20260101')
  merge(repo, '1.2.0')
  const { red, summary } = read(upstream, repo)
  assert.equal(red, true)
  assert.match(summary, /^\*\*Next step: deploy, with `scripts\/hupo-deploy\.sh`\.\*\*/)
  assert.ok(summary.includes(`Live is v1.0.0, from the tag \`${tag}\`. Merged is v1.2.0.`))
  assert.ok(summary.includes(`- ${link('1.1.0')}: 1 security fix, waiting 2 days, merged, not deployed\n`))

  deploy(repo, '20260201')
  assert.deepEqual(read(upstream, repo).red, false)
  assert.match(read(upstream, repo).summary, /^\*\*Nothing to do\.\*\*/)
})

test('a merged release may wait 7 days for its deploy, counted from when it reached hupo', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0']])
  const run = (daysAgo) => {
    const repo = forkAt(upstream, '1.0.0')
    deploy(repo, '20260101')
    merge(repo, '1.1.0', { daysAgo, branchDaysAgo: 20 })
    // Later work on hupo does not restart the count.
    git(repo, 'commit', '--quiet', '--allow-empty', '-m', 'later')
    return read(upstream, repo)
  }
  const early = run(7)
  assert.equal(early.red, false)
  assert.match(early.summary, /^\*\*Next step: deploy.*\n\nNothing is overdue\./)
  const late = run(8)
  assert.equal(late.red, true)
  assert.match(late.summary, /- v1\.1\.0 was merged 8 days ago and is not deployed\./)
})

test('a release may wait 30 days to be merged, and a newer one does not restart the count', () => {
  const run = (date) => {
    const upstream = upstreamWith([['1.0.0'], ['1.1.0', 0, date], ['1.2.0']])
    return read(upstream, forkAt(upstream, '1.0.0'))
  }
  assert.equal(run('2026-01-30').red, false)
  const late = run('2026-01-29')
  assert.equal(late.red, true)
  assert.match(late.summary, /^\*\*Next step: merge the tag v1\.2\.0/)
  assert.match(late.summary, /- v1\.1\.0 came out 31 days ago and is not merged\./)
})

test('a merged fix is deployed before a newer one is merged', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0', 1], ['1.2.0', 1]])
  const repo = forkAt(upstream, '1.0.0')
  deploy(repo, '20260101')
  merge(repo, '1.1.0')
  const { summary } = read(upstream, repo)
  assert.match(summary, /^\*\*Next step: deploy/)
  assert.match(summary, /2 releases with security fixes are not live\./)
  deploy(repo, '20260201')
  assert.match(read(upstream, repo).summary, /^\*\*Next step: merge the tag v1\.2\.0/)
})

test('when only a merge brings the fix, the step is to merge', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0'], ['1.2.0', 1]])
  const repo = forkAt(upstream, '1.0.0')
  deploy(repo, '20260101')
  merge(repo, '1.1.0')
  assert.match(read(upstream, repo).summary, /^\*\*Next step: merge the tag v1\.2\.0/)
})

test('live is the deploy tag of the latest day, or the later commit of that day', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0'], ['1.2.0']])
  const repo = forkAt(upstream, '1.0.0')
  const first = git(repo, 'rev-parse', 'HEAD').trim()
  merge(repo, '1.1.0')
  const second = git(repo, 'rev-parse', 'HEAD').trim()
  merge(repo, '1.2.0')
  git(repo, 'tag', 'deployed-by-hand', 'HEAD')
  deploy(repo, '20260101', 'HEAD')
  deploy(repo, '20260201', first)
  assert.match(read(upstream, repo).summary, /Live is v1\.0\.0/)
  // Both orders of name, so the answer does not come from the order tags are listed in.
  deploy(repo, '20260201', second)
  assert.match(read(upstream, repo).summary, /Live is v1\.1\.0/)
  deploy(repo, '20260201', 'HEAD')
  assert.match(read(upstream, repo).summary, /Live is v1\.2\.0/)
})

test('the deploy tag is read from origin, as the deploy script pushes it', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0', 1]])
  const repo = forkAt(upstream, '1.0.0')
  const origin = mkdtempSync(path.join(root, 'origin-'))
  git(origin, 'init', '--quiet', '--bare')
  git(repo, 'remote', 'set-url', 'origin', origin)
  const old = git(repo, 'rev-parse', 'HEAD').trim()
  merge(repo, '1.1.0')
  git(repo, 'push', '--quiet', 'origin', 'hupo', `${old}:refs/tags/deployed-20260101-${old.slice(0, 7)}`)
  assert.equal(git(repo, 'tag', '--list', 'deployed-*'), '')
  assert.match(read(upstream, repo).summary, /Live is v1\.0\.0, from the tag `deployed-20260101-/)
  git(repo, 'remote', 'set-url', 'origin', path.join(root, 'missing'))
  const { red, summary } = read(upstream, repo)
  assert.equal(red, true)
  assert.match(summary, /^The check could not finish/)
})

test('a release candidate does not count, as a tag or in the changelog', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0-rc.1']])
  writeFileSync(path.join(upstream, 'CHANGELOG.md'), `## [1.1.0-rc.1] - 2026-01-02\n\n### Security\n\n- A fix.\n\n${section('1.0.0')}`)
  git(upstream, 'commit', '--quiet', '-am', 'list the candidate')
  git(upstream, 'tag', '-f', '-a', 'v1.0.0', '-m', '1.0.0')
  const { red, summary } = read(upstream, forkAt(upstream, '1.0.0'))
  assert.equal(red, false)
  assert.match(summary, /Newest upstream is v1\.0\.0\.\n$/)
})

test('a squashed merge still counts as not merged', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0', 1]])
  const repo = forkAt(upstream, '1.0.0')
  git(repo, 'merge', '--quiet', '--squash', 'v1.1.0')
  git(repo, 'commit', '--quiet', '-m', 'take 1.1.0, squashed')
  assert.match(read(upstream, repo).summary, /Merged is v1\.0\.0\./)
  git(repo, 'merge', '--quiet', '--no-edit', 'v1.1.0')
  assert.match(read(upstream, repo).summary, /Merged is v1\.1\.0\./)
})

test('upstream that cannot be read is red and says so', () => {
  const upstream = upstreamWith([['1.0.0']])
  const repo = forkAt(upstream, '1.0.0')
  const { red, summary } = read(path.join(root, 'missing'), repo)
  assert.equal(red, true)
  assert.match(summary, /^The check could not finish, so what is missing from the live server is unknown\.\n\nReason: \S/)
})

test('a changelog that would hide part of the gap is red', () => {
  const cases = [
    [section('1.1.0'), /does not reach back to v1\.0\.0/],
    [section('1.0.0'), /does not list v1\.1\.0/],
    [`## [1.1.0]\n\n${section('1.0.0')}`, /gives no date for v1\.1\.0/],
  ]
  for (const [changelog, reason] of cases) {
    const upstream = upstreamWith([['1.0.0'], ['1.1.0']])
    const repo = forkAt(upstream, '1.0.0')
    writeFileSync(path.join(upstream, 'CHANGELOG.md'), changelog)
    git(upstream, 'commit', '--quiet', '-am', 'change the changelog')
    git(upstream, 'tag', '-f', '-a', 'v1.1.0', '-m', '1.1.0')
    const { red, summary } = read(upstream, repo)
    assert.equal(red, true)
    assert.match(summary, reason)
  }
  assert.throws(() => parseChangelog('## Version 1.1.0\n'), /cannot read/)
})

test('a shallow checkout is red, not a wrong answer', () => {
  const upstream = upstreamWith([['1.0.0'], ['1.1.0']])
  const repo = mkdtempSync(path.join(root, 'shallow-'))
  git(root, 'clone', '--quiet', '--depth=1', pathToFileURL(upstream).href, repo)
  const { red, summary } = read(upstream, repo)
  assert.equal(red, true)
  assert.match(summary, /only part of the history/)
})

test('a Security section counts its entries, or one when it is plain text', () => {
  const releases = parseChangelog(
    '## [1.2.0] - 2026-02-03\n### Security\n- one\n  - a detail\n- two\n### Fixed\n- not this\n## [1.1.0]\n### Security\n\nUpdate now.\n## [1.0.0]\n### Security\n\n',
  )
  assert.deepEqual(releases.map((r) => r.security), [2, 1, 0])
  assert.deepEqual(releases.map((r) => r.date), ['2026-02-03', undefined, undefined])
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
  assert.match(run.stdout, /1 release with security fixes is not live\./)
})
