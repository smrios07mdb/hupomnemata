// Hupomnemata fork only (not upstream). Says whether the live server answers, whether the
// daily backup reached the backup store and whether the Mac's monthly restore test still
// passes (scripts/hupo-restore-test.sh pushes a restore-ok-<date> tag). Run daily by .github/workflows/hupo-watch.yml;
// it exits 1 (a red run, which GitHub emails) on any failure.
//
// The store's key can only list file names: nothing here downloads a file. The log is
// public, so it prints ages, sizes and status codes only, never an address, a bucket name,
// a file name or a raw error message.
import { execFile } from 'node:child_process'
import { createHash, createHmac } from 'node:crypto'
import { appendFileSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

// The folder the server writes its backups to (HUPOMNEMATA.md, "Deploy").
const PREFIX = 'hupomnemata/'
const MAX_AGE_HOURS = 26
const MIN_SIZE_RATIO = 0.5
// A month, and 9 days for a Mac that was off.
const MAX_RESTORE_DAYS = 40
const TRIES = 3
const RETRY_MS = 30_000
const TIMEOUT_MS = 20_000
const ARCHIVE = /^opentodo-[^/]*\.tar\.gz\.enc$/
const SECRETS = ['HUPO_WATCH_S3_ENDPOINT', 'HUPO_WATCH_S3_BUCKET', 'HUPO_WATCH_S3_KEY_ID', 'HUPO_WATCH_S3_KEY']

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const hmac = (key, data) => createHmac('sha256', key).update(data).digest()
const encode = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

// Why a request failed, without the address that Node puts in its messages.
function reason(err) {
  if (err.name === 'TimeoutError') return `no answer in ${TIMEOUT_MS / 1000} seconds`
  const code = err.cause?.code
  return /^[A-Z0-9_]+$/.test(code ?? '') ? code : 'network error'
}

export function liveAddress(flyToml) {
  const m = flyToml.match(/^\s*OPENTODO_BASE_URL\s*=\s*"([^"]+)"/m)
  if (!m) throw new Error('hupo/fly.toml names no address')
  return m[1].replace(/\/+$/, '')
}

// null when the server is up, else what the last try saw.
export async function checkHealth(address, { fetch = globalThis.fetch, wait = sleep } = {}) {
  let problem
  for (let i = 0; i < TRIES; i++) {
    if (i) await wait(RETRY_MS)
    try {
      const res = await fetch(`${address}/healthz`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      const body = await res.text()
      if (!res.ok) problem = `HTTP ${res.status}`
      else if (statusOf(body) !== 'ok') problem = 'the answer does not say status ok'
      else return null
    } catch (err) {
      problem = reason(err)
    }
  }
  return problem
}

function statusOf(body) {
  try {
    return JSON.parse(body)?.status
  } catch {
    return undefined
  }
}

// AWS Signature Version 4 for a request with no body.
export function sign(url, { keyId, key, region, now }) {
  const date = now.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const payload = sha256('')
  const query = [...url.searchParams]
    .map(([k, v]) => `${encode(k)}=${encode(v)}`)
    .sort()
    .join('&')
  const signed = 'host;x-amz-content-sha256;x-amz-date'
  const headers = `host:${url.host}\nx-amz-content-sha256:${payload}\nx-amz-date:${date}\n`
  const request = ['GET', url.pathname, query, headers, signed, payload].join('\n')
  const scope = `${date.slice(0, 8)}/${region}/s3/aws4_request`
  const signingKey = [date.slice(0, 8), region, 's3', 'aws4_request'].reduce(hmac, `AWS4${key}`)
  const signature = hmac(signingKey, ['AWS4-HMAC-SHA256', date, scope, sha256(request)].join('\n')).toString('hex')
  return {
    'x-amz-content-sha256': payload,
    'x-amz-date': date,
    authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`,
  }
}

const unescapeXML = (s) =>
  s.replace(/&(lt|gt|quot|apos|amp);/g, (_, name) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[name])
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))
  return m && unescapeXML(m[1])
}

// One page of a ListObjectsV2 answer.
export function parseListing(xml) {
  if (!/<ListBucketResult[\s>]/.test(xml) || !xml.includes('</ListBucketResult>')) {
    throw new Error('the store did not answer with a file list')
  }
  const files = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(([, entry]) => {
    const file = { key: tag(entry, 'Key'), modified: Date.parse(tag(entry, 'LastModified')), size: Number(tag(entry, 'Size') ?? NaN) }
    if (!file.key || Number.isNaN(file.modified) || Number.isNaN(file.size)) {
      throw new Error('the file list has an entry this check cannot read')
    }
    return file
  })
  const truncated = tag(xml, 'IsTruncated') === 'true'
  const next = truncated ? tag(xml, 'NextContinuationToken') : null
  if (truncated && !next) throw new Error('the file list is cut off')
  return { files, next }
}

export async function listFiles(env, { fetch = globalThis.fetch, now = new Date() } = {}) {
  const missing = SECRETS.filter((name) => !env[name]?.trim())
  if (missing.length) throw new Error(`not set: ${missing.join(', ')} (run hupo/make-watch-key.sh)`)
  const [endpoint, bucket, keyId, key] = SECRETS.map((name) => env[name].trim())
  const host = endpoint.replace(/^https:\/\//, '').replace(/\/+$/, '')
  const region = host.match(/^s3\.([a-z0-9-]+)\.[a-z0-9.-]+$/)?.[1]
  if (!region) throw new Error('HUPO_WATCH_S3_ENDPOINT is not an https://s3.<region>.<domain> address')

  const files = []
  let token = null
  for (let page = 0; page < 100; page++) {
    const query = [['list-type', '2'], ['prefix', PREFIX], ...(token ? [['continuation-token', token]] : [])]
    const url = new URL(`https://${host}/${encode(bucket)}?${query.map((p) => p.map(encode).join('=')).join('&')}`)
    let res, body
    try {
      res = await fetch(url, { headers: sign(url, { keyId, key, region, now }), signal: AbortSignal.timeout(TIMEOUT_MS) })
      body = await res.text()
    } catch (err) {
      throw new Error(`the store could not be reached: ${reason(err)}`)
    }
    if (!res.ok) {
      // The store's message can name the bucket; its error code cannot.
      const code = tag(body, 'Code')
      throw new Error(`the store refused the list: HTTP ${res.status}${/^[A-Za-z]+$/.test(code ?? '') ? ` ${code}` : ''}`)
    }
    const found = parseListing(body)
    files.push(...found.files)
    token = found.next
    if (!token) return files
  }
  throw new Error('the file list does not end')
}

const hours = (ms) => `${(ms / 3_600_000).toFixed(1)} hours`
const size = (bytes) => (bytes < 1_000_000 ? `${(bytes / 1000).toFixed(1)} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`)

// Judges the newest backup by its age and by the size of the one before it.
export function judgeBackups(files, now = new Date()) {
  const backups = files
    .filter((f) => f.key.startsWith(PREFIX) && ARCHIVE.test(f.key.slice(PREFIX.length)))
    .sort((a, b) => b.modified - a.modified || b.key.localeCompare(a.key))
  const [newest, previous] = backups
  if (!newest) return { lines: [], failures: ['there is no backup in the store'] }
  const describe = (f) => `${hours(now - f.modified)} old, ${size(f.size)}`
  const lines = [`Newest backup: ${describe(newest)}.`]
  lines.push(previous ? `The one before: ${describe(previous)}.` : 'No earlier backup to compare its size with.')
  const failures = []
  if (now - newest.modified >= MAX_AGE_HOURS * 3_600_000) {
    failures.push(`the newest backup is ${hours(now - newest.modified)} old; the limit is ${MAX_AGE_HOURS}`)
  }
  if (!newest.size) failures.push('the newest backup is empty')
  else if (previous && newest.size < previous.size * MIN_SIZE_RATIO) {
    failures.push(`the newest backup is ${size(newest.size)}, less than half of the ${size(previous.size)} before it`)
  }
  return { lines, failures }
}

// The restore-ok tags on GitHub, as `git ls-remote` prints them. Its error can hold a path.
async function listRestoreTags() {
  const cwd = path.dirname(fileURLToPath(import.meta.url))
  const args = ['ls-remote', '--tags', 'origin', 'refs/tags/restore-ok-*']
  try {
    return (await promisify(execFile)('git', args, { cwd, timeout: TIMEOUT_MS })).stdout
  } catch {
    throw new Error('GitHub did not list the tags')
  }
}

// Judges the newest restore test. Green until the first one: the job may not be installed yet.
export function judgeRestores(listing, now = new Date()) {
  const days = [...listing.matchAll(/\trefs\/tags\/restore-ok-(\d{4})(\d{2})(\d{2})$/gm)]
    .map(([, y, m, d]) => Date.parse(`${y}-${m}-${d}T00:00:00Z`))
    .filter((day) => day <= now) // also drops a date that does not exist
  if (!days.length) return { lines: ['No restore test has passed yet.'], failures: [] }
  const age = Math.floor((now - Math.max(...days)) / 86_400_000)
  if (age <= MAX_RESTORE_DAYS) return { lines: [`The last good restore test: ${age} days ago.`], failures: [] }
  const problem = `the last good restore test was ${age} days ago; the limit is ${MAX_RESTORE_DAYS}`
  return { lines: [], failures: [`${problem}. On the Mac, run scripts/hupo-restore-test.sh to see why`] }
}

// Every check runs, so a server that is down does not hide a missed backup.
export async function watch({ env = process.env, fetch = globalThis.fetch, wait = sleep, now = new Date(), flyToml, restoreTags = listRestoreTags } = {}) {
  const lines = []
  const failures = []
  try {
    const toml = flyToml ?? readFileSync(new URL('../hupo/fly.toml', import.meta.url), 'utf8')
    const problem = await checkHealth(liveAddress(toml), { fetch, wait })
    if (problem) failures.push(`the server is down after ${TRIES} tries: ${problem}`)
    else lines.push('The server is up.')
  } catch (err) {
    failures.push(`the server could not be checked: ${err.message}`)
  }
  try {
    const found = judgeBackups(await listFiles(env, { fetch, now }), now)
    lines.push(...found.lines)
    failures.push(...found.failures)
  } catch (err) {
    failures.push(`the backups could not be checked: ${err.message}`)
  }
  try {
    const found = judgeRestores(await restoreTags(), now)
    lines.push(...found.lines)
    failures.push(...found.failures)
  } catch (err) {
    failures.push(`the restore test could not be checked: ${err.message}`)
  }
  const summary = [...lines, ...failures.map((f) => `FAILED: ${f}.`)].join('\n\n') + '\n'
  return { red: failures.length > 0, summary }
}

// Actions hides the secrets as stored; this also hides the endpoint without its https://.
function maskSecrets(env) {
  if (env.GITHUB_ACTIONS !== 'true') return
  const values = SECRETS.map((name) => env[name]?.trim()).filter(Boolean)
  const host = env.HUPO_WATCH_S3_ENDPOINT?.trim().replace(/^https:\/\//, '').replace(/\/+$/, '')
  for (const value of new Set([...values, host].filter(Boolean))) console.log(`::add-mask::${value}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  maskSecrets(process.env)
  const { red, summary } = await watch()
  process.stdout.write(summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
  process.exitCode = red ? 1 : 0
}
