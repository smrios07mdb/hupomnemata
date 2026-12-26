// Hupomnemata fork only (not upstream). Runs scripts/hupo-deploy.sh against fake fly, gh,
// curl, security and sleep commands, in a temporary clone with a temporary home folder. The
// fakes are the only ones on PATH under those names, so no test can reach Fly or the server.
// Run: node --test scripts/hupo-deploy.test.mjs   (needs bash and jq)
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = mkdtempSync(path.join(tmpdir(), 'hupo-deploy-test-'))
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

const SECRETS = {
  'api-token': 'SECRET-token',
  'hupo-backup-passphrase': 'SECRET-passphrase',
  'hupo-owner-password': 'SECRET-password',
  'hupo-b2-endpoint': 'https://s3.SECRET-region.example.invalid/',
  'hupo-b2-bucket': 'SECRET-bucket',
  'hupo-b2-key-id': 'SECRET-key-id',
  'hupo-b2-app-key': 'SECRET-app-key',
}
const OLD_ARCHIVE = 'opentodo-20260101-080000-aaaaaaaa.tar.gz.enc'
const NEW_ARCHIVE = 'opentodo-20260102-120000-bbbbbbbb.tar.gz.enc'

// One fake for every command. state.json is the pretend world; log has one line per call.
const FAKE = `
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
const [cmd, ...args] = process.argv.slice(2)
const dir = process.env.FAKE_DIR
const state = JSON.parse(readFileSync(dir + '/state.json', 'utf8'))
const save = () => writeFileSync(dir + '/state.json', JSON.stringify(state))
appendFileSync(dir + '/log', [cmd, ...args].join(' ') + '\\n')
const out = (v) => process.stdout.write(typeof v === 'string' ? v : JSON.stringify(v))
const fail = (message) => { process.stderr.write(message + '\\n'); process.exit(22) }

if (cmd === 'fly') {
  if (args[0] === 'auth') process.exit(state.flySignedOut ? 1 : 0)
  if (args[0] !== 'deploy') fail('unexpected fly')
  if (state.flyFails) fail('fly failed')
  state.live = args[args.indexOf('--image') + 1].split(':')[1]
  state.deployed = true
  save()
  // Ctrl-C while fly runs: the script gets the signal too.
  if (state.interrupt === state.live) { process.kill(process.ppid, 'SIGINT'); process.exit(130) }
} else if (cmd === 'gh') {
  if (args[0] === 'auth') process.exit(0)
  if (args.includes('--commit')) out(state.oldImage + '\\n')
  else out(state.newest + '\\n')
} else if (cmd === 'security') {
  const secrets = ${JSON.stringify(SECRETS)}
  const name = args.includes('api-token') ? 'api-token' : args[args.indexOf('-s') + 1]
  if (!secrets[name] || state.missing?.includes(name)) fail('no such item')
  out((state.empty?.includes(name) ? '' : secrets[name]) + '\\n')
} else if (cmd === 'curl') {
  const input = readFileSync(0, 'utf8')
  const url = args.find((a) => a.startsWith('https://')) ?? input.match(/^url = "(.*)"$/m)?.[1]
  if (url.startsWith('https://hupomnemata.fly.dev/')) {
    if (input !== 'Authorization: Bearer SECRET-token\\n') fail('401')
    const route = url.slice('https://hupomnemata.fly.dev'.length)
    if (route === '/healthz') out({ status: 'ok', version: 'dev+' + state.live.slice(0, 7) })
    else if (route === '/api/v1/export') out({ format: 'opentodo-export', ...(state.deployed ? state.after : state.before) })
    else if (route === '/api/v1/backups/run' && args.includes('POST')) {
      state.polls = 2
      save()
      out({ status: 'started' })
    } else if (route === '/api/v1/backups') {
      const old = { id: 'r1', kind: 'manual', status: 'succeeded', error: '', archiveName: '${OLD_ARCHIVE}' }
      if (state.polls === undefined) out({ running: null, lastRun: old })
      else if (state.polls-- > 0) { save(); out({ running: { id: 'r2' }, lastRun: old }) }
      else {
        const ok = state.backup === 'succeeded'
        if (ok) { state.archives = ['${OLD_ARCHIVE}', '${NEW_ARCHIVE}']; save() }
        out({ running: null, lastRun: { id: 'r2', kind: 'manual', status: state.backup, error: ok ? '' : 'disk full', archiveName: ok ? '${NEW_ARCHIVE}' : '' } })
      }
    } else fail('404 ' + route)
  } else if (url.startsWith('https://s3.SECRET-region.example.invalid/SECRET-bucket')) {
    if (!input.includes('user = "SECRET-key-id:SECRET-app-key"')) fail('403')
    const rest = url.split('SECRET-bucket')[1]
    if (rest.startsWith('?')) out(state.archives.map((a) => '<Contents><Key>hupomnemata/' + a + '</Key></Contents>').join(''))
    else writeFileSync(args[args.indexOf('-o') + 1], 'archive ' + rest)
  } else fail('unexpected address')
}
`

const items = (kind, n, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: `${kind}-${i}`, title: 'SECRET-title', deleted_at: null, ...extra }))
const DAY = 86400000
// Two tasks, one of them 40 days in the Trash with a comment on it.
const TRASHED = { id: 'gone', deleted_at: Date.now() - 40 * DAY }
const BEFORE = {
  tasks: [...items('task', 2), TRASHED],
  projects: items('project', 1),
  comments: [{ id: 'c1', task_id: 'gone', deleted_at: null }],
}

function world(change = {}) {
  const dir = mkdtempSync(path.join(root, 'case-'))
  const clone = path.join(dir, 'clone')
  const origin = path.join(dir, 'origin.git')
  const bin = path.join(dir, 'bin')
  const home = path.join(dir, 'home')
  const temp = path.join(dir, 'tmp')
  for (const d of [clone, bin, home, temp]) mkdirSync(d)
  git(dir, 'init', '--quiet', '--bare', '-b', 'hupo', origin)
  git(clone, 'init', '--quiet', '-b', 'hupo')
  git(clone, 'remote', 'add', 'origin', origin)
  mkdirSync(path.join(clone, 'hupo'))
  mkdirSync(path.join(clone, 'scripts'))
  writeFileSync(path.join(clone, 'hupo/fly.toml'), 'app = "test"\n')
  for (const f of ['hupo-deploy.sh', 'hupo-deploy-helpers.sh']) copyFileSync(path.join(here, f), path.join(clone, 'scripts', f))
  chmodSync(path.join(clone, 'scripts/hupo-deploy.sh'), 0o755)
  git(clone, 'add', '.')
  git(clone, 'commit', '--quiet', '-m', 'old')
  const old = git(clone, 'rev-parse', 'HEAD')
  git(clone, 'commit', '--quiet', '--allow-empty', '-m', 'new')
  const next = git(clone, 'rev-parse', 'HEAD')
  git(clone, 'push', '--quiet', '-u', 'origin', 'hupo')

  writeFileSync(path.join(dir, 'fake.mjs'), FAKE)
  for (const cmd of ['fly', 'gh', 'curl', 'security', 'sleep']) {
    writeFileSync(path.join(bin, cmd), `#!/bin/sh\nexec "${process.execPath}" "${path.join(dir, 'fake.mjs')}" ${cmd} "$@"\n`)
    chmodSync(path.join(bin, cmd), 0o755)
  }
  writeFileSync(path.join(dir, 'log'), '')
  const state = { live: old, newest: next, oldImage: 'success', backup: 'succeeded', archives: [OLD_ARCHIVE], before: BEFORE, after: BEFORE }
  writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ...state, ...(typeof change === 'function' ? change({ old, next }) : change) }))

  const saved = path.join(home, 'hupo-predeploy')
  return {
    clone, old, next, saved,
    set(more) {
      const file = path.join(dir, 'state.json')
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...more }))
    },
    files: () => (existsSync(saved) ? readdirSync(saved).sort() : []),
    tags: () => git(origin, 'tag').split('\n').filter(Boolean),
    log: () => readFileSync(path.join(dir, 'log'), 'utf8'),
    run(input, ...args) {
      const env = { ...process.env, ...gitEnv, HOME: home, TMPDIR: temp, FAKE_DIR: dir, PATH: `${bin}:${process.env.PATH}` }
      const r = spawnSync(path.join(clone, 'scripts/hupo-deploy.sh'), args, { cwd: dir, input, encoding: 'utf8', env })
      const text = r.stdout + r.stderr
      assert.doesNotMatch(text, /SECRET/, 'a secret or a title was printed')
      const argv = this.log()
      // The region is part of curl's signing option, as in the guide; nothing else is.
      assert.doesNotMatch(argv.replaceAll('aws:amz:SECRET-region:s3', ''), /SECRET/, 'a secret was an argument')
      assert.deepEqual(readdirSync(temp), [], 'temporary files were left')
      return { code: r.status, text }
    },
  }
}

const deploys = (w) => w.log().split('\n').filter((l) => l.startsWith('fly deploy'))
const command = (sha) => `fly deploy -c hupo/fly.toml --image registry.fly.io/hupomnemata:${sha} --ha=false`
// Return once the apps are closed, then the two words.
const GO = '\nSNAPSHOT\nDEPLOY\n'
const CLOSE_APPS = 'Close the app on the phone and every browser tab too, and open none until Check passes.'

test('deploys the newest green image, checks it and pushes the tag', () => {
  const w = world({ after: { ...BEFORE, goals: [] } })
  const { code, text } = w.run(GO)
  assert.equal(code, 0, text)
  assert.deepEqual(deploys(w), [command(w.next)])
  assert.match(text, /5 in total; 3 tasks, 1 projects, 0 notes/)
  assert.match(text, /> goals 0/)
  assert.match(text, /Left to do in the browser/)
  assert.equal(w.tags().length, 1)
  assert.match(w.tags()[0], new RegExp(`^deployed-\\d{8}-${w.next.slice(0, 7)}$`))
  assert.equal(git(w.clone, 'ls-remote', 'origin', `refs/tags/${w.tags()[0]}`).split('\t')[0], w.next)
  assert.deepEqual(w.files(), ['counts-after.txt', 'counts-before.txt', 'images.sh', 'items-before.json', NEW_ARCHIVE])
  assert.equal(readFileSync(path.join(w.saved, 'images.sh'), 'utf8'), `OLD=${w.old}; NEW=${w.next}\n`)
  assert.doesNotMatch(readFileSync(path.join(w.saved, 'items-before.json'), 'utf8'), /SECRET/)
})

test('stops when the backup failed', () => {
  const w = world({ backup: 'failed' })
  const { code, text } = w.run(GO)
  assert.equal(code, 1)
  assert.match(text, /the backup failed: disk full/)
  assert.match(text, /Nothing was deployed/)
  assert.deepEqual(deploys(w), [])
  assert.deepEqual(w.files(), [])
})

test('keeps the deploy when Trash cleanup explains lower counts', () => {
  const w = world({ after: { ...BEFORE, tasks: items('task', 2), comments: [] } })
  const { code, text } = w.run(GO)
  assert.equal(code, 0, text)
  assert.match(text, /lost: 0\nTrash cleanup explains the drop/)
  assert.equal(w.tags().length, 1)
})

test('stops without a tag when items are lost', () => {
  const w = world({ after: { ...BEFORE, tasks: [...items('task', 1), TRASHED] } })
  const { code, text } = w.run(GO)
  assert.equal(code, 1)
  assert.match(text, /lost: 1\n {2}tasks 1/)
  assert.match(text, /items are missing after the deploy/)
  assert.match(text, /hupo-deploy\.sh --back/)
  assert.deepEqual(w.tags(), [])
})

test('sees a kind that is gone from the export', () => {
  const { projects: _, ...after } = BEFORE
  const { code, text } = world({ after }).run(GO)
  assert.equal(code, 1)
  assert.match(text, /lost: 1\n {2}projects 1/)
})

test('refuses when the newest image is already live', () => {
  const w = world(({ next }) => ({ live: next }))
  const { code, text } = w.run(GO)
  assert.equal(code, 1)
  assert.match(text, /already live/)
  assert.doesNotMatch(w.log(), /backups\/run|fly deploy/)
})

test('refuses when the live commit has no green image', () => {
  const w = world({ oldImage: 'failure' })
  const { code, text } = w.run(GO)
  assert.equal(code, 1)
  assert.match(text, /no way back/)
  assert.doesNotMatch(w.log(), /backups\/run|fly deploy/)
})

test('refuses an image older than the live commit', () => {
  const w = world(({ old, next }) => ({ live: next, newest: old }))
  const { code, text } = w.run(GO)
  assert.equal(code, 1)
  assert.match(text, /does not support downgrades/)
})

test('deploys only after DEPLOY is typed, and keeps the earlier way back until then', () => {
  for (const input of ['\nSNAPSHOT\nyes\n', '\nSNAPSHOT\ndeploy\n', '\nSNAPSHOT\n', '\n', '']) {
    const w = world()
    mkdirSync(w.saved)
    writeFileSync(path.join(w.saved, 'images.sh'), 'earlier')
    const { code, text } = w.run(input)
    assert.equal(code, 1)
    assert.match(text, /Nothing was deployed/)
    assert.deepEqual(deploys(w), [])
    assert.deepEqual(w.files(), ['images.sh'])
    assert.equal(readFileSync(path.join(w.saved, 'images.sh'), 'utf8'), 'earlier')
  }
})

test('does not accept DEPLOY before the snapshot is confirmed', () => {
  for (const input of ['\nDEPLOY\n', '\n\nDEPLOY\n', '\nsnapshot\nDEPLOY\n']) {
    const w = world()
    const { code, text } = w.run(input)
    assert.equal(code, 1)
    assert.match(text, /you did not type SNAPSHOT\.\nNothing was deployed/)
    assert.doesNotMatch(text, /Type DEPLOY/)
    assert.deepEqual(deploys(w), [])
    assert.deepEqual(w.files(), [])
  }
})

test('says to close the phone app and the tabs before the backup and in the summary', () => {
  const { code, text } = world().run(GO)
  assert.equal(code, 0, text)
  const [beforeBackup, afterBackup] = text.split('== Backup')
  assert.ok(beforeBackup.includes(CLOSE_APPS))
  assert.ok(afterBackup.split('== Summary')[1].split('== Snapshot')[0].includes(CLOSE_APPS))
  assert.match(afterBackup, /fly volumes snapshots create <volume id> -a hupomnemata[^]*Type SNAPSHOT[^]*Type DEPLOY/)
})

const ADD = (item) => `Add it: security add-generic-password -U -a hupomnemata -s ${item} -w`

test('names every missing Keychain item and how to add it, before anything else', () => {
  const items = Object.keys(SECRETS).filter((name) => name !== 'api-token')
  for (const args of [[], ['--dry-run']]) {
    const w = world({ missing: ['api-token', ...items] })
    const { code, text } = w.run(GO, ...args)
    assert.equal(code, 1)
    assert.match(text, /Missing: the menu bar app token\. Sign in to the menu bar app\./)
    for (const item of items) assert.ok(text.includes(`Missing or empty: ${item}. ${ADD(item)}\n`), item)
    assert.match(text, /Nothing was deployed/)
    assert.deepEqual(w.log().split('\n').filter((l) => l && !l.startsWith('security ')), [])
  }
})

test('stops for one missing or empty backup passphrase or owner password', () => {
  for (const item of ['hupo-backup-passphrase', 'hupo-owner-password']) {
    for (const change of [{ missing: [item] }, { empty: [item] }]) {
      const w = world(change)
      const { code, text } = w.run(GO)
      assert.equal(code, 1)
      assert.equal(text.match(/^Missing/gm).length, 1)
      assert.ok(text.includes(ADD(item)))
      assert.doesNotMatch(w.log(), /^(fly|gh|curl) /m)
    }
  }
})

test('--back does not wait for the passphrase or the owner password', () => {
  const w = world()
  assert.equal(w.run(GO).code, 0)
  w.set({ missing: ['hupo-backup-passphrase', 'hupo-owner-password'] })
  const { code, text } = w.run('BACK\n', '--back')
  assert.equal(code, 0, text)
  assert.match(text, /If the old server does not start[^]*"Way back", step 1, in hupo\/DEPLOY\.md/)
})

test('--dry-run checks everything up to the deploy and changes nothing', () => {
  const w = world()
  const { code, text } = w.run('', '--dry-run')
  assert.equal(code, 0, text)
  assert.match(text, /== Summary/)
  assert.ok(text.includes(CLOSE_APPS))
  assert.doesNotMatch(text, /Type SNAPSHOT/)
  assert.match(text, new RegExp(OLD_ARCHIVE.replaceAll('.', '\\.')))
  assert.match(text, /Nothing was changed/)
  assert.doesNotMatch(w.log(), /POST|fly deploy/)
  assert.deepEqual(w.files(), [])
  assert.deepEqual(w.tags(), [])
})

test('--dry-run says how to update a clone that is behind, and leaves it', () => {
  const w = world()
  git(w.clone, 'reset', '--quiet', '--hard', w.old)
  const { code, text } = w.run('', '--dry-run')
  assert.equal(code, 1)
  assert.match(text, /git switch hupo && git pull/)
  assert.equal(git(w.clone, 'rev-parse', 'HEAD'), w.old)
})

test('updates a clone that is behind, then deploys', () => {
  const w = world()
  git(w.clone, 'reset', '--quiet', '--hard', w.old)
  const { code, text } = w.run(GO)
  assert.equal(code, 0, text)
  assert.equal(git(w.clone, 'rev-parse', 'HEAD'), w.next)
  assert.equal(deploys(w).length, 1)
})

test('stops when fly deploy fails, and names the way back', () => {
  const w = world({ flyFails: true })
  const { code, text } = w.run(GO)
  assert.equal(code, 1)
  assert.match(text, /fly deploy failed/)
  assert.match(text, /hupo-deploy\.sh --back/)
  assert.deepEqual(w.tags(), [])
  assert.ok(w.files().includes(NEW_ARCHIVE))
})

test('--back puts the old image back and prints the restore steps', () => {
  const w = world()
  assert.equal(w.run(GO).code, 0)
  const refused = w.run('no\n', '--back')
  assert.equal(refused.code, 1)
  assert.equal(deploys(w).length, 1)
  const { code, text } = w.run('BACK\n', '--back')
  assert.equal(code, 0, text)
  assert.equal(deploys(w)[1], command(w.old))
  assert.match(text, new RegExp(`Restore from a backup[^]*${NEW_ARCHIVE.replaceAll('.', '\\.')}[^]*dev\\+${w.old.slice(0, 7)}[^]*Type RESTORE`))
  assert.match(text, new RegExp(`git push origin :refs/tags/${w.tags()[0]}`))
})

test('an interrupted deploy names the way back', () => {
  const w = world(({ next }) => ({ interrupt: next }))
  const { code, text } = w.run(GO)
  assert.equal(code, 1)
  assert.match(text, /interrupted[^]*The new image may be live[^]*--back/)
  assert.doesNotMatch(text, /Nothing was deployed/)
  assert.deepEqual(w.tags(), [])
})

test('an interrupted --back says the old image may be live and to restore', () => {
  const w = world(({ old }) => ({ interrupt: old }))
  assert.equal(w.run(GO).code, 0)
  const { code, text } = w.run('BACK\n', '--back')
  assert.equal(code, 1)
  assert.match(text, /interrupted[^]*The old image may be live[^]*--back again, then restore the backup/)
  assert.doesNotMatch(text, /Nothing was deployed/)
})

test('any answer goes on when the menu bar app is closed', () => {
  const { code, text } = world().run('ok\nSNAPSHOT\nDEPLOY\n')
  assert.equal(code, 0, text)
})

test('--back stops when no deploy is saved', () => {
  const w = world()
  assert.equal(w.run('BACK\n', '--back').code, 1)
  assert.deepEqual(deploys(w), [])
})

test('stops when signed out of Fly', () => {
  const { code, text } = world({ flySignedOut: true }).run(GO)
  assert.equal(code, 1)
  assert.match(text, /fly auth login/)
})

// hupo/RECOVER.md has its own commands. These two tests run or read them as written.
const fromRepo = (file) => readFileSync(path.join(here, '..', file), 'utf8')

test('the recovery helpers that serve the real data have the public address', () => {
  // Without it calendar sync rewrites the owner's events without their task link.
  const address = fromRepo('hupo/fly.toml').match(/^\s*OPENTODO_BASE_URL = "([^"]+)"/m)[1]
  const helpers = fromRepo('hupo/RECOVER.md')
    .replace(/\\\n\s*/g, '')
    .split('\n')
    .filter((line) => line.startsWith('fly machine run') && !line.includes('OPENTODO_DATA_DIR='))
  assert.equal(helpers.length, 2)
  for (const helper of helpers) assert.ok(helper.includes(` -e OPENTODO_BASE_URL=${address} `), helper)
})

test('the recovery command that saves the backup secrets never sends an empty one', () => {
  // An empty value clears the stored secret, and backups without a passphrase are not encrypted.
  const block = [...fromRepo('hupo/RECOVER.md').matchAll(/```sh\n([\s\S]*?)```/g)].map((m) => m[1]).find((b) => b.includes('web -X PUT'))
  const sent = (passphrase) => {
    const fakes = [
      `api() { echo '{"settings":{"destination":"s3"},"secrets":{}}'; }`,
      `backup_key() { if [ "$1" = hupo-backup-passphrase ]; then printf %s '${passphrase}'; else printf %s made-up-key; fi; }`,
      'web() { cat; }',
      'JAR=$(mktemp)',
    ]
    return spawnSync('bash', ['-c', [...fakes, block].join('\n')], { encoding: 'utf8' }).stdout
  }
  assert.deepEqual(JSON.parse(sent('made-up')), {
    settings: { destination: 's3' },
    secrets: { s3SecretKey: 'made-up-key', passphrase: 'made-up' },
  })
  assert.equal(sent(''), '')
})
