// Hupomnemata fork only (not upstream). Tests scripts/hupo-watch.mjs on the saved file
// lists in testdata/hupo-watch, and hupo/make-watch-key.sh with fake curl, gh and security
// commands. Nothing here reaches the server, Backblaze or GitHub.
// Run: node --test scripts/hupo-watch.test.mjs   (needs bash, git and jq)
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkHealth, judgeBackups, judgeRestores, listFiles, liveAddress, parseListing, sign, watch } from './hupo-watch.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const saved = (name) => readFileSync(path.join(here, 'testdata/hupo-watch', `${name}.xml`), 'utf8')
// Four hours after the 08:00 UTC backup of the newest day in the healthy list.
const NOW = new Date('2026-03-10T12:23:00Z')
const env = {
  HUPO_WATCH_S3_ENDPOINT: 'https://s3.secret-region.example.invalid',
  HUPO_WATCH_S3_BUCKET: 'SECRET-bucket',
  HUPO_WATCH_S3_KEY_ID: 'SECRET-key-id',
  HUPO_WATCH_S3_KEY: 'SECRET-key',
}
const flyToml = '[env]\n  OPENTODO_BASE_URL = "https://SECRET-host.example.invalid"\n'
const reply = (status, body) => ({ ok: status < 300, status, text: async () => body })
const healthy = reply(200, '{"status":"ok","version":""}')
const world = (listing, health = healthy) => {
  const calls = []
  const fetch = async (url, options) => {
    calls.push({ url: String(url), options })
    return String(url).endsWith('/healthz') ? health : reply(200, listing)
  }
  return { calls, fetch }
}
const run = (listing, more = {}) => watch({ env, flyToml, now: NOW, wait: async () => {}, restoreTags: async () => '', ...world(listing), ...more })
const judged = (name, now = NOW) => judgeBackups(parseListing(saved(name)).files, now)

test('a fresh backup and a server that answers are green', async () => {
  const { red, summary } = await run(saved('fresh'))
  assert.equal(red, false, summary)
  assert.match(summary, /The server is up\./)
  assert.match(summary, /Newest backup: 4\.4 hours old, 12\.3 MB\./)
  assert.match(summary, /The one before: 28\.4 hours old, 12\.2 MB\./)
})

test('an empty bucket is red', async () => {
  const { red, summary } = await run(saved('empty'))
  assert.equal(red, true)
  assert.match(summary, /FAILED: there is no backup in the store\./)
})

test('a missed backup is red: the newest is over 26 hours old', () => {
  assert.deepEqual(judged('stale').failures, ['the newest backup is 28.4 hours old; the limit is 26'])
})

test('the age limit is 26 hours', () => {
  const at = (hours) => judged('stale', new Date(Date.parse('2026-03-09T08:00:11Z') + hours * 3_600_000)).failures.length
  assert.equal(at(25.9), 0)
  assert.equal(at(26), 1)
})

test('a backup under half the size of the one before is red', () => {
  assert.deepEqual(judged('shrunken').failures, ['the newest backup is 6.0 MB, less than half of the 12.2 MB before it'])
})

test('exactly half the size passes; an only backup passes unless it is empty', () => {
  const file = (day, size) => ({ key: `hupomnemata/opentodo-202603${day}-080000-0a1b2c3d.tar.gz.enc`, modified: Date.parse(`2026-03-${day}T08:00:00Z`), size })
  assert.deepEqual(judgeBackups([file('09', 100), file('10', 50)], NOW).failures, [])
  assert.deepEqual(judgeBackups([file('10', 100)], NOW).failures, [])
  assert.deepEqual(judgeBackups([file('10', 0)], NOW).failures, ['the newest backup is empty'])
})

test('the log holds no address, bucket, key or file name, green or red', async () => {
  const refused = reply(403, '<Error><Code>AccessDenied</Code><Message>SECRET-bucket SECRET-key-id</Message></Error>')
  const unreachable = async () => {
    throw Object.assign(new TypeError('getaddrinfo ENOTFOUND SECRET-host'), { cause: { code: 'ENOTFOUND' } })
  }
  const runs = [
    await run(saved('fresh')),
    await run(saved('shrunken')),
    await run('<html>SECRET-bucket</html>'),
    await run('', { fetch: async (url) => (String(url).endsWith('/healthz') ? healthy : refused) }),
    await run('', { fetch: unreachable }),
  ]
  for (const { summary } of runs) assert.doesNotMatch(summary, /secret|opentodo-|example/i)
  assert.match(runs[3].summary, /HTTP 403 AccessDenied/)
  assert.match(runs[4].summary, /the server is down after 3 tries: ENOTFOUND/)
  assert.match(runs[4].summary, /the store could not be reached: ENOTFOUND/)
})

test('a server that is down still has its backups checked', async () => {
  const w = world(saved('fresh'), reply(502, 'bad gateway'))
  const { red, summary } = await run('', { fetch: w.fetch })
  assert.equal(red, true)
  assert.match(summary, /the server is down after 3 tries: HTTP 502/)
  assert.match(summary, /Newest backup/)
})

const restored = (...days) => days.map((day) => `${'a'.repeat(40)}\trefs/tags/restore-ok-${day}\n`).join('')

test('green until the first restore test, and while the newest is at most 40 days old', async () => {
  const none = await run(saved('fresh'))
  assert.equal(none.red, false)
  assert.match(none.summary, /No restore test has passed yet\./)
  // 40 days before NOW is 2026-01-29. The order of the list does not matter.
  const { red, summary } = await run(saved('fresh'), { restoreTags: async () => restored('20260129', '20251201') })
  assert.equal(red, false, summary)
  assert.match(summary, /The last good restore test: 40 days ago\./)
})

test('a restore test over 40 days old is red and says what to run', async () => {
  const { red, summary } = await run(saved('fresh'), { restoreTags: async () => restored('20251201', '20260128') })
  assert.equal(red, true)
  assert.match(summary, /FAILED: the last good restore test was 41 days ago; the limit is 40\. On the Mac, run scripts\/hupo-restore-test\.sh/)
})

test('a tag with an impossible or later date does not count as a restore test', () => {
  assert.equal(judgeRestores(restored('20260128', '20261399', '20990101', '20260301-x'), NOW).failures.length, 1)
})

test('tags that cannot be listed are red, not "none yet"', async () => {
  const restoreTags = async () => {
    throw new Error('GitHub did not list the tags')
  }
  const { red, summary } = await run(saved('fresh'), { restoreTags })
  assert.equal(red, true)
  assert.match(summary, /FAILED: the restore test could not be checked: GitHub did not list the tags\./)
  assert.match(summary, /Newest backup/)
})

test('health is tried three times, and one good answer is enough', async () => {
  const waits = []
  let n = 0
  const second = async () => (++n < 2 ? reply(503, '') : healthy)
  assert.equal(await checkHealth('https://x.invalid', { fetch: second, wait: async (ms) => waits.push(ms) }), null)
  assert.deepEqual([n, waits], [2, [30_000]])
  n = 0
  const never = async () => (n++, reply(200, '{"status":"starting"}'))
  assert.equal(await checkHealth('https://x.invalid', { fetch: never, wait: async () => {} }), 'the answer does not say status ok')
  assert.equal(n, 3)
})

test('the address is the one in hupo/fly.toml', () => {
  assert.match(liveAddress(readFileSync(path.join(here, '../hupo/fly.toml'), 'utf8')), /^https:\/\/[^/]+$/)
})

test('missing secrets are red and nothing is listed', async () => {
  const w = world(saved('fresh'))
  const { red, summary } = await run('', { env: {}, fetch: w.fetch })
  assert.equal(red, true)
  assert.match(summary, /not set: HUPO_WATCH_S3_ENDPOINT, .* \(run hupo\/make-watch-key\.sh\)/)
  assert.equal(w.calls.length, 1)
})

test('the list is only ever read: the backup folder, page by page', async () => {
  const first = saved('stale').replace('<IsTruncated>false</IsTruncated>', '<IsTruncated>true</IsTruncated><NextContinuationToken>a+b=</NextContinuationToken>')
  const urls = []
  const fetch = async (url, options) => {
    urls.push(String(url))
    assert.equal(options.method, undefined)
    return reply(200, urls.length === 1 ? first : saved('fresh'))
  }
  const files = await listFiles(env, { fetch, now: NOW })
  assert.equal(files.length, 9)
  assert.deepEqual(urls, [
    'https://s3.secret-region.example.invalid/SECRET-bucket?list-type=2&prefix=hupomnemata%2F',
    'https://s3.secret-region.example.invalid/SECRET-bucket?list-type=2&prefix=hupomnemata%2F&continuation-token=a%2Bb%3D',
  ])
})

// https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html, "GET Bucket".
test('the signature matches the published AWS example', () => {
  const headers = sign(new URL('https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J'), {
    keyId: 'AKIAIOSFODNN7EXAMPLE',
    key: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    region: 'us-east-1',
    now: new Date('2013-05-24T00:00:00Z'),
  })
  assert.match(headers.authorization, /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/)
})

// hupo/make-watch-key.sh

const root = mkdtempSync(path.join(tmpdir(), 'hupo-watch-test-'))
after(() => rmSync(root, { recursive: true, force: true }))

const FAKE = `
import { appendFileSync, readFileSync } from 'node:fs'
const [cmd, ...args] = process.argv.slice(2)
const state = JSON.parse(readFileSync(process.env.FAKE_DIR + '/state.json', 'utf8'))
const log = (more) => appendFileSync(process.env.FAKE_DIR + '/log', JSON.stringify({ cmd, args, ...more }) + '\\n')
const out = (v, status = 200) => process.stdout.write(JSON.stringify(v) + '\\n' + status)

if (cmd === 'security') {
  log()
  if (!state.bucket) process.exit(44)
  process.stdout.write(state.bucket + '\\n')
} else if (cmd === 'gh') {
  if (args[1] === 'list') { log(); process.exit(state.ghSignedOut ? 1 : 0) }
  log({ input: readFileSync(0, 'utf8') })
} else {
  const input = readFileSync(0, 'utf8')
  const header = args.find((a) => a.startsWith('@/dev/'))
  const headers = header ? readFileSync(header.slice(1), 'utf8') : ''
  log({ input, headers })
  const url = args.at(-1)
  if (url === 'https://api.backblazeb2.com/b2api/v4/b2_authorize_account') {
    if (input !== 'user = "SECRET-master-id:SECRET-master-key"\\n') out({ status: 401, code: 'bad_auth_token', message: 'SECRET' }, 401)
    else out({ accountId: 'SECRET-account', authorizationToken: 'SECRET-token', apiInfo: { storageApi: {
      apiUrl: 'https://api000.example.invalid', s3ApiUrl: 'https://s3.secret-region.example.invalid' } } })
  } else if (headers !== 'Authorization: SECRET-token\\n') out({ code: 'unauthorized' }, 401)
  else if (url.endsWith('/b2api/v4/b2_list_buckets')) {
    out({ buckets: JSON.parse(input).bucketName === 'SECRET-bucket' ? [{ bucketId: 'SECRET-bucket-id' }] : [] })
  } else if (url.endsWith('/b2api/v4/b2_create_key')) out({ applicationKeyId: 'SECRET-new-id', applicationKey: 'SECRET/new+key' })
  else out({ code: 'not_found' }, 404)
}
`

function makeKey(state = {}, typed = 'SECRET-master-id\nSECRET-master-key\n') {
  const dir = mkdtempSync(path.join(root, 'run-'))
  const [bin, clone, temp] = ['bin', 'clone', 'tmp'].map((name) => path.join(dir, name))
  for (const d of [bin, path.join(clone, 'hupo'), temp]) mkdirSync(d, { recursive: true })
  copyFileSync(path.join(here, '../hupo/make-watch-key.sh'), path.join(clone, 'hupo/make-watch-key.sh'))
  const git = (...args) => execFileSync('git', args, { cwd: clone, env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } })
  git('init', '--quiet')
  git('remote', 'add', 'origin', 'https://github.com/example/fork.git')
  writeFileSync(path.join(dir, 'fake.mjs'), FAKE)
  writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ bucket: 'SECRET-bucket', ...state }))
  writeFileSync(path.join(dir, 'log'), '')
  for (const cmd of ['curl', 'gh', 'security']) {
    writeFileSync(path.join(bin, cmd), `#!/bin/sh\nexec "${process.execPath}" "${dir}/fake.mjs" ${cmd} "$@"\n`)
    chmodSync(path.join(bin, cmd), 0o755)
  }
  const result = spawnSync('bash', [path.join(clone, 'hupo/make-watch-key.sh')], {
    input: typed,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_DIR: dir, TMPDIR: temp },
  })
  const calls = readFileSync(path.join(dir, 'log'), 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  const saves = calls.filter((c) => c.cmd === 'gh' && c.args[1] === 'set')
  return { ...result, output: result.stdout + result.stderr, calls, saves, left: readdirSync(temp) }
}

test('the key script makes a list-only key for one bucket and saves four secrets', () => {
  const run = makeKey()
  assert.equal(run.status, 0, run.output)
  const create = run.calls.find((c) => c.args.at(-1).endsWith('b2_create_key'))
  assert.deepEqual(JSON.parse(create.input), {
    accountId: 'SECRET-account', bucketIds: ['SECRET-bucket-id'], keyName: 'hupo-watch', capabilities: ['listFiles'],
  })
  assert.deepEqual(run.saves.map((c) => [c.args[2], c.input, c.args.slice(3)]), [
    ['HUPO_WATCH_S3_ENDPOINT', 'https://s3.secret-region.example.invalid', ['-R', 'example/fork']],
    ['HUPO_WATCH_S3_BUCKET', 'SECRET-bucket', ['-R', 'example/fork']],
    ['HUPO_WATCH_S3_KEY_ID', 'SECRET-new-id', ['-R', 'example/fork']],
    ['HUPO_WATCH_S3_KEY', 'SECRET/new+key', ['-R', 'example/fork']],
  ])
})

test('the key script prints no value, passes none as an argument and leaves no file', () => {
  const run = makeKey()
  assert.doesNotMatch(run.output, /SECRET/)
  assert.doesNotMatch(JSON.stringify(run.calls.map((c) => c.args)), /SECRET/)
  assert.deepEqual(run.left, [])
})

test('a wrong master key stops before any key or secret', () => {
  const run = makeKey({}, 'SECRET-master-id\nSECRET-wrong\n')
  assert.equal(run.status, 1)
  assert.match(run.output, /refused to sign in: HTTP 401 bad_auth_token/)
  assert.doesNotMatch(run.output, /SECRET/)
  assert.equal(run.saves.length, 0)
})

test('no gh sign-in, no bucket in the Keychain or an unknown bucket makes no key', () => {
  for (const [state, message] of [
    [{ ghSignedOut: true }, /gh auth login/],
    [{ bucket: '' }, /hupo-b2-bucket is missing/],
    [{ bucket: 'SECRET-other' }, /no bucket with the name/],
  ]) {
    const run = makeKey(state)
    assert.equal(run.status, 1)
    assert.match(run.output, message)
    assert.doesNotMatch(run.output, /SECRET/)
    assert.ok(!run.calls.some((c) => c.args.at(-1).endsWith('b2_create_key')))
    assert.equal(run.saves.length, 0)
  }
})
