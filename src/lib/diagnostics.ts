import { onlineManager } from '@tanstack/react-query'
import { queryClient } from '@/lib/query-client'

/**
 * Console logging for chasing a page that doesn't render after navigating
 * until the window regains focus.
 *
 * Off unless asked for: add `?diag=1` to the URL once (it sticks for the tab),
 * or set `localStorage.stencil-diag = 1`. Turn it off with `?diag=0`.
 *
 * It shows whether the main thread is blocked or just idle, whether a
 * navigation went without a render, whether a request is hanging or
 * react-query has paused fetching (it does when the browser says it's
 * offline), and whether recovery lines up with focus.
 */

const STORAGE_KEY = 'stencil-diag'

function enabled(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get('diag')
    if (param === '1') localStorage.setItem(STORAGE_KEY, '1')
    if (param === '0') localStorage.removeItem(STORAGE_KEY)
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

const t0 = performance.now()
const at = () => `+${Math.round(performance.now() - t0)}ms`
const log = (...parts: unknown[]) => console.log(`%c[diag ${at()}]`, 'color:#0077b6', ...parts)

/** In-flight requests, so a stall can name what has not come back. */
const inFlight = new Map<number, { url: string; started: number }>()
let requestSeq = 0

/** Navigations still waiting for a render to follow. */
let pendingNav: { path: string; started: number } | null = null

function dumpState(reason: string) {
  log(`STATE DUMP (${reason})`)
  log('  online (react-query):', onlineManager.isOnline(), '| navigator.onLine:', navigator.onLine)
  log('  document.visibilityState:', document.visibilityState, '| hasFocus:', document.hasFocus())
  if (pendingNav) {
    log(`  NAVIGATION PENDING: ${pendingNav.path} for ${Math.round(performance.now() - pendingNav.started)}ms with no render`)
  }
  const now = performance.now()
  if (inFlight.size === 0) log('  no requests in flight')
  for (const { url, started } of inFlight.values()) {
    log(`  IN FLIGHT ${Math.round(now - started)}ms: ${url}`)
  }
  const nowEpoch = Date.now()
  for (const query of queryClient.getQueryCache().getAll()) {
    const { status, fetchStatus, dataUpdatedAt, error } = query.state
    // 'paused' means react-query thinks it's offline; 'fetching' that never
    // ends points at the network or the auth lock.
    if (status !== 'success' || fetchStatus !== 'idle') {
      log(
        `  QUERY ${JSON.stringify(query.queryKey)} status=${status} fetchStatus=${fetchStatus}` +
          ` observers=${query.getObserversCount()}` +
          ` lastData=${dataUpdatedAt ? `${nowEpoch - dataUpdatedAt}ms ago` : 'never'}` +
          (error ? ` error=${String(error)}` : ''),
      )
    }
  }
}

export function startDiagnostics(): void {
  if (!enabled()) return
  log('diagnostics on. Reproduce the stall, then copy this console.')
  log('press Ctrl+Alt+D at any time to dump state on demand')

  // 1. Main-thread heartbeat. A gap much larger than the interval means the
  //    thread was busy; small gaps during a stall mean it was idle.
  const BEAT_MS = 250
  let lastBeat = performance.now()
  window.setInterval(() => {
    const now = performance.now()
    const drift = now - lastBeat - BEAT_MS
    lastBeat = now
    if (drift > 500) {
      log(`MAIN THREAD BLOCKED for ~${Math.round(drift)}ms`)
      dumpState('after a blocked main thread')
    }
  }, BEAT_MS)

  // 2. Long tasks, which name the blocking work more precisely than the
  //    heartbeat can.
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > 250) log(`LONG TASK ${Math.round(entry.duration)}ms`, entry.name)
      }
    }).observe({ entryTypes: ['longtask'] })
  } catch {
    // Not supported in this browser; the heartbeat still covers the question.
  }

  // 3. Navigation vs render. react-router uses the History API, so patching it
  //    catches every in-app navigation; the shell reports RENDER below.
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method].bind(history)
    history[method] = (data: unknown, unused: string, url?: string | URL | null) => {
      const path = String(url ?? window.location.pathname)
      log(`NAV ${method} -> ${path}`)
      pendingNav = { path, started: performance.now() }
      return original(data, unused, url)
    }
  }
  window.addEventListener('popstate', () => {
    log(`NAV popstate -> ${window.location.pathname}`)
    pendingNav = { path: window.location.pathname, started: performance.now() }
  })

  // 4. Requests. A stall with a request that never settles is a network or
  //    lock problem; a stall with nothing in flight is not.
  const originalFetch = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const id = ++requestSeq
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    // Keep the logs readable: the origin repeats on every line otherwise.
    const short = url.replace(/^https?:\/\/[^/]+/, '')
    inFlight.set(id, { url: short, started: performance.now() })
    try {
      const response = await originalFetch(input, init)
      const entry = inFlight.get(id)
      const took = entry ? Math.round(performance.now() - entry.started) : 0
      if (took > 2000) log(`SLOW REQUEST ${took}ms ${response.status} ${short}`)
      return response
    } catch (error) {
      log(`REQUEST FAILED ${short}`, error)
      throw error
    } finally {
      inFlight.delete(id)
    }
  }

  // 5. The recovery signal. If the page appears immediately after these lines,
  //    whatever was stuck was waiting on focus or visibility.
  for (const event of ['focus', 'blur', 'online', 'offline'] as const) {
    window.addEventListener(event, () => {
      log(`WINDOW ${event.toUpperCase()}`)
      if (event === 'focus') dumpState('on window focus (the recovery moment)')
    })
  }
  document.addEventListener('visibilitychange', () => {
    log(`VISIBILITY -> ${document.visibilityState}`)
  })

  // 6. On demand, for the moment the screen is wrong but nothing has logged.
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey && event.altKey && event.key.toLowerCase() === 'd') dumpState('requested by hand')
  })
}

/**
 * Called by the shell after a routed page commits, so a NAV line with no
 * matching RENDER line stands out.
 */
export function noteRender(path: string): void {
  if (!enabled()) return
  const waited = pendingNav ? Math.round(performance.now() - pendingNav.started) : 0
  pendingNav = null
  log(`RENDER ${path}${waited ? ` (${waited}ms after the nav)` : ''}`)
}

