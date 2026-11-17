import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { isChunkLoadError } from '@/lib/chunk-load'
import { reportCrash } from '@/lib/api/bugs'

// Keeps a render error from blanking the whole app. AppShell mounts this
// around the routed page, keyed by pathname, so the rail keeps working and
// navigating away resets it.
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // The server logs can't see a browser crash, so it's reported as a bug.
    // A stale chunk isn't a crash, since a reload fixes it.
    console.error('Render error caught by route boundary:', error, info.componentStack)
    if (!isChunkLoadError(error)) reportCrash(error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      // The app was rebuilt under this tab. Try Again would fetch the same
      // missing file, so offer a reload instead.
      if (isChunkLoadError(this.state.error)) {
        return (
          <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="text-body text-foreground">A new version is available</p>
            <p className="text-helper text-muted-foreground">
              This page could not load because the app was updated. Reload to pick it up. Anything you have typed
              elsewhere is not affected.
            </p>
            <Button
              className="mt-2 h-row px-6 text-body font-normal"
              onClick={() => window.location.reload()}
            >
              Reload
            </Button>
          </div>
        )
      }
      return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2 px-6 text-center">
          <p className="text-body text-foreground">Something went wrong on this page</p>
          <p className="text-helper text-muted-foreground">
            The rest of the app is unaffected. Try again, or use the menu to go somewhere else.
          </p>
          <Button className="mt-2 h-row px-6 text-body font-normal" onClick={() => this.setState({ error: null })}>
            Try Again
          </Button>
        </div>
      )
    }
    return this.props.children
  }
}

/**
 * The boundary above the shell, for the sign-in screens, the MFA gate and the
 * shell's own drawers. Without it React drops the whole root and leaves a
 * blank page nobody hears about.
 */
export class RootErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Render error caught by root boundary:', error, info.componentStack)
    if (!isChunkLoadError(error)) reportCrash(error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    const stale = isChunkLoadError(this.state.error)
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-2 bg-background px-6 text-center">
        <p className="text-body text-foreground">{stale ? 'A new version is available' : 'Something went wrong'}</p>
        <p className="text-helper text-muted-foreground">
          {stale
            ? 'This page could not load because the app was updated. Reload to pick it up.'
            : 'The app could not continue. Reload to start again; nothing saved is affected.'}
        </p>
        <Button className="mt-2 h-row px-6 text-body font-normal" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    )
  }
}

// Dev only: add ?crash=1 to any URL to see the error screen. The branch is
// dropped from production builds.
export function CrashProbe() {
  const [params] = useSearchParams()
  if (import.meta.env.DEV && params.get('crash')) {
    throw new Error('Deliberate test crash (?crash=1). This is the error boundary working.')
  }
  return null
}
