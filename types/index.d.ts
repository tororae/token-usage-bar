/** One limit window: the used fraction (0..1) and when it resets (unix seconds), if known. */
export type Window = { used: number; resetsAt: number | null }

/** A banked Codex rate-limit reset that has not been used yet. */
export type ResetCredit = { title: string; expiresAt: number | null }

/** One Antigravity quota group (Gemini models, or Claude and GPT models). */
export type QuotaGroup = { name: string; models: string; h5: Window | null; week: Window | null }

/** One service's two windows plus details, or the reason they could not be read. */
export type Service =
  | {
      h5: Window | null
      week: Window | null
      /** The signed-in account's email; the pane shows it only on a press. */
      account?: string
      // Codex
      source?: 'live' | 'log'
      plan?: string
      limitReached?: boolean
      models?: { name: string; available: boolean }[]
      resets?: { count: number; usableNow: number; list: ResetCredit[] } | null
      // Gemini
      groups?: QuotaGroup[]
    }
  | { error: string }

/** What scripts/usage.ps1 printed last, with the time it ran (unix seconds). */
export type Usage = { codex: Service | null; gemini: Service | null; at: number; tzMinutes?: number }

export type ServiceId = 'codex' | 'gemini' | 'claude'

/** The person's choices, kept across sessions in $.store under "settings". */
export type Lang = 'en' | 'ko' | 'ja'

/** What the bars and percents show: the part of each limit used, or the part left. */
export type BarView = 'used' | 'left'

export type BarSettings = {
  enabled: { codex: boolean; gemini: boolean; claude: boolean }
  minimized: boolean
  lang: Lang
  view: BarView
}

declare module 'claude-code' {
  interface PluginState {
    'token-usage-bar': {
      usage: Usage | null
      failure: string | null
      /** Claude's own windows, from $.session.usage(); null before the first reading. */
      claude: Service | null
      settings: BarSettings
      /** Closed with the band's close mark; /token-usage-bar opens it again. This session only. */
      closed: boolean
      /** Which service cards of the detail pane are opened up. This session only. */
      expanded: { codex: boolean; gemini: boolean; claude: boolean }
      /** Which cards show their account's email. This session only. */
      showAccount: { codex: boolean; gemini: boolean; claude: boolean }
    }
  }
}
