// Which team the switcher is on. It's a context, not a permission: it picks
// where new items go and the default list filter, while the server decides
// what a person may see.

/** The "All teams" choice, offered to global admins and people in several teams. */
export const ALL_TEAMS = 'all'

/** Whether the switcher offers "All teams". */
export function offersAllTeams(isGlobalAdmin: boolean, teamCount: number): boolean {
  return isGlobalAdmin || teamCount > 1
}

/**
 * The team to show: the stored choice while it is still one of the caller's
 * options, else "All teams" where offered, else their only team, else null
 * (no team at all).
 */
export function resolveCurrentTeam(stored: string | null, teamIds: readonly string[], allOffered: boolean): string | null {
  if (stored === ALL_TEAMS && allOffered) return ALL_TEAMS
  if (stored && teamIds.includes(stored)) return stored
  if (allOffered) return ALL_TEAMS
  return teamIds[0] ?? null
}
