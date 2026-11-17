import { Navigate } from 'react-router'
import { usePermissions } from '@/hooks/use-permissions'
import { LANDING_PAGES } from '@/lib/constants'
import { PageLoading } from '@/components/shared/page-loading'

// The index route: sends a signed-in user to their role's Default Landing View,
// or Home when the role names none (or one they can no longer read).
export default function LandingRedirect() {
  const { landingPath, can, isResolved } = usePermissions()

  // Redirecting before access loads would guess wrong for non-admins and then
  // jump.
  if (!isResolved) return <PageLoading />

  const landing = LANDING_PAGES.find((p) => p.path === landingPath && can(p.entity, 'read'))
  return <Navigate to={landing?.path ?? '/home'} replace />
}
