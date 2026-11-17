// Query-key roots shared by the hooks and the realtime invalidation map, so the
// two can't drift apart.
export const QK = {
  clients: 'clients',
  // Attachments on a client and a feature request.
  clientDocuments: 'client-documents',
  featureRequestDocuments: 'feature-request-documents',
  // The Documents page: its pages, its filter options, and one
  // file's versions. Every record's document change refreshes these too.
  documents: 'documents',
  documentFacets: 'document-facets',
  documentVersions: 'document-versions',
  // One file's approval, hold and retention; Home's lists and counts; and
  // how long each type is kept.
  fileApproval: 'file-approval',
  documentDashboard: 'document-dashboard',
  documentRetention: 'document-retention',
  engagements: 'engagements',
  engagementDocuments: 'engagement-documents',
  engagementTypes: 'engagement-types',
  businessUnits: 'business-units',
  // Legal entities: ours, and one client's.
  ourEntities: 'our-entities',
  clientEntities: 'client-entities',
  people: 'people',
  // The organisation and the caller's teams, one team's members, one person's
  // teams, and the global admins.
  teams: 'teams',
  teamMembers: 'team-members',
  personTeams: 'person-teams',
  globalAdmins: 'global-admins',
  featureRequests: 'feature-requests',
  accessRoles: 'access-roles',
  accessRoleUsers: 'access-role-users',
  myAccess: 'my-access',
} as const
