// Clients and engagements are optional. These say what a switched-off one
// takes with it, so every screen leaves out the same things.

export interface OrgModules {
  clients: boolean
  engagements: boolean
}

/** Whether an access entity is still in use. */
export function entityOn(entity: string, modules: OrgModules): boolean {
  if (entity === 'Clients') return modules.clients
  if (entity === 'Engagements') return modules.engagements
  return true
}

/** Whether a built-in placeholder can still be filled. */
export function placeholderOn(key: string, modules: OrgModules): boolean {
  if (key.startsWith('client_')) return modules.clients
  if (key.startsWith('engagement_')) return modules.engagements
  return true
}

/** A rate card for one client or one engagement type goes with its switch. */
export function rateCardOn(card: { clientId: string | null; engagementTypeId: string | null }, modules: OrgModules): boolean {
  return (modules.clients || card.clientId === null) && (modules.engagements || card.engagementTypeId === null)
}
