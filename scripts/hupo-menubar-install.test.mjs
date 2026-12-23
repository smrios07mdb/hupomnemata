// Hupomnemata fork only (not upstream). Runs scripts/hupo-menubar-install.sh against fake node,
// npm, cargo, security, codesign, ps, kill, open and sleep commands, in a temporary clone with a
// temporary home and Applications folder. The fakes come first on PATH, so no test can build,
// sign, quit or replace a real app. Run: node --test scripts/hupo-menubar-install.test.mjs
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = mkdtempSync(path.join(tmpdir(), 'hupo-menubar-install-test-'))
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

const EXE = 'Contents/MacOS/hupomnemata-menubar'

// One fake for every command. state.json is the pretend world; log has one line per call.
const FAKE = `
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const [cmd, ...args] = process.argv.slice(2)
const dir = process.env.FAKE_DIR
const state = JSON.parse(readFileSync(dir + '/state.json', 'utf8'))
const save = () => writeFileSync(dir + '/state.json', JSON.stringify(state))
appendFileSync(dir + '/log', [cmd, ...args].join(' ') + '\\n')
const fail = (message) => { process.stderr.write(message + '\\n'); process.exit(1) }

if (cmd === 'node') console.log(state.nodeVersion)
else if (cmd === 'security') console.log(state.identity ? '  1) ABC "Hupomnemata Local Signing"\\n     1 valid identities found' : '     0 valid identities found')
else if (cmd === 'npm') {
  if (args[0] === 'ci') process.exit(0)
  if (state.buildFails) fail('cargo error')
  if (state.buildsNothing) process.exit(0)
  const bundle = 'src-tauri/target/release/bundle/macos/Hupomnemata.app'
  mkdirSync(bundle + '/Contents/MacOS', { recursive: true })
  writeFileSync(bundle + '/' + ${JSON.stringify(EXE)}, state.build)
} else if (cmd === 'codesign') {
  if (state.badSignature) fail('invalid signature')
} else if (cmd === 'ps') {
  console.log('    1 /sbin/launchd')
  state.running.forEach((p, i) => console.log('  ' + (100 + i) + ' ' + p))
} else if (cmd === 'kill') {
  if (state.stubborn) process.exit(0)
  state.running.splice(Number(args[0]) - 100, 1)
  save()
} else if (cmd === 'open') {
  if (!state.wontStart) { state.running.push(args[0] + '/' + ${JSON.stringify(EXE)}); save() }
} else if (cmd === 'sleep') {
  // Ctrl-C during the wait after the quit: the script gets the signal too.
  if (state.interrupt) { process.kill(process.ppid, 'SIGINT'); process.exit(130) }
}
`

const bundle = (app, content) => {
  mkdirSync(path.join(app, 'Contents/MacOS'), { recursive: true })
  writeFileSync(path.join(app, EXE), content)
}
const content = (app) => readFileSync(path.join(app, EXE), 'utf8')

const plist = (app) => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>net.mdblabs.hupomnemata.menubar</string>
	<key>ProgramArguments</key>
	<array>
		<string>/usr/bin/open</string>
		<string>-a</string>
		<string>${app.replaceAll('&', '&amp;').replaceAll("'", '&apos;')}</string>
	</array>
</dict>
</plist>
`

// A world where version "old" is installed and running and open at login names it.
function world(change = {}) {
  const dir = mkdtempSync(path.join(root, 'case-'))
  const clone = path.join(dir, 'clone')
  const bin = path.join(dir, 'bin')
  // Names that need the plist's escapes and the script's quoting.
  const home = path.join(dir, "home of R&D's")
  const apps = path.join(dir, 'Applications')
  for (const d of [clone, bin, home, apps]) mkdirSync(d)
  git(clone, 'init', '--quiet', '-b', 'hupo')
  for (const d of ['scripts', 'menubar']) mkdirSync(path.join(clone, d))
  writeFileSync(path.join(clone, '.gitignore'), 'target/\n')
  writeFileSync(path.join(clone, 'menubar/package.json'), '{}\n')
  copyFileSync(path.join(here, 'hupo-menubar-install.sh'), path.join(clone, 'scripts/hupo-menubar-install.sh'))
  chmodSync(path.join(clone, 'scripts/hupo-menubar-install.sh'), 0o755)
  git(clone, 'add', '.')
  git(clone, 'commit', '--quiet', '-m', 'one')

  writeFileSync(path.join(dir, 'fake.mjs'), FAKE)
  const shim = (name, text) => {
    writeFileSync(path.join(bin, name), `#!/bin/sh\n${text}\n`)
    chmodSync(path.join(bin, name), 0o755)
  }
  for (const cmd of ['node', 'npm', 'cargo', 'security', 'codesign', 'ps', 'kill', 'open', 'sleep']) {
    shim(cmd, `exec "${process.execPath}" "${path.join(dir, 'fake.mjs')}" ${cmd} "$@"`)
  }
  // mv is real, except for the one move a test makes fail.
  shim('mv', `[ -e "${dir}/mv-fails" ] && case $1 in */incoming) exit 1 ;; esac\nexec /bin/mv "$@"`)

  const app = path.join(home, 'Applications/Hupomnemata.app')
  bundle(app, 'old')
  const login = path.join(home, 'Library/LaunchAgents/net.mdblabs.hupomnemata.menubar.plist')
  mkdirSync(path.dirname(login), { recursive: true })
  writeFileSync(login, plist(app))

  writeFileSync(path.join(dir, 'log'), '')
  const state = { nodeVersion: 'v24.0.0', identity: true, build: 'new', running: [path.join(app, EXE)] }
  writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ...state, ...change }))

  const keep = path.join(home, 'hupo-menubar-previous')
  return {
    dir, clone, bin, home, apps, app, login, keep,
    previous: path.join(keep, 'Hupomnemata.previous'),
    kept: () => (existsSync(keep) ? readdirSync(keep).sort() : []),
    state: () => JSON.parse(readFileSync(path.join(dir, 'state.json'), 'utf8')),
    set(more) {
      writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ...this.state(), ...more }))
    },
    log: () => readFileSync(path.join(dir, 'log'), 'utf8'),
    run(...args) {
      // Only the system folders after the fakes, so that no real node or cargo is found.
      const env = { ...gitEnv, HOME: home, FAKE_DIR: dir, HUPO_APPLICATIONS_DIR: apps, PATH: `${bin}:/usr/bin:/bin` }
      const r = spawnSync(path.join(clone, 'scripts/hupo-menubar-install.sh'), args, { cwd: dir, encoding: 'utf8', env })
      return { code: r.status, text: r.stdout + r.stderr }
    },
  }
}

const untouched = (w) => {
  assert.equal(content(w.app), 'old')
  assert.doesNotMatch(w.log(), /^(kill|open) /m)
}

test('builds, keeps the old app, installs the new one at the same path and starts it', () => {
  const w = world()
  const { code, text } = w.run()
  assert.equal(code, 0, text)
  assert.equal(content(w.app), 'new')
  assert.equal(content(w.previous), 'old')
  assert.deepEqual(w.kept(), ['Hupomnemata.previous', 'path'])
  assert.deepEqual(w.state().running, [path.join(w.app, EXE)])
  assert.match(w.log(), /npm ci[^]*npm run build[^]*codesign --verify --deep --strict[^]*kill 100[^]*sleep 5[^]*open /)
})

test('keeps only the app from before the last install', () => {
  const w = world()
  assert.equal(w.run().code, 0)
  w.set({ build: 'newer' })
  const { code, text } = w.run()
  assert.equal(code, 0, text)
  assert.equal(content(w.app), 'newer')
  assert.equal(content(w.previous), 'new')
  assert.deepEqual(w.kept(), ['Hupomnemata.previous', 'path'])
})

test('--back puts the kept app back, without build tools or a clean clone', () => {
  const w = world()
  assert.equal(w.run().code, 0)
  rmSync(path.join(w.bin, 'cargo'))
  writeFileSync(path.join(w.clone, 'menubar/package.json'), 'changed\n')
  const { code, text } = w.run('--back')
  assert.equal(code, 0, text)
  assert.equal(content(w.app), 'old')
  assert.deepEqual(w.kept(), ['path'])
  assert.deepEqual(w.state().running, [path.join(w.app, EXE)])
  const again = w.run('--back')
  assert.equal(again.code, 1)
  assert.match(again.text, /no earlier app is kept[^]*Nothing was replaced/)
})

test('--back restores an app that an install left missing', () => {
  const w = world()
  assert.equal(w.run().code, 0)
  rmSync(w.app, { recursive: true })
  w.set({ running: [] })
  const install = w.run()
  assert.equal(install.code, 1)
  assert.match(install.text, /is not there[^]*--back/)
  const { code, text } = w.run('--back')
  assert.equal(code, 0, text)
  assert.equal(content(w.app), 'old')
})

test('--dry-run checks and builds, and replaces nothing', () => {
  const w = world()
  const { code, text } = w.run('--dry-run')
  assert.equal(code, 0, text)
  assert.match(text, /it would replace .*Hupomnemata\.app\. Nothing was replaced/)
  assert.match(w.log(), /npm run build[^]*codesign --verify/)
  untouched(w)
  assert.deepEqual(w.kept(), [])
})

test('uses the Applications folder when there is no open-at-login file', () => {
  const w = world({ running: [] })
  rmSync(w.login)
  rmSync(w.app, { recursive: true })
  const target = path.join(w.apps, 'Hupomnemata.app')
  const { code, text } = w.run()
  assert.equal(code, 0, text)
  assert.equal(content(target), 'new')
  assert.match(text, /there was no app before/)
  assert.deepEqual(w.kept(), [])
})

test('does not add a second copy when open at login is off', () => {
  const w = world()
  rmSync(w.login)
  const { code, text } = w.run()
  assert.equal(code, 1)
  assert.match(text, /open at login is off[^]*Turn it on[^]*Nothing was replaced/)
  untouched(w)
})

test('each failed check says the fix and builds nothing', () => {
  const cases = [
    [(w) => w.set({ nodeVersion: 'v26.1.0' }), /not Node 24.*export PATH=/],
    [(w) => rmSync(path.join(w.bin, 'cargo')), /cargo is not on PATH.*export PATH=/],
    [(w) => w.set({ identity: false }), /no valid 'Hupomnemata Local Signing'.*make-signing-cert\.sh/],
    [(w) => git(w.clone, 'switch', '--quiet', '-c', 'other'), /on other, not hupo.*git switch hupo/],
    [(w) => writeFileSync(path.join(w.clone, 'stray'), 'x'), /not clean[^]*stray/],
    [(w) => writeFileSync(w.login, 'nothing'), /does not name one app.*Settings/],
    [(w) => writeFileSync(w.login, plist('/x/src-tauri/target/release/Hupomnemata.app')), /names a test build/],
    [(w) => w.set({ running: ['/elsewhere/' + EXE] }), /another copy of the app is running.*Quit it/],
  ]
  for (const [spoil, message] of cases) {
    const w = world()
    spoil(w)
    const { code, text } = w.run()
    assert.equal(code, 1, text)
    assert.match(text, message)
    assert.match(text, /Nothing was replaced/)
    assert.doesNotMatch(w.log(), /npm/)
    untouched(w)
  }
})

test('replaces nothing when the build or its signature fails', () => {
  const cases = [
    [{ buildFails: true }, /the build failed/],
    [{ buildsNothing: true }, /the build made no app/],
    [{ badSignature: true }, /signature is not good/],
  ]
  for (const [change, message] of cases) {
    const w = world(change)
    // An older bundle in the build folder must not be installed in its place.
    bundle(path.join(w.clone, 'menubar/src-tauri/target/release/bundle/macos/Hupomnemata.app'), 'stale')
    const { code, text } = w.run()
    assert.equal(code, 1)
    assert.match(text, message)
    assert.match(text, /Nothing was replaced/)
    untouched(w)
  }
})

test('replaces nothing when the app does not quit', () => {
  const w = world({ stubborn: true })
  const { code, text } = w.run()
  assert.equal(code, 1)
  assert.match(text, /still running[^]*Nothing was replaced/)
  assert.equal(content(w.app), 'old')
})

test('puts the old app back when the new one cannot be moved in', () => {
  const w = world()
  writeFileSync(path.join(w.dir, 'mv-fails'), '')
  const { code, text } = w.run()
  assert.equal(code, 1)
  assert.match(text, /could not be put in place[^]*Nothing was replaced[^]*To open it/)
  assert.equal(content(w.app), 'old')
})

test('says the app was replaced, and how to go back, when the new one does not start', () => {
  const w = world({ wontStart: true })
  const { code, text } = w.run()
  assert.equal(code, 1)
  assert.match(text, /did not start[^]*The app was replaced[^]*--back/)
  assert.equal(content(w.previous), 'old')
})

test('an interrupted run says that nothing was replaced', () => {
  const w = world({ interrupt: true })
  const { code, text } = w.run()
  assert.equal(code, 1)
  assert.match(text, /interrupted[^]*Nothing was replaced/)
  assert.equal(content(w.app), 'old')
})
