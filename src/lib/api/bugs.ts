import { invokeMutation } from '@/lib/api/invoke'

const FN = 'bug_administration' as const

export interface CreateBugReportInput {
  title: string
  location: string
  defectType: string
  severity: string
  browser: string
  /** Omit to let the server default it to Open. */
  status?: string
  description: string
  stepsToReproduce?: string
  // Base64 (no data-URL prefix). Sent through the edge function rather than
  // uploaded from the browser, so the client needs no write access to storage.
  screenshot?: { contentType: string; dataBase64: string }
  // Captured automatically, not typed by the reporter.
  route?: string
  userAgent?: string
  viewport?: string
}

export function createBugReport(input: CreateBugReportInput) {
  return invokeMutation<{ message: string; reference: string }>(FN, 'create', input)
}

/** The browser this is, in the defect board's vocabulary. Edge first: its
 *  user agent also says Chrome. */
function browserName(): string {
  const ua = navigator.userAgent
  if (/Edg\//.test(ua)) return 'Edge'
  if (/Firefox\//.test(ua)) return 'Firefox'
  if (/Chrome\//.test(ua)) return 'Chrome'
  if (/Safari\//.test(ua)) return 'Safari'
  return 'Other'
}

const reportedCrashes = new Set<string>()

/**
 * Tell the server a page crashed. Fire and forget: a report that fails to send
 * must never cause a second crash on the crash screen.
 */
export function reportCrash(error: Error, componentStack: string | null | undefined) {
  // Once per crash per tab: a page that keeps re-crashing (a render loop, or a
  // dev server hot-reloading a broken page) would otherwise log a row each time.
  const signature = `${window.location.pathname}|${error.message}`
  if (reportedCrashes.has(signature)) return
  reportedCrashes.add(signature)
  invokeMutation(FN, 'record_crash', {
    message: error.message || error.name || 'Unknown error',
    stack: error.stack ?? '',
    componentStack: componentStack ?? '',
    route: window.location.pathname + window.location.search,
    browser: browserName(),
    userAgent: navigator.userAgent,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
  }).catch(() => {
    // Nothing more to do: the console line in the boundary still has it.
  })
}
