import { Spinner } from '@/components/ui/spinner'

/**
 * The content area waiting, for a page's chunk or its route guard. Both use
 * this so they read as one wait rather than two. It fills the area beside the
 * rail, so the rail never blinks. min-h-full rather than flex-1 because
 * <main> isn't a column container, so flex-1 would leave the spinner near the top.
 */
export function PageLoading() {
  return (
    <div className="flex min-h-full items-center justify-center">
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
