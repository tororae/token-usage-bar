import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

// Claude alone is on, so no service outside the engine is read. Its 5-hour window is 30% used
// and its weekly window 90% used.
const LIMITS = [
  { kind: 'five_hour', percentUsed: 30 },
  { kind: 'seven_day', percentUsed: 90 },
]

const BAND = {
  plugin: 'token-usage-bar',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 6, bodyColumns: 160, scroll: { offset: 0, bodyRows: 6 }, view: {} },
} as const

const PANE = {
  plugin: 'token-usage-bar',
  component: 'Pane',
  requestId: 'token-usage-bar-detail',
  props: { title: 'Token Usage', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

type Stored = { enabled: { codex: boolean; gemini: boolean; claude: boolean }; minimized: boolean; lang: string; view?: string }

/** Stands for the engine: a session whose store holds `stored` and whose Claude limits are LIMITS. */
async function start($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], stored: Stored) {
  mock.clock(on, { now: Date.UTC(2026, 11, 11) })
  let kept: unknown = stored
  on('store.get', () => ({ value: kept }))
  on('store.set', (_, e) => {
    kept = (e as unknown as { value: unknown }).value
    return { value: undefined }
  })
  on('command.register', () => ({ value: { command: 'token-usage-bar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // Claude's limits arrive as the engine measures a response. The mod takes them before it passes
  // the event on; nothing beneath it here measures, so the rest of the chain fails, unheeded.
  await $.session.measure({ context: {}, rateLimits: LIMITS, changed: [] } as never).catch(() => undefined)
  return () => kept as Stored
}

const BASE: Stored = { enabled: { codex: false, gemini: false, claude: true }, minimized: false, lang: 'en' }

test('a setting stored before the choice existed shows what is used', async ($, on) => {
  await start($, on, BASE)
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await band.find({ type: 'Text', text: /^30%$/ }))?.text).toBe('30%')
  expect((await band.find({ type: 'Text', text: /^90%$/ }))?.text).toBe('90%')
  await band.unmount()
})

test('"left" turns the band and the rings to what is left', async ($, on) => {
  await start($, on, { ...BASE, view: 'left' })
  for (const surface of ['terminal', 'desktop'] as const) {
    const band = await $.ui.mount({ ...BAND, surface })
    expect((await band.find({ type: 'Text', text: /^70%$/ }))?.text).toBe('70%')
    expect((await band.find({ type: 'Text', text: /^10%$/ }))?.text).toBe('10%')
    await band.unmount()
  }
  const rings = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await rings.press({ key: 'token-usage-bar-min' })
  expect((await rings.find({ type: 'Text', text: /70%/ }))?.text?.trim()).toBe('70%')
  await rings.unmount()
})

test('the pane switches between used and left, and keeps the choice', async ($, on) => {
  const stored = await start($, on, BASE)
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await pane.find({ type: 'Text', text: /^30%$/ }))?.text).toBe('30%')

  await pane.select({ key: 'token-usage-bar-view', value: 'left' })
  expect((await pane.find({ type: 'Text', text: /^70%$/ }))?.text).toBe('70%')
  expect((await pane.find({ type: 'Text', text: /^10%$/ }))?.text).toBe('10%')
  expect(stored().view).toBe('left')

  await pane.select({ key: 'token-usage-bar-view', value: 'used' })
  expect((await pane.find({ type: 'Text', text: /^90%$/ }))?.text).toBe('90%')
  expect(stored().view).toBe('used')
  await pane.unmount()
})
