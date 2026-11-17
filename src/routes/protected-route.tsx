import { useEffect } from 'react'
import { notifyError } from '@/lib/notify'
import { Navigate, Outlet } from 'react-router'
import { useAuth } from '@/context/auth-context'
import { usePermissions } from '@/hooks/use-permissions'
import { PageLoading, ScreenLoading } from '@/components/shared/page-loading'

// Gates on a valid Supabase session.
export function RequireAuth() {
  const { session, loading } = useAuth()

  // The sign-in path's one spinner.
  if (loading) return <ScreenLoading />
  if (!session) return <Navigate to="/sign-in" replace />

  return <Outlet />
}

// The bounce home stays clean, but the user gets one line saying why, so a
// colleague's shared link doesn't just look broken.
function useDeniedToast(denied: boolean, message: string) {
  useEffect(() => {
    if (denied) notifyError(message)
  }, [denied, message])
}

// Renders its child routes only if the caller can read `entity`, otherwise
// sends them home. Waits for permissions first, so a deep link never flashes
// the page's failing 403 queries before the redirect.
export function RequirePermission({ entity }: { entity: string }) {
  const { can, isResolved } = usePermissions()

  const denied = isResolved && !can(entity, 'read')
  useDeniedToast(denied, 'You do not have access to that page.')

  // A spinner rather than nothing: this sits just before the Suspense that loads
  // the page chunk, and a blank frame read as two separate loads.
  if (!isResolved) return <PageLoading />
  if (denied) return <Navigate to="/" replace />

  return <Outlet />
}
