import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { prefStorage } from '@/lib/storage-consent'
import { setDateSettings } from '@/lib/format'
import { setTerms } from '@/lib/terms'
import { ALL_TEAMS, offersAllTeams, resolveCurrentTeam } from '@/lib/current-team'
import { useTeamsOverview } from '@/hooks/use-teams'
import type { Organisation, Team } from '@/lib/api/teams'

// The current team only decides where new items go and the default list
// filter. It never widens what anyone may see; the server decides that.
const STORAGE_KEY = 'stencil-current-team'

interface TeamContextValue {
  organisation: Organisation | null
  /** Only the active teams the caller can see (the Teams page lists them all). */
  teams: Team[]
  isGlobalAdmin: boolean
  /** Whether "All teams" is one of the switcher's options. */
  allOffered: boolean
  /** A team id, ALL_TEAMS, or null when the person is in no team. */
  currentTeamId: string | null
  /** The selected team, or null for "All teams" and for no team. */
  currentTeam: Team | null
  setCurrentTeamId: (id: string) => void
  isLoading: boolean
}

const TeamContext = createContext<TeamContextValue | null>(null)

export function TeamProvider({ children }: { children: ReactNode }) {
  const overview = useTeamsOverview()
  const [stored, setStored] = useState<string | null>(() => prefStorage.getItem(STORAGE_KEY))

  const setCurrentTeamId = useCallback((id: string) => {
    setStored(id)
    prefStorage.setItem(STORAGE_KEY, id)
  }, [])

  // Set before the children render, so their dates already use the settings.
  const organisation = overview.data?.organisation
  if (organisation) {
    setDateSettings(organisation)
    setTerms(organisation.terms)
  }

  const value = useMemo<TeamContextValue>(() => {
    // Inactive teams leave the switcher and every "new item goes here" choice.
    const teams = (overview.data?.teams ?? []).filter((t) => t.isActive)
    const isGlobalAdmin = overview.data?.isGlobalAdmin ?? false
    const allOffered = offersAllTeams(isGlobalAdmin, teams.length)
    const currentTeamId = resolveCurrentTeam(stored, teams.map((t) => t.id), allOffered)
    return {
      organisation: overview.data?.organisation ?? null,
      teams,
      isGlobalAdmin,
      allOffered,
      currentTeamId,
      currentTeam: teams.find((t) => t.id === currentTeamId) ?? null,
      setCurrentTeamId,
      isLoading: overview.isLoading,
    }
  }, [overview.data, overview.isLoading, stored, setCurrentTeamId])

  return <TeamContext.Provider value={value}>{children}</TeamContext.Provider>
}

export function useCurrentTeam(): TeamContextValue {
  const value = useContext(TeamContext)
  if (!value) throw new Error('useCurrentTeam must be used inside TeamProvider')
  return value
}

export { ALL_TEAMS }
