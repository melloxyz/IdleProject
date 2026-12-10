export type SecurityCheck = Readonly<{ id: string; status: 'pass' | 'fail' | 'not-run' | 'error' }>
export type SecurityEvidence = Readonly<{ ok: boolean; checks: readonly SecurityCheck[] }>

type Pair = readonly [unknown, unknown]
type IsolationMarkers = Readonly<{ cookies: Pair; localStorage: Pair; sessionStorage: Pair }>

function check(id: string, passed: boolean): SecurityCheck {
  return { id, status: passed ? 'pass' : 'fail' }
}

function evidence(checks: SecurityCheck[]): SecurityEvidence {
  return { ok: checks.every(result => result.status === 'pass'), checks }
}

function exactDistinct(observed: Pair, expected: Pair): boolean {
  const [a, b] = expected
  return typeof a === 'string' && a.length > 0 && typeof b === 'string' && b.length > 0 &&
    a !== b && observed[0] === a && observed[1] === b
}

/** Only fixed check IDs and statuses leave the fixture, never the observed values. */
export function isolationEvidence(observed: IsolationMarkers, expected: IsolationMarkers): SecurityEvidence {
  return evidence([
    check('isolation.cookies', exactDistinct(observed.cookies, expected.cookies)),
    check('isolation.local-storage', exactDistinct(observed.localStorage, expected.localStorage)),
    check('isolation.session-storage', exactDistinct(observed.sessionStorage, expected.sessionStorage))
  ])
}

const requiredPreferences = [
  ['sandbox', 'sandbox', true],
  ['context-isolation', 'contextIsolation', true],
  ['node-integration', 'nodeIntegration', false],
  ['node-in-subframes', 'nodeIntegrationInSubFrames', false],
  ['web-security', 'webSecurity', true],
  ['insecure-content', 'allowRunningInsecureContent', false],
  ['webview-tag', 'webviewTag', false]
] as const

/** Verify explicit preference contracts; this is not proof of effective OS sandboxing. */
export function webPreferencesEvidence(value: unknown, context: 'shell' | 'game' | 'popup', expectedPreload?: string): SecurityEvidence {
  const prefs = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
  const checks = requiredPreferences.map(([id, key, expected]) => check(`${context}.${id}`, prefs[key] === expected))
  checks.push(check(`${context}.preload`, context === 'shell'
    ? typeof expectedPreload === 'string' && expectedPreload.length > 0 && prefs.preload === expectedPreload
    : prefs.preload === undefined || prefs.preload === ''))
  return evidence(checks)
}

const coreIds = ['core.shell-csp', 'core.foreign-ipc', 'core.owned-subframe-ipc', 'core.native-layout', 'core.game-frame', 'core.permission-navigation', 'core.popup-policy', 'core.recovery', 'core.diagnostics'] as const
export type CoreCheckId = typeof coreIds[number]

export function coreSecurityEvidence(completed: readonly string[], interrupted?: Readonly<{ id: string; status: 'fail' | 'error' }>): SecurityEvidence {
  const seen = new Set(completed)
  const known = new Set<string>(coreIds)
  const checks: SecurityCheck[] = coreIds.map(id => ({ id, status: interrupted?.id === id ? interrupted.status : seen.has(id) ? 'pass' : 'not-run' }))
  const valid = seen.size === completed.length && completed.every(id => known.has(id)) && (!interrupted || known.has(interrupted.id))
  return { ok: valid && checks.every(result => result.status === 'pass'), checks }
}
