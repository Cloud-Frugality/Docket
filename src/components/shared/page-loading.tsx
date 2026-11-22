import { createContext, useContext, useEffect } from 'react'
import { Spinner } from '@/components/ui/spinner'

/**
 * How a waiting page tells the shell it is still waiting: called when the
 * spinner shows, and what it returns is called when the spinner goes. The
 * shell holds the rail back until the first page is in.
 */
export const PageWaitContext = createContext<() => () => void>(() => () => {})

/**
 * A page waiting: for its chunk, its route guard or its first data. All of
 * them use this, and it sits in the middle of the screen exactly where
 * ScreenLoading does, so every wait reads as the one spinner.
 */
export function PageLoading() {
  const wait = useContext(PageWaitContext)
  useEffect(() => wait(), [wait])
  return (
    <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
      <Spinner className="size-6" />
    </div>
  )
}

/**
 * The same spinner before the shell exists: the session check, the MFA check,
 * a route chunk. Full viewport, since there's no rail yet.
 */
export function ScreenLoading() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-background">
      <Spinner className="size-6" />
    </div>
  )
}
