// Hupomnemata fork only (not upstream). The menu bar audit against saved reports and fake
// npm and cargo-audit commands: it calls nothing outside this machine.
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { audit, cargoFindings, npmFindings, severityOf, summarize } from './audit.mjs'

const clean = { auditReportVersion: 2, vulnerabilities: {} }
const npmHigh = {
  auditReportVersion: 2,
  vulnerabilities: {
    sonner: { name: 'sonner', severity: 'high', via: [{ url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc' }] },
    react: { name: 'react', severity: 'low', via: ['sonner'] },
  },
}
const vuln = (name, cvss) => ({ advisory: { id: 'RUSTSEC-2026-0001', cvss }, package: { name, version: '1.0.0' } })
const cargo = (...list) => ({ vulnerabilities: { list }, warnings: {} })

const MEDIUM = 'CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:H/A:N'
const CRITICAL = 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H'

test('a CVSS vector of each version gets its band', () => {
  assert.equal(severityOf(MEDIUM), 'moderate')
  assert.equal(severityOf(CRITICAL), 'critical')
  assert.equal(severityOf('CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N'), 'high')
  assert.equal(severityOf('CVSS:4.0/AV:N/AC:L/AT:P/PR:L/UI:N/VC:H/VI:H/VA:H/SC:H/SI:H/SA:H'), 'critical')
  assert.equal(severityOf('CVSS:4.0/AV:N/AC:H/AT:P/PR:L/UI:N/VC:L/VI:N/VA:N/SC:L/SI:N/SA:N'), 'low')
  assert.equal(severityOf(null), 'no rating')
  assert.throws(() => severityOf('CVSS:9.9/nonsense'))
})

test('high and critical are red, with the package names', () => {
  const { failed, text } = summarize([...npmFindings(npmHigh), ...cargoFindings(cargo(vuln('url', CRITICAL)))], [], [])
  assert.equal(failed, true)
  assert.match(text, /Red: high or critical findings in sonner, url 1\.0\.0\./)
  assert.match(text, /\| react \| npm \| low \| via sonner \|/)
})

test('moderate and unrated findings are listed and stay green', () => {
  const found = cargoFindings(cargo(vuln('cookie', MEDIUM), vuln('serde_json', null)))
  const { failed, text } = summarize(found, ['unsound: glib'], [])
  assert.equal(failed, false)
  assert.match(text, /Green/)
  assert.match(text, /how serious is unknown: serde_json 1\.0\.0\./)
  assert.match(text, /cookie 1\.0\.0 \| cargo \| moderate/)
  assert.match(text, /unsound: glib/)
})

test('a report that is not one is refused', () => {
  assert.throws(() => npmFindings({ message: 'request failed' }), /request failed/)
  assert.throws(() => cargoFindings({}))
})

// Runs audit() with fake commands first on PATH.
function withFakes(fakes, check) {
  const dir = mkdtempSync(path.join(tmpdir(), 'hupo-audit-'))
  const saved = process.env.PATH
  try {
    mkdirSync(path.join(dir, 'menubar'))
    for (const [name, script] of Object.entries(fakes)) {
      writeFileSync(path.join(dir, name), `#!/bin/sh\n${script}\n`)
      chmodSync(path.join(dir, name), 0o755)
    }
    process.env.PATH = dir
    check(audit(`${dir}/`))
  } finally {
    process.env.PATH = saved
    rmSync(dir, { recursive: true, force: true })
  }
}

const says = (report, code = 0) => `printf '%s' '${JSON.stringify(report)}'\nexit ${code}`

test('both tools clean is green', () => {
  withFakes({ npm: says(clean), 'cargo-audit': says(cargo()) }, ({ failed }) => assert.equal(failed, false))
})

test('a tool that exits 1 with findings is read, not treated as broken', () => {
  withFakes({ npm: says(npmHigh, 1), 'cargo-audit': says(cargo(vuln('cookie', MEDIUM)), 1) }, ({ failed, text }) => {
    assert.equal(failed, true)
    assert.match(text, /findings in sonner\./)
    assert.match(text, /cookie/)
  })
})

test('a tool that fails is red, and the other one is still reported', () => {
  withFakes({ npm: says(clean), 'cargo-audit': 'echo "cannot fetch advisory database" >&2\nexit 2' }, ({ failed, text }) => {
    assert.equal(failed, true)
    assert.match(text, /did not finish/)
    assert.match(text, /cannot fetch advisory database/)
  })
  withFakes({ 'cargo-audit': says(cargo(vuln('url', null))) }, ({ failed, text }) => {
    assert.equal(failed, true)
    assert.match(text, /npm did not run/)
    assert.match(text, /url 1\.0\.0/)
  })
})
