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
  engagements: 'engagements',
  engagementDocuments: 'engagement-documents',
  engagementTypes: 'engagement-types',
  businessUnits: 'business-units',
  // Templates: the list, one open draft, what publishing it would
  // change, its versions, and the document categories.
  templates: 'templates',
  templateDetail: 'template-detail',
  templatePublishPreview: 'template-publish-preview',
  templateVersions: 'template-versions',
  documentCategories: 'document-categories',
  // Documents made from templates: the list, one document, the templates a
  // new one can use and one template's form.
  generatedDocuments: 'generated-documents',
  generatedDocument: 'generated-document',
  generationTemplates: 'generation-templates',
  generationForm: 'generation-form',
  // One draft's instructions, proposed changes and unlock requests.
  documentReview: 'document-review',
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
  rateCards: 'rate-cards',
  accessRoles: 'access-roles',
  accessRoleUsers: 'access-role-users',
  myAccess: 'my-access',
  // Text assistance: the organisation's description, and one person's own
  // choice about being offered a tidy-up when they save.
  aiSettings: 'ai-settings',
  aiPreference: 'ai-preference',
} as const
