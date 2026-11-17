import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/auth-context'
import { getMyAccess } from '@/lib/api/access-roles'
import type { AccessAction } from '@/lib/constants'
import { QK } from '@/lib/query-keys'
import { REFERENCE_STALE_MS } from '@/lib/constants'

// `can` is only a courtesy gate for the UI: every edge function checks again,
// so a stale `can` never grants anything. While loading or errored it returns
// true, so locks don't flash on and the server still decides.
//
// Keyed by user id as well as the cache clear in auth-context, so permissions
// never carry over between accounts.
export function usePermissions() {
  const { session } = useAuth()
  const query = useQuery({
    queryKey: [QK.myAccess, session?.user.id],
    queryFn: getMyAccess,
    enabled: !!session,
    staleTime: REFERENCE_STALE_MS,
  })

  const permissions = query.data?.permissions

  function can(entity: string, action: AccessAction): boolean {
    if (!permissions) return true // unknown or errored: defer to the server
    const row = permissions.find((p) => p.entity === entity)
    if (!row) return false
    const level = action === 'read' ? row.readLevel : action === 'write' ? row.writeLevel : row.deleteLevel
    return level > 0
  }

  // The level behind the yes/no, for surfaces where Own and All render
  // differently. Null while unknown, so callers hide rather than guess.
  function levelOf(entity: string, action: AccessAction): number | null {
    if (!permissions) return null
    const row = permissions.find((p) => p.entity === entity)
    if (!row) return 0
    return action === 'read' ? row.readLevel : action === 'write' ? row.writeLevel : row.deleteLevel
  }

  // Resolved means settled, success or error. Route guards wait on this, and
  // proceed on error too, or a failed request would leave the app on a blank
  // screen. `can` then fails open and the server stays the real gate.
  return {
    can,
    levelOf,
    landingPath: query.data?.landingPath ?? null,
    isResolved: query.isSuccess || query.isError,
  }
}
