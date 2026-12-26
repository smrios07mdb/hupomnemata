// Hupomnemata fork only (not upstream). Audits the menu bar app's dependencies: npm audit
// (what ships, not the build tools) and cargo audit on its Cargo.lock. Run weekly by
// .github/workflows/hupo-upstream.yml; by hand, with cargo-audit installed:
// (cd scripts/hupo-audit && npm ci) && node scripts/hupo-audit/audit.mjs
// It exits 1 (a red run) on a high or critical finding, or when it cannot tell. A finding
// nobody has rated is listed and stays green: half of the Rust advisories have no rating.
import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import cvss from 'ae-cvss-calculator'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const RANK = ['critical', 'high', 'moderate', 'low', 'info', 'none', 'no rating']
const isRed = (f) => f.severity === 'critical' || f.severity === 'high'

// cargo audit gives the CVSS vector only, so the score and its band are worked out here.
export function severityOf(vector) {
  if (!vector) return 'no rating'
  const scores = cvss.fromVector(vector)?.calculateScores()
  const score = scores?.base ?? scores?.overall
  if (!(score >= 0 && score <= 10)) throw new Error(`cannot score ${vector}`)
  if (score >= 9) return 'critical'
  if (score >= 7) return 'high'
  if (score >= 4) return 'moderate'
  return score > 0 ? 'low' : 'none'
}

export function npmFindings(report) {
  if (!report?.auditReportVersion || !report.vulnerabilities) {
    throw new Error(`npm audit gave no report: ${report?.message ?? report?.error?.summary ?? 'unknown error'}`)
  }
  return Object.values(report.vulnerabilities).map((v) => {
    if (!RANK.includes(v.severity)) throw new Error(`npm audit gave an unknown severity: ${v.severity}`)
    // "via" holds the advisories, or the names of the packages the problem comes through.
    const urls = v.via.filter((x) => x.url).map((x) => `[${x.url.split('/').pop()}](${x.url})`)
    return { source: 'npm', name: v.name, severity: v.severity, advisory: urls.join(', ') || `via ${v.via.join(', ')}` }
  })
}

export function cargoFindings(report) {
  const list = report?.vulnerabilities?.list
  if (!Array.isArray(list)) throw new Error('cargo audit gave no report')
  return list.map(({ advisory, package: pkg }) => ({
    source: 'cargo',
    name: `${pkg.name} ${pkg.version}`,
    severity: severityOf(advisory.cvss),
    advisory: `[${advisory.id}](https://rustsec.org/advisories/${advisory.id})`,
  }))
}

// Unmaintained, unsound and yanked crates. Named for the reader, never red.
export function cargoNotices(report) {
  return Object.entries(report?.warnings ?? {}).flatMap(([kind, list]) =>
    list.length ? [`${kind}: ${list.map((w) => w.package.name).join(', ')}`] : [],
  )
}

export function summarize(findings, notices, errors) {
  const red = findings.filter(isRed)
  const unrated = findings.filter((f) => f.severity === 'no rating')
  const names = (list) => [...new Set(list.map((f) => f.name))].join(', ')
  const lines = ['## Menu bar dependencies', '']
  if (red.length) lines.push(`**Red: high or critical findings in ${names(red)}.**`)
  else if (errors.length) lines.push('**Red: the audit did not finish, so it cannot say.**')
  else lines.push('**Green: no high or critical findings.**')
  if (unrated.length) lines.push('', `No rating, so how serious is unknown: ${names(unrated)}.`)
  for (const error of errors) lines.push('', `Could not check: ${error}`)
  if (findings.length) {
    lines.push('', '| Package | From | Severity | Advisory |', '| --- | --- | --- | --- |')
    for (const f of [...findings].sort((a, b) => RANK.indexOf(a.severity) - RANK.indexOf(b.severity))) {
      lines.push(`| ${f.name} | ${f.source} | ${f.severity} | ${f.advisory} |`)
    }
  }
  if (notices.length) lines.push('', `Also noted, never red: ${notices.join('; ')}.`)
  return { failed: red.length > 0 || errors.length > 0, text: `${lines.join('\n')}\n` }
}

// Both tools exit 1 when they find something, so the report, not the exit code, says what happened.
function reportOf(command, args, cwd) {
  const run = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 300_000, maxBuffer: 64 * 1024 * 1024 })
  if (run.error) throw new Error(`${command} did not run: ${run.error.message}`)
  try {
    return JSON.parse(run.stdout)
  } catch {
    throw new Error(`${command} gave no report: ${run.stderr.trim().split('\n').pop()}`)
  }
}

export function audit(root = ROOT) {
  const findings = []
  const notices = []
  const errors = []
  const attempt = (check) => {
    try {
      check()
    } catch (e) {
      errors.push(e.message)
    }
  }
  attempt(() => {
    const args = ['audit', '--omit=dev', '--package-lock-only', '--json']
    findings.push(...npmFindings(reportOf('npm', args, `${root}menubar`)))
  })
  attempt(() => {
    const args = ['audit', '--file', 'menubar/src-tauri/Cargo.lock', '--json']
    const report = reportOf('cargo-audit', args, root)
    findings.push(...cargoFindings(report))
    notices.push(...cargoNotices(report))
  })
  return summarize(findings, notices, errors)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { failed, text } = audit()
  console.log(text)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text)
  process.exitCode = failed ? 1 : 0
}
