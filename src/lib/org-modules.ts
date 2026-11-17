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
