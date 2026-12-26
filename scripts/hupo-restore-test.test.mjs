// Hupomnemata fork only (not upstream). Runs scripts/hupo-restore-test.sh against fake go,
// security, sandbox-exec, sqlite3, sleep and launchctl commands and a made-up backup store, in a
// temporary clone with a temporary home folder. The fake go "builds" a small server that
// stands in for OpenTodo. curl is fake for every address but 127.0.0.1.
// Run: node --test scripts/hupo-restore-test.test.mjs   (needs bash, curl and jq)
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'hupo-restore-tests-')))
after(() => rmSync(root, { recursive: true, force: true }))

const gitEnv = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
}
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...gitEnv } }).trim()
const realCurl = execFileSync('sh', ['-c', 'command -v curl'], { encoding: 'utf8' }).trim()

const SECRETS = {
  'hupo-b2-endpoint': 'https://s3.SECRET-region.example.invalid/',
  'hupo-b2-bucket': 'SECRET-bucket',
  'hupo-b2-key-id': 'SECRET-key-id',
  'hupo-b2-app-key': 'SECRET-app-key',
  'hupo-backup-passphrase': 'SECRET-passphrase',
}
const OLD_ARCHIVE = 'opentodo-20260101-080000-aaaaaaaa.tar.gz.enc'
const NEW_ARCHIVE = 'opentodo-20260102-080000-bbbbbbbb.tar.gz.enc'

// One fake for every command. state.json is the pretend world; log has one line per call.
const FAKE = `
import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
const [dir, cmd, ...args] = process.argv.slice(2)
const state = JSON.parse(readFileSync(dir + '/state.json', 'utf8'))
appendFileSync(dir + '/log', [cmd, ...args].join(' ') + '\\n')
const out = (v) => process.stdout.write(v)
const fail = (message, code = 1) => { process.stderr.write(message + '\\n'); process.exit(code) }
const after = (flag) => args[args.indexOf(flag) + 1]

if (cmd === 'security') {
  const value = state.secrets[after('-s')]
  if (!value) fail('no such item', 44)
  out(value + '\\n')
} else if (cmd === 'sandbox-exec') {
  if (args[0] !== '-p' || !args[1].includes('(deny network-outbound)')) fail('no block')
  if (args.at(-1).includes('/dev/udp/')) process.exit(state.notBlocked ? 0 : 1)
  // Like the real one, it becomes the command and keeps the process id.
  process.execve(args[2], args.slice(2), process.env)
} else if (cmd === 'go') {
  if (state.buildFails) fail('SECRET-path: build failed')
  const version = args.find((a) => a.startsWith('-ldflags=')).split('main.version=')[1]
  if (!existsSync('marker')) fail('not the source of hupo')
  writeFileSync(after('-o'), '#!/bin/sh\\nexec "' + process.execPath + '" "' + dir + '/fake.mjs" "' + dir + '" opentodo ' + version + ' "$@"\\n')
  chmodSync(after('-o'), 0o755)
} else if (cmd === 'curl') {
  const fromStdin = after('-K') === '-'
  const input = fromStdin ? readFileSync(0, 'utf8') : ''
  if (fromStdin) {
    const url = input.match(/^url = "(.*)"$/m)[1]
    if (!url.startsWith('https://s3.SECRET-region.example.invalid/SECRET-bucket') || state.storeDown) fail('no answer from SECRET-bucket', 22)
    if (!input.includes('user = "SECRET-key-id:SECRET-app-key"')) fail('403', 22)
    const rest = url.split('SECRET-bucket')[1]
    if (rest.startsWith('?')) out(state.archives.map((a) => '<Contents><Key>hupomnemata/' + a + '</Key></Contents>').join(''))
    else writeFileSync(after('-o'), 'made-up backup ' + rest)
  } else {
    const url = args.includes('-K') ? readFileSync(after('-K'), 'utf8').match(/"(.*)"/)[1] : args.find((a) => a.startsWith('http'))
    if (!url.startsWith('http://127.0.0.1:')) fail('unexpected address', 22)
    process.exit(spawnSync(${JSON.stringify(realCurl)}, args, { stdio: 'inherit' }).status)
  }
} else if (cmd === 'sqlite3') {
  new DatabaseSync(args[0]).exec(args[1])
} else if (cmd === 'opentodo') {
  const [version, command, ...rest] = args
  const data = process.env.OPENTODO_DATA_DIR
  if (process.env.OPENTODO_BASE_URL) fail('opentodo: a setting of this Mac got in')
  if (command === 'restore') {
    if (state.interrupt) { process.kill(process.ppid, 'SIGTERM'); process.exit(1) }
    if (readFileSync(rest[1], 'utf8') !== 'SECRET-passphrase') fail('opentodo restore: ' + rest[2] + ': wrong passphrase')
    if (state.broken) fail('opentodo restore: ' + rest[2] + ': checksum mismatch')
    if (!readFileSync(rest[2], 'utf8').startsWith('made-up backup')) fail('opentodo restore: not a backup')
    const db = new DatabaseSync(data + '/opentodo.db')
    db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)')
    db.prepare('INSERT INTO settings VALUES (?, ?), (?, ?)').run(state.policyKey, 'all', 'other', 'kept')
  } else if (command === 'reset-owner-password') {
    if (!existsSync(data + '/opentodo.db')) fail('opentodo reset-owner-password: no database')
    out('password reset link for the owner SECRET@example.invalid (valid until x):\\n\\n  http://localhost:1/reset/SECRET-link\\n\\nit works once; keep the /reset/... part\\n')
  } else if (command === 'mfa-reset') {
    if (rest[0] !== 'SECRET@example.invalid') fail('no account')
    writeFileSync(data + '/no-mfa', '')
  } else if (command) fail('unknown command')
  else {
    if (state.serverFails) fail('opentodo: ' + data + ': migration failed')
    writeFileSync(dir + '/pid', String(process.pid))
    const settings = new DatabaseSync(data + '/opentodo.db').prepare('SELECT key FROM settings').all().map((row) => row.key)
    if (!settings.includes('other')) fail('opentodo: too much was deleted')
    const restricted = settings.length > 1
    let password
    const server = http.createServer((req, res) => {
      let body = ''
      req.on('data', (d) => (body += d)).on('end', () => {
        const json = (status, v, headers) => res.writeHead(status, headers).end(v && JSON.stringify(v))
        const signedIn = req.headers.cookie === 'session=ok'
        if (req.url === '/healthz') json(200, { status: 'ok', version: signedIn ? version : '' })
        else if (req.url === '/api/v1/password-resets/SECRET-link') { password = JSON.parse(body).password; json(204) }
        else if (req.url === '/api/v1/auth/login') {
          const good = JSON.parse(body).password === password && password.length >= 10 && existsSync(data + '/no-mfa')
          json(good ? 200 : 401, {}, good ? { 'Set-Cookie': 'session=ok; Path=/' } : {})
        } else if (req.url === '/api/v1/export' && signedIn && restricted) json(403, { error: { code: 'mfa_enrolment_required' } })
        else if (req.url === '/api/v1/export' && signedIn && !state.exportFails) json(200, { format: 'opentodo-export', ...state.export })
        else json(401, {})
      })
    })
    const [host, port] = process.env.OPENTODO_ADDR.split(':')
    if (host !== '127.0.0.1') fail('listening to everyone')
    server.listen(Number(port), host)
  }
}
`

const EXPORT = { tasks: [{ id: 't1', title: 'SECRET-title' }], workspaces: [{ id: 'w1' }] }

function world(change = {}) {
  const dir = mkdtempSync(path.join(root, 'case-'))
  const [clone, origin, bin, home, temp] = ['clone', 'origin.git', 'bin', 'home', 'tmp'].map((name) => path.join(dir, name))
  for (const d of [clone, bin, home, temp]) mkdirSync(d)
  git(dir, 'init', '--quiet', '--bare', '-b', 'hupo', origin)
  git(clone, 'init', '--quiet', '-b', 'hupo')
  git(clone, 'remote', 'add', 'origin', origin)
  mkdirSync(path.join(clone, 'scripts'))
  mkdirSync(path.join(clone, 'hupo'))
  copyFileSync(path.join(here, '../hupo/restore-test.plist'), path.join(clone, 'hupo/restore-test.plist'))
  for (const f of ['hupo-restore-test.sh', 'hupo-deploy-helpers.sh']) copyFileSync(path.join(here, f), path.join(clone, 'scripts', f))
  chmodSync(path.join(clone, 'scripts/hupo-restore-test.sh'), 0o755)
  git(clone, 'add', '.')
  git(clone, 'commit', '--quiet', '-m', 'old')
  // The clone is behind: only the newest commit on GitHub has the marker the fake go wants.
  const pusher = path.join(dir, 'pusher')
  git(dir, 'clone', '--quiet', clone, pusher)
  writeFileSync(path.join(pusher, 'marker'), '')
  git(pusher, 'add', '.')
  git(pusher, 'commit', '--quiet', '-m', 'new')
  git(pusher, 'push', '--quiet', origin, 'hupo')
  const tip = git(pusher, 'rev-parse', 'HEAD')

  writeFileSync(path.join(dir, 'fake.mjs'), FAKE)
  for (const cmd of ['go', 'curl', 'security', 'sandbox-exec', 'sqlite3', 'launchctl']) {
    writeFileSync(path.join(bin, cmd), `#!/bin/sh\nexec "${process.execPath}" "${dir}/fake.mjs" "${dir}" ${cmd} "$@"\n`)
    chmodSync(path.join(bin, cmd), 0o755)
  }
  writeFileSync(path.join(bin, 'sleep'), '#!/bin/sh\nexec /bin/sleep 0.05\n')
  chmodSync(path.join(bin, 'sleep'), 0o755)
  writeFileSync(path.join(dir, 'log'), '')
  const state = { secrets: SECRETS, archives: [OLD_ARCHIVE, NEW_ARCHIVE], export: EXPORT, policyKey: 'mfa.required', ...change }
  writeFileSync(path.join(dir, 'state.json'), JSON.stringify(state))
  return {
    dir, clone, origin, home, temp, tip,
    tags: () => git(origin, 'tag').split('\n').filter(Boolean),
    log: () => readFileSync(path.join(dir, 'log'), 'utf8'),
    run(...args) {
      const env = { ...process.env, ...gitEnv, HOME: home, TMPDIR: `${temp}/`, PATH: `${bin}:${process.env.PATH}`, OPENTODO_BASE_URL: 'https://wrong.example.invalid' }
      const r = spawnSync(path.join(clone, 'scripts/hupo-restore-test.sh'), args, { cwd: dir, encoding: 'utf8', env, timeout: 60_000 })
      const text = r.stdout + r.stderr
      // Always: nothing private is said, nothing is left, and the live server is not called.
      assert.doesNotMatch(text, /SECRET/, 'a secret or a title was printed')
      assert.ok(!text.includes(root), `a local path was printed: ${text}`)
      const argv = this.log().replaceAll('aws:amz:SECRET-region:s3', '').replaceAll('mfa-reset SECRET@example.invalid', '')
      assert.doesNotMatch(argv, /SECRET/, 'a secret was an argument')
      assert.doesNotMatch(argv, /fly\.dev|api-token| -X /)
      assert.deepEqual(readdirSync(temp), [], 'the temporary folder was left')
      if (existsSync(path.join(dir, 'pid'))) {
        assert.throws(() => process.kill(Number(readFileSync(path.join(dir, 'pid'), 'utf8')), 0), { code: 'ESRCH' }, 'the server still runs')
      }
      return { code: r.status, text }
    },
  }
}

const today = () => new Date().toISOString().slice(0, 10).replaceAll('-', '')
function fails(change, message) {
  const w = world(change)
  const { code, text } = w.run()
  assert.equal(code, 1, text)
  assert.match(text, /^\d{4}-\d\d-\d\d \d\d:\d\d FAILED after \d+ seconds: /m)
  assert.match(text, message)
  assert.deepEqual(w.tags(), [])
  return w
}

test('restores the newest backup, checks it and pushes the tag, also when the server requires a second step', () => {
  const w = world()
  const { code, text } = w.run()
  assert.equal(code, 0, text)
  assert.match(text, /^\d{4}-\d\d-\d\d \d\d:\d\d PASSED in \d+ seconds: the newest backup opens\.\n$/)
  assert.deepEqual(w.tags(), [`restore-ok-${today()}`])
  assert.equal(git(w.origin, 'rev-parse', `restore-ok-${today()}`), w.tip)
  assert.match(w.log(), new RegExp(`restore .*${NEW_ARCHIVE.replaceAll('.', '\\.')}`))
  assert.doesNotMatch(w.log(), new RegExp(OLD_ARCHIVE.replaceAll('.', '\\.')))
  // Every start of the restored server went through the block.
  const starts = w.log().split('\n')
  assert.equal(starts.filter((l) => l.startsWith('opentodo ')).length, 4)
  assert.equal(starts.filter((l) => l.startsWith('sandbox-exec ') && l.includes('/opentodo')).length, 4)
})

test('a second run on one day passes with the same tag', () => {
  const w = world()
  assert.equal(w.run().code, 0)
  const { code, text } = w.run()
  assert.equal(code, 0, text)
  assert.equal(w.tags().length, 1)
})

test('--dry-run downloads, builds and changes nothing', () => {
  const w = world()
  const { code, text } = w.run('--dry-run')
  assert.equal(code, 0, text)
  assert.match(text, /Nothing was downloaded or changed/)
  assert.doesNotMatch(w.log(), /^go |^opentodo |^curl .*-o /m)
  assert.deepEqual(w.tags(), [])
})

test('a backup that does not open fails, says why and pushes no tag', () => {
  fails({ broken: true }, /did not restore\. opentodo restore: opentodo-20260102-\S+: checksum mismatch/)
  fails({ secrets: { ...SECRETS, 'hupo-backup-passphrase': 'SECRET-other' } }, /wrong passphrase/)
})

test('a server that does not start on the backup fails', () => {
  fails({ serverFails: true }, /did not start on the backup\. opentodo: data: migration failed/)
})

test('an export that does not answer or has no tasks fails', () => {
  fails({ exportFails: true }, /the export did not answer/)
  fails({ export: { tasks: [], workspaces: [{ id: 'w1' }] } }, /holds no tasks/)
  fails({ export: { workspaces: [{ id: 'w1' }] } }, /holds no tasks/)
})

// The made-up backup above always holds the rule that asks the owner for a second step.
test('a rule for a second step that is still there gets its own message', () => {
  fails({ policyKey: 'mfa.renamed' }, /the server asks its owner for a second step/)
})

test('nothing is downloaded when connections cannot be blocked', () => {
  assert.doesNotMatch(fails({ notBlocked: true }, /could not be blocked/).log(), /^curl/m)
})

test('a missing Keychain item, a store that is down or empty, or a plain backup fails', () => {
  for (const name of Object.keys(SECRETS)) fails({ secrets: { ...SECRETS, [name]: '' } }, new RegExp(`${name} is missing`))
  fails({ storeDown: true }, /could not be read, or it is empty/)
  fails({ archives: [] }, /could not be read, or it is empty/)
  fails({ archives: ['opentodo-20260102-080000-bbbbbbbb.tar.gz'] }, /not encrypted/)
})

test('a build that fails says so', () => {
  fails({ buildFails: true }, /could not be built/)
})

test('an interrupted run cleans up and fails', () => {
  fails({ interrupt: true }, /interrupted/)
})

test('a tag that GitHub refuses fails the run', () => {
  const w = world()
  writeFileSync(path.join(w.origin, 'hooks/pre-receive'), '#!/bin/sh\nexit 1\n')
  chmodSync(path.join(w.origin, 'hooks/pre-receive'), 0o755)
  const { code, text } = w.run()
  assert.equal(code, 1)
  assert.match(text, /the backup is good, but the tag was not pushed/)
})

test('GitHub that does not answer fails after ten tries', () => {
  const w = world()
  rmSync(w.origin, { recursive: true })
  const { code, text } = w.run()
  assert.equal(code, 1)
  assert.match(text, /GitHub could not be read/)
})

test('a folder that a power cut left is deleted by the next run', () => {
  const w = world()
  const left = path.join(w.temp, 'hupo-restore-test.abc123')
  mkdirSync(left)
  writeFileSync(path.join(left, 'db'), 'open')
  const old = new Date(Date.now() - 2 * 86_400_000)
  utimesSync(left, old, old)
  assert.equal(w.run('--dry-run').code, 0) // run() checks that nothing is left
})

test('--install fills in the job file and loads it, once', () => {
  const w = world()
  const { code, text } = w.run('--install')
  assert.equal(code, 0, text)
  const plist = readFileSync(path.join(w.home, 'Library/LaunchAgents/net.mdblabs.hupomnemata.restore-test.plist'), 'utf8')
  assert.ok(plist.includes(`<string>${w.clone}/scripts/hupo-restore-test.sh</string>`), plist)
  assert.ok(plist.includes(`<string>${w.home}/Library/Logs/hupo-restore-test.log</string>`))
  assert.doesNotMatch(plist, /__/)
  assert.match(plist, /<key>Day<\/key>\s*<integer>1<\/integer>/)
  assert.match(w.log(), /^launchctl bootout gui\/\d+\/net\.mdblabs\.hupomnemata\.restore-test\nlaunchctl bootstrap gui\/\d+ \S+\.plist\n$/)
})

test('--install refuses a worktree, which may be gone next month', () => {
  const w = world()
  const tree = path.join(w.dir, 'tree')
  git(w.clone, 'worktree', 'add', '--quiet', tree)
  const env = { ...process.env, ...gitEnv, HOME: w.home, PATH: `${path.join(w.dir, 'bin')}:${process.env.PATH}` }
  const r = spawnSync(path.join(tree, 'scripts/hupo-restore-test.sh'), ['--install'], { encoding: 'utf8', env })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /temporary worktree/)
  assert.equal(w.log(), '')
})
