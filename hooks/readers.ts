// Reading each service's usage, the same on Windows, macOS and Linux: files through $.fs,
// requests through $.http.fetch. Only the Antigravity sign-in, kept in the system's secret store,
// is read by a program of that system (Credential Manager, Keychain, Secret Service).
import type { EngineInterface } from 'claude-code'

import type { QuotaGroup, Service, Usage, Window } from '../types'

type Os = 'windows' | 'mac' | 'linux'

const CODEX_USAGE = 'https://chatgpt.com/backend-api/wham/usage'
const CODEX_RESETS = 'https://chatgpt.com/backend-api/wham/rate-limit-reset-credits'
const GEMINI_SUMMARY = 'https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary'
// The daily host lists the Gemini group only for a client that names itself the hub, version 2.
const GEMINI_UA = 'antigravity/hub/2.36.0 (aidev_client; os_type={os}; arch={arch})'
// go-keyring keeps the Antigravity sign-in under service "gemini", account "antigravity"
// (on Windows, the Credential Manager target "gemini:antigravity").
const KEYRING_SERVICE = 'gemini'
const KEYRING_ACCOUNT = 'antigravity'

type Json = Record<string, unknown>

function obj(x: unknown): Json {
  return x !== null && typeof x === 'object' ? (x as Json) : {}
}

function num(x: unknown): number | null {
  return typeof x === 'number' && Number.isFinite(x) ? x : null
}

function str(x: unknown): string | undefined {
  return typeof x === 'string' && x !== '' ? x : undefined
}

function toUnix(iso: unknown): number | null {
  if (typeof iso !== 'string' || iso === '') return null
  const t = Date.parse(iso)
  return Number.isFinite(t) ? Math.floor(t / 1000) : null
}

function win(used: number, resetsAt: number | null): Window {
  return { used, resetsAt }
}

function fail(code: string): Service {
  return { error: code }
}

export async function osOf($: EngineInterface): Promise<Os> {
  const { sysname } = await $.session.machine()
  if (/windows/i.test(sysname)) return 'windows'
  if (/darwin/i.test(sysname)) return 'mac'
  return 'linux'
}

async function homeDir($: EngineInterface, os: Os): Promise<string> {
  const home = (await $.env.get('HOME')) ?? (os === 'windows' ? await $.env.get('USERPROFILE') : undefined)
  if (!home) throw new Error('no home folder')
  return home.replace(/\\/g, '/')
}

function decodeBase64(b64: string): string {
  const bin = atob(b64.trim())
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

/** The local time's offset from UTC in minutes, as this computer keeps it. */
export async function localOffsetMinutes($: EngineInterface, os: Os, root: string): Promise<number> {
  try {
    if (os === 'windows') {
      const r = await $.process.run(
        ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', `${root}/scripts/tz-win.ps1`],
        { timeoutMs: 20_000 },
      )
      const n = Number(r.stdout.trim())
      return Number.isFinite(n) ? n : 0
    }
    const r = await $.process.run(['date', '+%z'], { timeoutMs: 5_000 })
    const m = /^([+-])(\d\d)(\d\d)/.exec(r.stdout.trim())
    if (!m) return 0
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]))
  } catch {
    return 0
  }
}

// --- Codex ---

/** Codex: live from chatgpt.com with the Codex CLI's sign-in; else the last limits a session logged. */
export async function readCodex($: EngineInterface, os: Os, now: number): Promise<Service> {
  let home: string
  try {
    home = await homeDir($, os)
  } catch {
    return fail('no-codex-data')
  }
  const live = await readCodexLive($, home).catch(() => null)
  if (live) return live
  const logged = await readCodexLog($, home, now).catch(() => null)
  return logged ?? fail('no-codex-data')
}

async function readCodexLive($: EngineInterface, home: string): Promise<Service | null> {
  const auth = obj(JSON.parse(await $.fs.read(`${home}/.codex/auth.json`)))
  const tokens = obj(auth.tokens)
  const token = str(tokens.access_token)
  if (!token) return null
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, 'User-Agent': 'codex_cli_rs' }
  const account = str(tokens.account_id)
  if (account) headers['ChatGPT-Account-Id'] = account

  const res = await $.http.fetch(CODEX_USAGE, { headers })
  if (!res.ok) return null
  const u = obj(JSON.parse(res.text))
  const limit = obj(u.rate_limit)
  const window = (x: unknown): Window | null => {
    const w = obj(x)
    const used = num(w.used_percent)
    return used === null ? null : win(used / 100, num(w.reset_at))
  }
  const service: Service = {
    h5: window(limit.primary_window),
    week: window(limit.secondary_window),
    source: 'live',
    plan: str(u.plan_type),
    account: str(u.email),
    limitReached: limit.limit_reached === true,
    resets: null,
  }

  const counts = obj(u.rate_limit_reset_credits)
  try {
    const c = await $.http.fetch(CODEX_RESETS, { headers })
    if (c.ok) {
      const credits = (obj(JSON.parse(c.text)).credits as unknown[] | undefined) ?? []
      const list = credits
        .map(obj)
        .filter(x => x.status === 'available')
        .map(x => ({ title: str(x.title) ?? '', expiresAt: toUnix(x.expires_at) }))
        .sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity))
      service.resets = { count: num(counts.available_count) ?? list.length, usableNow: num(counts.applicable_available_count) ?? 0, list }
    }
  } catch {
    // the passes are a detail; the limits stand without them
  }
  return service
}

/** The newest sessions' logs under ~/.codex/sessions/YYYY/MM/DD, read from their ends. */
async function readCodexLog($: EngineInterface, home: string, now: number): Promise<Service | null> {
  const root = `${home}/.codex/sessions`
  const newestDirs = async (path: string) =>
    (await $.fs.list(path)).filter(e => e.kind === 'dir').map(e => e.name).sort().reverse()
  const files: { path: string; mtime: number; size: number }[] = []
  outer: for (const y of await newestDirs(root)) {
    for (const m of await newestDirs(`${root}/${y}`)) {
      for (const d of await newestDirs(`${root}/${y}/${m}`)) {
        const dir = `${root}/${y}/${m}/${d}`
        for (const e of await $.fs.list(dir)) {
          if (e.kind === 'file' && e.name.endsWith('.jsonl')) files.push({ path: `${dir}/${e.name}`, mtime: e.mtimeMs, size: e.size })
        }
        if (files.length >= 5) break outer
      }
    }
  }
  files.sort((a, b) => b.mtime - a.mtime)
  for (const f of files.slice(0, 5)) {
    const take = Math.min(f.size, 400_000)
    const text = await $.fs.read(f.path, { offset: f.size - take, length: take })
    const lines = text.split('\n')
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i] ?? ''
      if (!line.includes('"rate_limits":{') || !line.includes('"primary"')) continue
      try {
        const limits = obj(obj(obj(JSON.parse(line)).payload).rate_limits)
        const window = (x: unknown): Window | null => {
          const w = obj(x)
          const used = num(w.used_percent)
          if (used === null) return null
          const resetsAt = num(w.resets_at)
          return resetsAt !== null && resetsAt < now ? win(0, null) : win(used / 100, resetsAt)
        }
        return { h5: window(limits.primary), week: window(limits.secondary), source: 'log' }
      } catch {
        // a cut line; look further up
      }
    }
  }
  return null
}

// --- Gemini (Antigravity) ---

/** The Antigravity sign-in as the go-keyring library stores it, read by the system's own tool. */
async function readKeyring($: EngineInterface, os: Os, root: string): Promise<Json | null> {
  let raw = ''
  if (os === 'windows') {
    const r = await $.process.run(
      ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', `${root}/scripts/cred-win.ps1`],
      { timeoutMs: 30_000 },
    )
    if (r.exitCode !== 0 || r.stdout.trim() === '') return null
    raw = decodeBase64(r.stdout.trim())
  } else if (os === 'mac') {
    const r = await $.process.run(['security', 'find-generic-password', '-s', KEYRING_SERVICE, '-a', KEYRING_ACCOUNT, '-w'], { timeoutMs: 15_000 })
    if (r.exitCode !== 0) return null
    raw = r.stdout.trim()
  } else {
    const r = await $.process.run(['secret-tool', 'lookup', 'service', KEYRING_SERVICE, 'username', KEYRING_ACCOUNT], { timeoutMs: 15_000 })
    if (r.exitCode !== 0) return null
    raw = r.stdout.trim()
  }
  // go-keyring wraps values on macOS: base64 or hex behind a marker.
  if (raw.startsWith('go-keyring-base64:')) raw = decodeBase64(raw.slice('go-keyring-base64:'.length))
  else if (raw.startsWith('go-keyring-encoded:')) {
    const hex = raw.slice('go-keyring-encoded:'.length)
    raw = new TextDecoder().decode(new Uint8Array((hex.match(/../g) ?? []).map(h => parseInt(h, 16))))
  }
  try {
    return obj(JSON.parse(raw))
  } catch {
    return null
  }
}

/** Asks the agy CLI to list its models, which renews a stale sign-in (no model is called). */
async function renewSignIn($: EngineInterface, os: Os): Promise<void> {
  const candidates: string[][] = []
  if (os === 'windows') {
    const local = await $.env.get('LOCALAPPDATA')
    if (local) candidates.push([`${local.replace(/\\/g, '/')}/agy/bin/agy.exe`, 'models'])
  }
  candidates.push(['agy', 'models'])
  for (const argv of candidates) {
    try {
      await $.process.run(argv, { timeoutMs: 45_000 })
      return
    } catch {
      // not there; try the next
    }
  }
}

export async function readGemini($: EngineInterface, os: Os, root: string): Promise<Service> {
  const { machine } = await $.session.machine()
  const ua = GEMINI_UA.replace('{os}', os === 'mac' ? 'darwin' : os).replace('{arch}', /arm|aarch/i.test(machine) ? 'arm64' : 'amd64')

  const ask = async (): Promise<{ status: number; body?: Json; account?: string }> => {
    const cred = await readKeyring($, os, root).catch(() => null)
    const token = str(obj(cred?.token).access_token)
    if (!cred || !token) return { status: 0 }
    const res = await $.http.fetch(GEMINI_SUMMARY, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': ua, 'Content-Type': 'application/json' },
      body: '{"project":"aicode-consumers"}',
    })
    return { status: res.status, body: res.ok ? obj(JSON.parse(res.text)) : undefined, account: str(cred.id_token_email) }
  }

  let r = await ask()
  if (r.status === 0) return fail('no-login')
  if (r.status === 401) {
    await renewSignIn($, os)
    r = await ask()
  }
  if (r.status === 401) return fail('expired')
  if (!r.body) return fail(`http-${r.status}`)

  const bucket = (g: Json, window: string): Window | null => {
    const b = ((g.buckets as unknown[] | undefined) ?? []).map(obj).find(x => x.window === window)
    const left = b ? num(b.remainingFraction) : null
    return b && left !== null ? win(1 - left, toUnix(b.resetTime)) : null
  }
  const groups: QuotaGroup[] = ((r.body.groups as unknown[] | undefined) ?? []).map(obj).map(g => {
    const m = /:\s*(.+)$/.exec(str(g.description) ?? '')
    return { name: str(g.displayName) ?? '', models: m?.[1]?.trim() ?? '', h5: bucket(g, '5h'), week: bucket(g, 'weekly') }
  })
  const gemini = groups.find(g => /gemini/i.test(g.name))
  if (!gemini) return fail('no-quota')
  return { h5: gemini.h5, week: gemini.week, groups, account: r.account }
}

/** Every service that is on, read side by side. */
export async function readAll(
  $: EngineInterface,
  root: string,
  want: { codex: boolean; gemini: boolean },
): Promise<Usage> {
  const os = await osOf($)
  const now = Math.floor((await $.clock.now()) / 1000)
  const [codex, gemini, tzMinutes] = await Promise.all([
    want.codex ? readCodex($, os, now).catch(e => fail(String(e))) : Promise.resolve(null),
    want.gemini ? readGemini($, os, root).catch(e => fail(String(e))) : Promise.resolve(null),
    localOffsetMinutes($, os, root),
  ])
  return { codex, gemini, at: now, tzMinutes }
}
