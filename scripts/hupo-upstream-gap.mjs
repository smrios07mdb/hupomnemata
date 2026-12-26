// Hupomnemata fork only (not upstream). Compares the newest OpenTodo release with what is
// live and with what this branch holds. Run weekly by .github/workflows/hupo-upstream.yml;
// by hand: node scripts/hupo-upstream-gap.mjs
// "Live" is the newest deployed-<date>-<commit> tag on origin, written by
// scripts/hupo-deploy.sh. Until there is one, the merged release stands in for it.
// It exits 1 (a red run) when:
//   1. a release with a Security section is newer than what is live;
//   2. the newest merged release has not been deployed for more than 7 days;
//   3. this branch has lacked an upstream release for more than 30 days;
//   4. it cannot tell, above all when upstream cannot be read.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const UPSTREAM = 'https://github.com/OpenTodoApp/OpenTodo.git'
const DEPLOY_DAYS = 7
const BEHIND_DAYS = 30
const DAY = 86_400_000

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

// The final releases a changelog lists, each with its date and the number of its
// "Security" entries.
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
      const date = line.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]
      if (m && !m[2]) releases.push((release = { version: m[1], date, security: 0 }))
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

const isAncestor = (repo, commit, of) => {
  try {
    git(repo, 'merge-base', '--is-ancestor', commit, of)
    return true
  } catch (err) {
    if (err.status === 1) return false
    throw err
  }
}

// The newest release in the history of a commit. A squashed merge brings no upstream
// commit with it, so it does not count.
function releaseIn(repo, commit, versions, tags) {
  const history = new Set(git(repo, 'rev-list', commit).split('\n'))
  return versions.findLast((v) => history.has(tags.get(v)))
}

// The newest deployed-<date>-<commit> tag, or undefined before the first deploy. It is read
// from origin: the deploy script pushes the tag and makes none in the clone.
function deployedTag(repo, origin) {
  const found = new Map()
  for (const line of git(repo, 'ls-remote', '--tags', origin, 'refs/tags/deployed-*').split('\n')) {
    const m = line.match(/^([0-9a-f]+)\trefs\/tags\/(deployed-(\d{8})-[0-9a-f]+)(\^\{\})?$/)
    if (m && (m[4] || !found.has(m[2]))) found.set(m[2], { name: m[2], commit: m[1], day: m[3] })
  }
  let newest
  for (const tag of found.values()) {
    // Of two deploys on one day, the later one holds the earlier one.
    if (!newest || tag.day > newest.day || (tag.day === newest.day && isAncestor(repo, newest.commit, tag.commit))) {
      newest = tag
    }
  }
  return newest
}

// When a commit reached the branch: the date of the first commit on its first-parent line
// that holds it.
function mergedAt(repo, ref, commit) {
  const line = git(repo, 'log', '--first-parent', '--format=%H %ct', ref).trim().split('\n')
  // Newest first, so those that hold the commit come before those that do not.
  let low = 0
  let high = line.length - 1
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (isAncestor(repo, commit, line[mid].split(' ')[0])) low = mid
    else high = mid - 1
  }
  return new Date(Number(line[low].split(' ')[1]) * 1000)
}

function gap(repo, upstream, ref, origin) {
  if (git(repo, 'rev-parse', '--is-shallow-repository').trim() === 'true') {
    throw new Error('this checkout has only part of the history (fetch all of it)')
  }
  const tags = finalTags(upstream)
  const versions = [...tags.keys()].sort(compare)
  if (!versions.length) throw new Error('upstream lists no release tags')
  const merged = releaseIn(repo, ref, versions, tags)
  if (!merged) throw new Error('no upstream release is in the history of this branch')
  const tag = deployedTag(repo, origin)
  const live = tag ? releaseIn(repo, tag.commit, versions, tags) : merged
  if (!live) throw new Error(`no upstream release is in the history of ${tag.name}`)
  const newest = versions.at(-1)
  const releases = parseChangelog(changelogAt(upstream, newest)).sort((a, b) => compare(a.version, b.version))
  // A changelog that stops short of either end would hide part of the gap.
  const oldest = compare(live, merged) < 0 ? live : merged
  if (!releases.some((r) => compare(r.version, oldest) <= 0)) {
    throw new Error(`the changelog of v${newest} does not reach back to v${oldest}`)
  }
  if (!releases.some((r) => r.version === newest)) {
    throw new Error(`the changelog of v${newest} does not list v${newest}`)
  }
  const notLive = releases.filter((r) => compare(r.version, live) > 0)
  for (const r of notLive) {
    if (!r.date) throw new Error(`the changelog gives no date for v${r.version}`)
  }
  const deployedLate = compare(live, merged) < 0 ? mergedAt(repo, ref, tags.get(merged)) : undefined
  return { tag, live, merged, newest, notLive, deployedLate }
}

const link = (v) => `[v${v}](https://github.com/OpenTodoApp/OpenTodo/releases/tag/v${v})`
const days = (from, now) => Math.max(0, Math.floor((now - from) / DAY))

export function check({ repo = process.cwd(), upstream = UPSTREAM, ref = 'HEAD', origin = 'origin', now = new Date() } = {}) {
  let found
  try {
    found = gap(repo, upstream, ref, origin)
  } catch (err) {
    const reason = (err.stderr?.trim() || err.message).replace(/\s*\n\s*/g, ' ')
    return { red: true, summary: `The check could not finish, so what is missing from the live server is unknown.\n\nReason: ${reason}\n` }
  }
  const { tag, live, merged, newest, notLive, deployedLate } = found
  const isMerged = (r) => compare(r.version, merged) <= 0
  const age = (r) => days(Date.parse(r.date), now)
  const unsafe = notLive.filter((r) => r.security)
  const unmerged = notLive.filter((r) => !isMerged(r))
  const toDeploy = compare(live, merged) < 0
  const late = toDeploy && now - deployedLate > DEPLOY_DAYS * DAY
  const stale = unmerged.length > 0 && age(unmerged[0]) > BEHIND_DAYS

  const reasons = []
  if (unsafe.length) reasons.push(`${count(unsafe.length, 'release', 'releases')} with security fixes ${unsafe.length === 1 ? 'is' : 'are'} not live.`)
  if (late) reasons.push(`v${merged} was merged ${count(days(deployedLate, now), 'day', 'days')} ago and is not deployed.`)
  if (stale) reasons.push(`v${unmerged[0].version} came out ${age(unmerged[0])} days ago and is not merged.`)

  // One step: deploy what is ready first, unless only a merge brings what is overdue.
  const mustMerge = stale || unsafe.some((r) => !isMerged(r))
  let step = ''
  const deployStep = 'deploy, with `scripts/hupo-deploy.sh`'
  if (toDeploy && (unsafe.some(isMerged) || !mustMerge)) step = deployStep
  else if (unmerged.length) step = `merge the tag v${newest} into \`hupo\`, with a merge commit`
  // With no tag, "nothing to do" would claim to know what is live.
  else if (!tag) step = deployStep

  let summary = step ? `**Next step: ${step}.**\n\n` : '**Nothing to do.**\n\n'
  if (reasons.length) summary += `Red because:\n\n${reasons.map((r) => `- ${r}`).join('\n')}\n\n`
  else if (!tag) summary += 'What is live is unknown until the first deploy with the script.\n\n'
  else if (step) summary += 'Nothing is overdue.\n\n'
  summary += tag
    ? `Live is v${live}, from the tag \`${tag.name}\`.`
    : `No \`deployed-*\` tag exists yet, so the merged release v${merged} is taken as live.`
  summary += ` Merged is v${merged}. Newest upstream is v${newest}.\n`
  if (unsafe.length) {
    summary += '\nReleases with security fixes that are not live:\n\n'
    for (const r of unsafe) {
      const state = isMerged(r) ? 'merged, not deployed' : 'not merged'
      summary += `- ${link(r.version)}: ${count(r.security, 'security fix', 'security fixes')}, waiting ${count(age(r), 'day', 'days')}, ${state}\n`
    }
  }
  return { red: reasons.length > 0, summary }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { red, summary } = check({ upstream: process.env.HUPO_UPSTREAM_URL || UPSTREAM })
  process.stdout.write(summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
  process.exitCode = red ? 1 : 0
}
