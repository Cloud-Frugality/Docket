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
  documentHistory: 'document-history',
  documentAccess: 'document-access',
  documentFolders: 'document-folders',
  // The record of files destroyed at the end of their retention.
  documentDisposals: 'document-disposals',
  // Where the caller may move a file to.
  moveTargets: 'move-targets',
  // One file's approval, hold and retention, and Home's lists and counts.
  fileApproval: 'file-approval',
  documentDashboard: 'document-dashboard',
  // The categories a file's type is picked from, and the ones one record is offered.
  documentCategories: 'document-categories',
  documentTypes: 'document-types',
  // Who approves which category: the groups, and one record's rules.
  approverGroups: 'approver-groups',
  folderTemplates: 'folder-templates',
  approvalRules: 'approval-rules',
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
