import { useCurrentTeam } from '@/context/team-context'

/**
 * Forms start country and currency on these defaults. A locked one is fixed,
 * and the server enforces the same lock.
 */
export function useOrgLocale() {
  const { organisation } = useCurrentTeam()
  return {
    defaultCountryCode: organisation?.defaultCountryCode || 'ZA',
    lockCountry: organisation?.lockCountry ?? false,
    defaultCurrency: organisation?.defaultCurrency || 'ZAR',
    lockCurrency: organisation?.lockCurrency ?? false,
  }
}

/** Whether the organisation uses clients and engagements at all. Off, every
 *  field, filter and option that names one is left out. */
export function useOrgModules() {
  const { organisation } = useCurrentTeam()
  return {
    clients: organisation?.clientsEnabled ?? true,
    engagements: organisation?.engagementsEnabled ?? true,
  }
}
