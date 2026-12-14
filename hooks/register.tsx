import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren, SessionRateLimit } from 'claude-code'

import type { BarSettings, BarView, Lang, QuotaGroup, Service, ServiceId, Usage, Window } from '../types'

const DEFAULT_SETTINGS: BarSettings = { enabled: { codex: true, gemini: true, claude: true }, minimized: false, lang: 'en', view: 'used' }

// Every word the band and the pane draw, per language. "{0}", "{1}" are filled by fmt().
const STRINGS = {
  en: {
    names: { codex: 'Codex', gemini: 'Gemini', claude: 'Claude' },
    h5: '5h', week: 'Weekly', units: ['m', 'h', 'd'],
    err: { 'no-codex-data': 'No history', 'no-login': 'Not signed in', expired: 'Sign-in expired', 'no-quota': 'No quota info', 'no-reading': 'No reading yet' } as Record<string, string>,
    noneOn: 'No service is on · click to set up', loadFailed: 'Could not read usage: {0}', loading: 'Loading…', noData: 'No data',
    resetsAt: 'Resets {0}', noAccount: 'No linked account', account: 'Account', show: 'Show',
    more: 'Details ▾', less: 'Less ▴', plan: '{0} plan', fromLog: 'from the last log', limitReached: 'Limit reached',
    resets: 'Reset passes: {0}', noExpiry: 'No expiry', expires: 'Expires {0} · {1} left', soon: 'soon',
    on: 'On', off: 'Off', turnOn: 'Turn on a service above.', readAt: 'Read {0}', refresh: '↻ Refresh', readFailed: 'Read failed: {0}',
    retry: 'Retry', language: 'Language', cmdDone: 'Usage refreshed.', cmdFailed: 'Could not read usage.',
    view: 'Bars show', views: { used: 'Used', left: 'Left' },
  },
  ko: {
    names: { codex: '코덱스', gemini: '제미나이', claude: '클로드' },
    h5: '5시간', week: '주간', units: ['분', '시간', '일'],
    err: { 'no-codex-data': '기록 없음', 'no-login': '로그인 없음', expired: '로그인 만료', 'no-quota': '한도 정보 없음', 'no-reading': '아직 응답 없음' } as Record<string, string>,
    noneOn: '켜 둔 서비스가 없습니다 · 눌러서 설정', loadFailed: '사용량 읽기 실패: {0}', loading: '읽는 중…', noData: '정보 없음',
    resetsAt: '{0} 초기화', noAccount: '연결된 계정 정보 없음', account: '연결된 계정', show: '보기',
    more: '자세히 ▾', less: '접기 ▴', plan: '{0} 요금제', fromLog: '마지막 기록 기준', limitReached: '지금 한도에 닿아 있음',
    resets: '초기화권 {0}장', noExpiry: '만료 없음', expires: '{0} 만료 · {1} 남음', soon: '곧',
    on: '켜짐', off: '꺼짐', turnOn: '위에서 볼 서비스를 켜세요.', readAt: '{0} 읽음', refresh: '↻ 새로 읽기', readFailed: '읽기 실패: {0}',
    retry: '다시 시도', language: '언어', cmdDone: '사용량을 새로 읽었습니다.', cmdFailed: '사용량을 읽지 못했습니다.',
    view: '막대 표시', views: { used: '사용량', left: '잔여량' },
  },
  ja: {
    names: { codex: 'Codex', gemini: 'Gemini', claude: 'Claude' },
    h5: '5時間', week: '週間', units: ['分', '時間', '日'],
    err: { 'no-codex-data': '履歴なし', 'no-login': '未ログイン', expired: 'ログイン期限切れ', 'no-quota': '上限情報なし', 'no-reading': 'まだ応答なし' } as Record<string, string>,
    noneOn: 'オンのサービスがありません · クリックで設定', loadFailed: '使用量を取得できません: {0}', loading: '読み込み中…', noData: '情報なし',
    resetsAt: '{0} にリセット', noAccount: '連携アカウントなし', account: '連携アカウント', show: '表示',
    more: '詳細 ▾', less: '閉じる ▴', plan: '{0} プラン', fromLog: '最終記録より', limitReached: '上限に達しています',
    resets: 'リセット券 {0}枚', noExpiry: '期限なし', expires: '{0} 期限 · 残り{1}', soon: 'まもなく',
    on: 'オン', off: 'オフ', turnOn: '上でサービスをオンにしてください。', readAt: '{0} 取得', refresh: '↻ 更新', readFailed: '取得失敗: {0}',
    retry: '再試行', language: '言語', cmdDone: '使用量を更新しました。', cmdFailed: '使用量を取得できませんでした。',
    view: 'バーの表示', views: { used: '使用量', left: '残量' },
  },
}
type Strings = (typeof STRINGS)['en']
const LANGS: { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'ko', label: 'Korean' },
  { value: 'ja', label: 'Japanese' },
]

/** Cells a string takes: Hangul, kana, CJK and full-width forms take two. */
function cellWidth(text: string): number {
  let n = 0
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0
    const wide =
      (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6)
    n += wide ? 2 : 1
  }
  return n
}

/** About how many pixels the band's text takes. */
function textPx(text: string): number {
  let px = 0
  for (const ch of text) px += cellWidth(ch) === 2 ? WIDE_PX : LATIN_PX
  return px
}

function fmt(template: string, ...args: (string | number)[]): string {
  return template.replace(/\{(\d)\}/g, (_, i: string) => String(args[Number(i)] ?? ''))
}

function stringsOf(lang: Lang | undefined): Strings {
  return STRINGS[lang ?? 'en'] ?? STRINGS.en
}

const usage = atom({ plugin: 'token-usage-bar', key: 'usage' } as const, null)
const failure = atom({ plugin: 'token-usage-bar', key: 'failure' } as const, null)
const claude = atom({ plugin: 'token-usage-bar', key: 'claude' } as const, null)
const settings = atom({ plugin: 'token-usage-bar', key: 'settings' } as const, DEFAULT_SETTINGS)
const closed = atom({ plugin: 'token-usage-bar', key: 'closed' } as const, false)
const showAccount = atom({ plugin: 'token-usage-bar', key: 'showAccount' } as const, { codex: false, gemini: false, claude: false })
const expanded = atom({ plugin: 'token-usage-bar', key: 'expanded' } as const, { codex: false, gemini: false, claude: false })

const PANE = 'token-usage-bar-detail'
const PANE_TITLE = 'Token Usage'
// Pressable text in the pane is a markdown link under this prefix, answered by the pane itself.
const ACT_URL = 'https://appcellent.dev/token-usage-bar'
const STORE_KEY = 'settings'
const REFRESH_MS = 2 * 60 * 1000

const SERVICES: ServiceId[] = ['codex', 'gemini', 'claude']
const CONTROL_KEYS = ['token-usage-bar-min', 'token-usage-bar-close']

// Bars and rings.
const BAR_PX = 150
const BAR_MIN_PX = 48
const DETAIL_BAR_PX = 180
const BAR_H = 8
const RING_PX = 16
const TRACK = 'rgba(128,128,128,0.28)'
const EIGHTHS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉']
const GEMINI_BLUE = '#4c8dff'
const CLAUDE_ORANGE = '#d97757'

// Band fitting, in character cells: a card's top line ("Gemini Weekly 100%") is measured with
// cellWidth in the chosen language; the bar's line adds the reset tail (up to BAR_TAIL_CELLS);
// a cell is about PX_PER_CELL pixels; the minimize and close marks keep CONTROLS_CELLS at the right.
const CARD_GAP = 2
const PX_PER_CELL = 8
const CONTROLS_CELLS = 4
// The desktop band, measured: one of its columns is about COL_PX wide; a Latin letter of the
// band's text about LATIN_PX, a Hangul or kana one about WIDE_PX; a card's right gap CARD_GAP_PX.
const COL_PX = 7.7
const LATIN_PX = 8.9
const WIDE_PX = 14
const CARD_GAP_PX = 14


function fillHex(used: number): string {
  return used >= 0.8 ? '#e5534b' : used >= 0.5 ? '#d4a72c' : '#3fb950'
}

/** Codex goes green, yellow, red with use; Gemini stays blue, Claude orange. */
function brandColor(id: ServiceId, used: number): string {
  return id === 'gemini' ? GEMINI_BLUE : id === 'claude' ? CLAUDE_ORANGE : fillHex(used)
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x))
}

/** The fraction a window's bar fills and its percent states: what is used, or what is left. */
function shownOf(w: Window, view: BarView | undefined): number {
  return view === 'left' ? clamp01(1 - w.used) : clamp01(w.used)
}

function pct(fraction: number): string {
  return `${Math.round(fraction * 100)}%`
}

function textBar(used: number, width: number): { fill: string; rest: string } {
  const cells = clamp01(used) * width
  const full = Math.floor(cells)
  const part = EIGHTHS[Math.round((cells - full) * 8)] ?? ''
  const fill = '█'.repeat(full) + (full < width ? part : '')
  return { fill, rest: '█'.repeat(Math.max(0, width - [...fill].length)) }
}

function svgBar(used: number, w: number, color: string): string {
  const fillW = clamp01(used) * w
  const r = BAR_H / 2
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${BAR_H}" viewBox="0 0 ${w} ${BAR_H}">` +
    `<defs><clipPath id="c"><rect width="${w}" height="${BAR_H}" rx="${r}"/></clipPath></defs>` +
    `<g clip-path="url(#c)"><rect width="${w}" height="${BAR_H}" fill="${TRACK}"/>` +
    `<rect width="${fillW.toFixed(1)}" height="${BAR_H}" rx="${r}" fill="${color}"/></g></svg>`
  )
}

function svgRing(used: number, color: string): string {
  const s = RING_PX
  const sw = 3
  const r = (s - sw) / 2
  const c = 2 * Math.PI * r
  const on = clamp01(used) * c
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">` +
    `<circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="${TRACK}" stroke-width="${sw}"/>` +
    `<circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${sw}" ` +
    `stroke-linecap="round" stroke-dasharray="${on.toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 ${s / 2} ${s / 2})"/></svg>`
  )
}

/** An on/off switch like the app's own, as an SVG data URI for a markdown image. */
function switchUri(on: boolean): string {
  const track = on ? '#2f80ed' : 'rgba(128,128,128,0.45)'
  const cx = on ? 21 : 9
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="18" viewBox="0 0 30 18">` +
    `<rect width="30" height="18" rx="9" fill="${track}"/><circle cx="${cx}" cy="9" r="7" fill="#fff"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** "37m", "5h", "6d": the pane's narrow reset tail. */
function shortReset(resetsAt: number | null, now: number): string {
  if (resetsAt === null) return ''
  const s = resetsAt - now
  if (s <= 0) return ''
  if (s < 3600) return `${Math.ceil(s / 60)}m`
  if (s < 48 * 3600) return `${Math.round(s / 3600)}h`
  return `${Math.round(s / 86400)}d`
}

function untilReset(resetsAt: number | null, now: number, L: Strings): string {
  if (resetsAt === null) return ''
  const s = resetsAt - now
  if (s <= 0) return ''
  const [m, h, d] = L.units
  if (s < 3600) return `${Math.ceil(s / 60)}${m}`
  if (s < 48 * 3600) return `${Math.round(s / 3600)}${h}`
  return `${Math.round(s / 86400)}${d}`
}

// This computer's offset from UTC, as the script last read it (the hooks' own clock is UTC).
let localOffsetMs = 0

/** "12/2 07:29" in this computer's local time. */
function localTime(unix: number): string {
  const d = new Date(unix * 1000 + localOffsetMs)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${hh}:${mm}`
}

function claudeFrom(limits: readonly SessionRateLimit[]): Service {
  const win = (kind: string): Window | null => {
    const x = limits.find(l => l.kind === kind)
    if (!x) return null
    return { used: x.percentUsed / 100, resetsAt: x.resetsAt ? Math.floor(Date.parse(x.resetsAt) / 1000) : null }
  }
  const h5 = win('five_hour')
  const week = win('seven_day')
  return h5 === null && week === null ? { error: 'no-reading' } : { h5, week }
}

function withAccount(s: Service, account: string | undefined): Service {
  return 'error' in s || account === undefined ? s : { ...s, account }
}

function serviceOf(id: ServiceId, data: Usage | null, cl: Service | null): Service | null {
  if (id === 'claude') return cl
  return data === null ? null : data[id]
}

// --- Reading each service's usage, the same on Windows, macOS and Linux: files through $.fs,
// requests through $.http.fetch. Only the Antigravity sign-in, kept in the system's secret store,
// is read by a program of that system (Credential Manager, Keychain, Secret Service).
// These live in the hooks module itself: the engine follows $ only into functions declared in
// this file, never across an import, and does not load a module that passes it to one. ---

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

async function osOf($: EngineInterface): Promise<Os> {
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
async function localOffsetMinutes($: EngineInterface, os: Os, root: string): Promise<number> {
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
async function readCodex($: EngineInterface, os: Os, now: number): Promise<Service> {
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

async function readGemini($: EngineInterface, os: Os, root: string): Promise<Service> {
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
async function readAll(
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

async function saveSettings($: EngineInterface, fn: (s: BarSettings) => BarSettings): Promise<BarSettings> {
  let next = DEFAULT_SETTINGS
  await update($, settings, s => (next = fn(s)))
  await $.store.set(STORE_KEY, next)
  return next
}

async function refresh($: EngineInterface): Promise<boolean> {
  const s = await read($, settings)
  try {
    const { rateLimits } = await $.session.usage()
    const who = await $.session.identity().catch(() => null)
    const account = who && !who.deny ? who.email : undefined
    await update($, claude, () => withAccount(claudeFrom(rateLimits), account))
  } catch {
    // keep the last reading
  }
  try {
    const parsed = await readAll($, $.plugin.root, { codex: s.enabled.codex, gemini: s.enabled.gemini })
    if (typeof parsed.tzMinutes === 'number') localOffsetMs = parsed.tzMinutes * 60_000
    await update($, usage, () => parsed)
    await update($, failure, () => null)
    return true
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await update($, failure, () => message.slice(0, 80))
    return false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const stored = (await $.store.get(STORE_KEY)) as Partial<BarSettings> | undefined
    if (stored && typeof stored === 'object') {
      await update($, settings, () => ({
        enabled: { ...DEFAULT_SETTINGS.enabled, ...(stored.enabled ?? {}) },
        minimized: stored.minimized === true,
        lang: stored.lang === 'ko' || stored.lang === 'ja' ? stored.lang : 'en',
        view: stored.view === 'left' ? 'left' : 'used',
      }))
    }
    void refresh($)
    $.clock.every(REFRESH_MS, () => refresh($))

    await $.command.register({
      name: 'token-usage-bar',
      description: 'Show the token usage band again, refresh it and open the details',
    })

    return next(e)
  })

  // Claude's windows move with every response: take them as the engine measures.
  on('session.measure', async ($, e, next) => {
    await update($, claude, prev => withAccount(claudeFrom(e.rateLimits), prev && !('error' in prev) ? prev.account : undefined))
    return next(e)
  })

  on('command.run', { command: 'token-usage-bar' }, async $ => {
    await update($, closed, () => false)
    const ok = await refresh($)
    await $.ui.open({ id: PANE, title: PANE_TITLE })
    const L = stringsOf((await read($, settings)).lang)
    return { text: ok ? L.cmdDone : L.cmdFailed }
  })

  // A click on the band (not on its minimize or close mark) opens the detail pane. The pane
  // takes the keyboard, so the band gives it up and the next click fires this again.
  on('ui.focus', { component: 'AbovePrompt' }, async ($, e, next) => {
    const moved = await next(e)
    if (e.origin.kind === 'person' && (e.element === undefined || !CONTROL_KEYS.includes(e.element))) {
      void $.ui.open({ id: PANE, title: PANE_TITLE, focus: true })
    }
    return moved
  }).catch(() => ({}))

  // --- The band above the prompt. ---
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || (await read($, closed))) return next(e)

    const data = await read($, usage)
    const failed = await read($, failure)
    const cl = await read($, claude)
    const prefs = await read($, settings)
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const Svg = 'Svg' in ui ? ui.Svg : null
    const now = Math.floor((await $.clock.now()) / 1000)
    const L = stringsOf(prefs.lang)
    const shown = SERVICES.filter(id => prefs.enabled[id]).map(id => ({ id, name: L.names[id] }))
    const part = (w: Window) => shownOf(w, prefs.view)

    const controls = (
      <Box key="controls" flexDirection="row" flexShrink={0}>
        <Button
          key="token-usage-bar-min"
          label={prefs.minimized ? '▢' : '–'}
          plain
          dimColor
          onPress={() => saveSettings($, s => ({ ...s, minimized: !s.minimized }))}
        />
        <Text> </Text>
        <Button key="token-usage-bar-close" label="✕" plain dimColor onPress={() => update($, closed, () => true)} />
      </Box>
    )

    const frame = (body: RenderChildren) => (
      <Box flexDirection="row" alignItems="flex-start">
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          {body}
        </Box>
        {controls}
      </Box>
    )

    if (shown.length === 0) return frame(<Text dimColor>{L.noneOn}</Text>)
    if (data === null && cl === null) {
      return frame(<Text dimColor>{failed ? fmt(L.loadFailed, failed) : L.loading}</Text>)
    }

    // Minimized: a small ring and the percent for each window, services side by side.
    if (prefs.minimized) {
      const ring = (key: string, id: ServiceId, w: Window | null) => {
        if (w === null) return <Text key={key} dimColor>–  </Text>
        const color = brandColor(id, w.used)
        const text = pct(part(w))
        return (
          <Box key={key} flexDirection="row" alignItems="center" marginRight={1}>
            {Svg !== null ? (
              <Svg source={svgRing(part(w), color)} alt={text} width={RING_PX} height={RING_PX} />
            ) : (
              <Text color={color}>●</Text>
            )}
            <Text color={color}> {text}</Text>
          </Box>
        )
      }
      return frame(
        <Box flexDirection="row" flexWrap="wrap">
          {shown.map(({ id }) => {
            const s = serviceOf(id, data, cl)
            const ok = s !== null && !('error' in s)
            return (
              <Box key={id} flexDirection="row" flexShrink={0} marginRight={2}>
                {ring(`${id}-h5`, id, ok ? s.h5 : null)}
                {ring(`${id}-wk`, id, ok ? s.week : null)}
              </Box>
            )
          })}
        </Box>,
      )
    }

    // Full: two cards per service, the name on the first only. All on one line when the bars,
    // shrunk as far as BAR_MIN_PX, let them; else the most services a line can hold, the later
    // lines full and the first taking what is left (Codex, then Gemini and Claude together).
    // The bars are then as long as the fullest line allows.
    const widthPx = (e.props.bodyColumns - CONTROLS_CELLS) * COL_PX * 0.97
    // Measured from the words each card draws now.
    const cardPx = (top: string, w: Window | null, bar: number) => {
      const percent = w ? ` ${pct(part(w))}` : ''
      const tail = w ? textPx(` ↻${untilReset(w.resetsAt, now, L)}`) : 0
      return Math.max(textPx(top + percent), w ? bar + tail : 0) + CARD_GAP_PX
    }
    const groupPx = (id: ServiceId, name: string, bar: number) => {
      const sv = serviceOf(id, data, cl)
      const ok = sv !== null && !('error' in sv)
      return cardPx(`${name} ${L.h5}`, ok ? sv.h5 : null, bar) + cardPx(L.week, ok ? sv.week : null, bar)
    }
    const split = (k: number): (typeof shown)[] => {
      const first = shown.length - k * (Math.ceil(shown.length / k) - 1)
      const out = [shown.slice(0, first)]
      for (let i = first; i < shown.length; i += k) out.push(shown.slice(i, i + k))
      return out
    }
    const fits = (k: number, bar: number) =>
      split(k).every(line => line.reduce((sum, x) => sum + groupPx(x.id, x.name, bar), 0) <= widthPx)
    let perLine = 1
    let barPx = BAR_MIN_PX
    for (let k = shown.length; k >= 1; k--) {
      if (!fits(k, BAR_MIN_PX) && k > 1) continue
      perLine = k
      barPx = BAR_MIN_PX
      for (let bar = BAR_PX; bar > BAR_MIN_PX; bar -= 2) {
        if (fits(k, bar)) {
          barPx = bar
          break
        }
      }
      break
    }
    const barCells = Math.max(4, Math.min(12, Math.round(barPx / PX_PER_CELL)))

    const barOf = (key: string, fraction: number, color: string) => {
      if (Svg !== null) {
        return <Svg key={key} source={svgBar(fraction, barPx, color)} alt={pct(fraction)} width={barPx} height={BAR_H} />
      }
      const { fill, rest } = textBar(fraction, barCells)
      return (
        <Text key={key}>
          <Text color={color}>{fill}</Text>
          <Text color="inactive">{rest}</Text>
        </Text>
      )
    }

    const card = (key: string, id: ServiceId, name: string | null, label: string, w: Window | null, error?: string) => {
      const reset = w ? untilReset(w.resetsAt, now, L) : ''
      const color = w ? brandColor(id, w.used) : TRACK
      return (
        <Box key={key} flexDirection="column" flexShrink={0} marginRight={CARD_GAP}>
          <Text wrap="truncate">
            {name !== null ? <Text bold>{name} </Text> : null}
            <Text dimColor>{label} </Text>
            {w ? <Text bold color={color}>{pct(part(w))}</Text> : null}
          </Text>
          {w ? (
            <Box flexDirection="row" alignItems="center">
              <Box flexShrink={0}>{barOf(`${key}-bar`, part(w), color)}</Box>
              <Text dimColor wrap="truncate"> {reset ? `↻${reset}` : ''}</Text>
            </Box>
          ) : (
            <Text dimColor>{error ?? L.noData}</Text>
          )}
        </Box>
      )
    }

    const group = (id: ServiceId, name: string) => {
      const s = serviceOf(id, data, cl)
      const why = s === null ? L.loading : 'error' in s ? (L.err[s.error] ?? s.error) : undefined
      const ok = s !== null && !('error' in s)
      return (
        <Box key={id} flexDirection="row" flexWrap="nowrap" flexShrink={0}>
          {card(`${id}-h5`, id, name, L.h5, ok ? s.h5 : null, why)}
          {card(`${id}-wk`, id, null, L.week, ok ? s.week : null, ok ? undefined : '')}
        </Box>
      )
    }

    const lines = split(perLine)

    // Each line still wraps if the measure was off, rather than drawing words over the bars.
    return frame(
      <Box flexDirection="column" rowGap={1}>
        {lines.map((line, i) => (
          <Box key={`line-${i}`} flexDirection="row" flexWrap="wrap" rowGap={1}>
            {line.map(x => group(x.id, x.name))}
          </Box>
        ))}
      </Box>,
    )
  })

  // --- The detail pane: settings on top, then one card per service, folded to its bars;
  // a press on a card's header opens its details (reset times, reset passes, other groups). ---
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const data = await read($, usage)
    const failed = await read($, failure)
    const cl = await read($, claude)
    const prefs = await read($, settings)
    const open = await read($, expanded)
    const reveal = await read($, showAccount)
    const L = stringsOf(prefs.lang)
    const ui = $.ui.resolve(e)
    const { Box, Text, Markdown, Link, Select } = ui
    const Svg = 'Svg' in ui ? ui.Svg : null
    const now = Math.floor((await $.clock.now()) / 1000)
    const cols = e.props.bodyColumns

    /** Text that acts when pressed: a markdown link the pane answers itself, with no button chrome. */
    const act = (key: string, markdown: (href: (name: string) => string) => string, onPress: (name: string) => unknown, dim?: boolean) => (
      <Markdown
        key={key}
        text={markdown(name => `${ACT_URL}/${key}/${name}`)}
        dimColor={dim}
        onLinkPress={link => onPress(link.href.slice(`${ACT_URL}/${key}/`.length))}
      />
    )
    const labelCells = Math.max(cellWidth(L.h5), cellWidth(L.week)) + 1
    // The row: label, bar, a gap and the percent (5), the reset tail (5), the card's frame and padding (6).
    const barCells = Math.max(6, Math.min(22, cols - labelCells - 17))
    const barPx = Math.max(48, Math.min(DETAIL_BAR_PX, barCells * PX_PER_CELL))

    const bar = (key: string, fraction: number, color: string) => {
      if (Svg !== null) {
        return <Svg key={key} source={svgBar(fraction, barPx, color)} alt={pct(fraction)} width={barPx} height={BAR_H} />
      }
      const { fill, rest } = textBar(fraction, barCells)
      return (
        <Text key={key}>
          <Text color={color}>{fill}</Text>
          <Text color="inactive">{rest}</Text>
        </Text>
      )
    }

    /** One window on one line: label, bar, percent used or left, time to reset. */
    const meter = (key: string, label: string, w: Window | null, id: ServiceId, showAt = false) => {
      const reset = w ? shortReset(w.resetsAt, now) : ''
      const line = (
        <Box key={key} flexDirection="row" alignItems="center">
          <Box width={labelCells} flexShrink={0}>
            <Text dimColor wrap="truncate">{label}</Text>
          </Box>
          {w === null ? (
            <Text dimColor>{L.noData}</Text>
          ) : (
            <Box flexDirection="row" alignItems="center">
              <Box flexShrink={0}>{bar(`${key}-bar`, shownOf(w, prefs.view), brandColor(id, w.used))}</Box>
              <Box width={5} flexShrink={0} marginLeft={1}>
                <Text bold color={brandColor(id, w.used)}>
                  {pct(shownOf(w, prefs.view))}
                </Text>
              </Box>
              <Box width={5} flexShrink={0}>
                <Text dimColor>{reset ? `↻${reset}` : ''}</Text>
              </Box>
            </Box>
          )}
        </Box>
      )
      // Opened up: when it resets, on its own line under the label, flush left.
      if (!showAt || w === null || w.resetsAt === null || !reset) return line
      return (
        <Box key={`${key}-wrap`} flexDirection="column" alignItems="flex-start">
          {line}
          <Text dimColor>{fmt(L.resetsAt, localTime(w.resetsAt))}</Text>
        </Box>
      )
    }

    /** The linked account: hidden until pressed, then the email in place of the press. */
    const accountRow = (id: ServiceId, account: string | undefined) => {
      if (!account) return <Text key={`acct-${id}`} dimColor>{L.noAccount}</Text>
      return (
        <Box key={`acct-${id}`} marginTop={1}>
          {act(
            `token-usage-bar-acct-${id}`,
            h => `${L.account} · [${reveal[id] ? account : L.show}](${h('toggle')})`,
            () => update($, showAccount, x => ({ ...x, [id]: !x[id] })),
            true,
          )}
        </Box>
      )
    }

    const card = (id: ServiceId, title: string, note: string, s: Service | null, body: RenderChildren[], more: RenderChildren[]) => {
      const isOpen = open[id]
      // Codex has no color of its own: its dot takes the color of its fuller window's bar.
      const fullest = s !== null && !('error' in s) ? Math.max(s.h5?.used ?? 0, s.week?.used ?? 0) : null
      const color = id === 'codex' ? (fullest === null ? undefined : fillHex(fullest)) : brandColor(id, 0)
      const bad = s === null ? L.loading : 'error' in s ? (L.err[s.error] ?? s.error) : null
      return (
        <Box key={`card-${id}`} flexDirection="column" borderStyle="round" borderDimColor paddingX={1} marginTop={1}>
          <Box flexDirection="row" alignItems="center" justifyContent="space-between">
            <Text>
              <Text color={color ?? 'text'}>● </Text>
              <Text bold>{title}</Text>
              <Text dimColor>{note ? `  ${note}` : ''}</Text>
            </Text>
            {act(
              `token-usage-bar-exp-${id}`,
              h => `[${isOpen ? L.less : L.more}](${h('toggle')})`,
              () => update($, expanded, x => ({ ...x, [id]: !x[id] })),
              true,
            )}
          </Box>
          {bad === null
            ? body
            : s === null
              ? <Text dimColor>{bad}</Text>
              : act(`token-usage-bar-retry-${id}`, h => `${bad} · [${L.retry}](${h('now')})`, () => refresh($))}
          {bad === null && isOpen ? (
            <Box flexDirection="column" marginTop={1}>
              {more}
              {accountRow(id, s !== null && !('error' in s) ? s.account : undefined)}
            </Box>
          ) : null}
        </Box>
      )
    }

    const codexCard = () => {
      const s = data?.codex ?? null
      if (s === null || 'error' in s) return card('codex', L.names.codex, '', s, [], [])
      const at = open.codex
      const note = [s.plan ? fmt(L.plan, s.plan) : '', s.source === 'log' ? L.fromLog : ''].filter(Boolean).join(' · ')
      const body: RenderChildren[] = []
      if (s.limitReached) body.push(<Text key="cx-lim" color="error">{L.limitReached}</Text>)
      body.push(meter('cx-5h', L.h5, s.h5, 'codex', at), meter('cx-wk', L.week, s.week, 'codex', at))
      const more: RenderChildren[] = []
      if (s.resets && s.resets.count > 0) {
        more.push(
          <Box key="cx-rs" flexDirection="column" borderStyle="round" borderDimColor paddingX={1}>
            <Text bold>{fmt(L.resets, s.resets.count)}</Text>
            {s.resets.list.map((c, i) => {
              const left = c.expiresAt === null ? null : c.expiresAt - now
              const soon = left !== null && left < 24 * 3600
              const text = c.expiresAt === null ? L.noExpiry : fmt(L.expires, localTime(c.expiresAt), untilReset(c.expiresAt, now, L) || L.soon)
              return (
                <Text key={`cx-rs-${i}`} color={soon ? 'warning' : undefined} dimColor={!soon}>
                  {`• ${text}`}
                </Text>
              )
            })}
          </Box>,
        )
      }
      return card('codex', L.names.codex, note, s, body, more)
    }

    const geminiCard = () => {
      const s = data?.gemini ?? null
      if (s === null || 'error' in s) return card('gemini', L.names.gemini, 'Antigravity', s, [], [])
      const at = open.gemini
      const body = [meter('gm-5h', L.h5, s.h5, 'gemini', at), meter('gm-wk', L.week, s.week, 'gemini', at)]
      // Opened up: the other Antigravity groups (Claude and GPT models) under their own name.
      const more: RenderChildren[] = (s.groups ?? [])
        .filter((g: QuotaGroup) => !/gemini/i.test(g.name))
        .map((g: QuotaGroup, i) => (
          <Box key={`gm-g${i}`} flexDirection="column">
            <Text bold>{g.name}</Text>
            {meter(`gm-g${i}-5h`, L.h5, g.h5, 'gemini', true)}
            {meter(`gm-g${i}-wk`, L.week, g.week, 'gemini', true)}
          </Box>
        ))
      return card('gemini', L.names.gemini, 'Antigravity', s, body, more)
    }

    const claudeCard = () => {
      const s = cl
      if (s === null || 'error' in s) return card('claude', L.names.claude, '', s, [], [])
      const at = open.claude
      const body = [meter('cl-5h', L.h5, s.h5, 'claude', at), meter('cl-wk', L.week, s.week, 'claude', at)]
      return card('claude', L.names.claude, '', s, body, [])
    }

    const cards: RenderChildren[] = []
    if (prefs.enabled.codex) cards.push(codexCard())
    if (prefs.enabled.gemini) cards.push(geminiCard())
    if (prefs.enabled.claude) cards.push(claudeCard())

    return (
      <Box flexDirection="column" paddingX={1}>
        <Box flexDirection="row" justifyContent="flex-end">
          <Select
            key="token-usage-bar-lang"
            label={L.language}
            options={LANGS}
            value={prefs.lang}
            onSelect={value => void saveSettings($, x => ({ ...x, lang: LANGS.find(l => l.value === value)?.value ?? 'en' }))}
          />
        </Box>
        <Text bold>Token Usage</Text>
        <Text dimColor>
          created by <Link href="https://appcellent.dev">appcellent.dev</Link>
        </Text>

        <Box flexDirection="column" rowGap={0.5} marginTop={1} borderStyle="round" borderDimColor paddingX={1}>
          {SERVICES.map(id => (
            <Box key={`svc-${id}`} flexDirection="row" alignItems="center" justifyContent="space-between">
              <Text dimColor={!prefs.enabled[id]}>{L.names[id]}</Text>
              {act(
                `token-usage-bar-svc-${id}`,
                h => `[![${prefs.enabled[id] ? L.on : L.off}](${switchUri(prefs.enabled[id])})](${h('toggle')})`,
                async () => {
                  await saveSettings($, x => ({ ...x, enabled: { ...x.enabled, [id]: !x.enabled[id] } }))
                  if (id !== 'claude') void refresh($)
                },
              )}
            </Box>
          ))}
          <Box key="view" flexDirection="row" alignItems="center" justifyContent="space-between">
            <Text>{L.view}</Text>
            <Select
              key="token-usage-bar-view"
              options={[
                { value: 'used', label: L.views.used },
                { value: 'left', label: L.views.left },
              ]}
              value={prefs.view === 'left' ? 'left' : 'used'}
              onSelect={value => void saveSettings($, x => ({ ...x, view: value === 'left' ? 'left' : 'used' }))}
            />
          </Box>
        </Box>

        {cards.length === 0 ? <Text dimColor>{L.turnOn}</Text> : cards}

        <Box flexDirection="row" alignItems="center" justifyContent="space-between" marginTop={1}>
          <Text dimColor>{data !== null ? fmt(L.readAt, localTime(data.at)) : L.loading}</Text>
          {act('token-usage-bar-refresh', h => `[${L.refresh}](${h('now')})`, () => refresh($), true)}
        </Box>
        {failed ? <Text color="error">{fmt(L.readFailed, failed)}</Text> : null}
      </Box>
    )
  })
}
