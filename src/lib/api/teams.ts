import { invokeMutation, invokeQuery } from '@/lib/api/invoke'
import type { CategoryField } from '@/lib/document-types'
import type { TeamRole } from '@/lib/constants'
import type { LegalEntity, LegalEntityInput } from '@/types/entities'
import type { Terms } from '@/lib/terms'

const FN = 'team_administration' as const

export interface Organisation {
  id: string
  name: string
  /** Where every country field starts. */
  defaultCountryCode: string
  /** Locked: the only country a record can have. */
  lockCountry: boolean
  defaultCurrency: string
  lockCurrency: boolean
  /** Decides what "today" is. */
  timeZone: string
  /** A date-fns pattern from DATE_FORMATS. */
  dateFormat: string
  /** Off: the organisation works without clients, and they're hidden. */
  clientsEnabled: boolean
  /** Off: the same for engagements. Never on without clients. */
  engagementsEnabled: boolean
  /** On: someone may approve a document they wrote. */
  allowSelfApproval: boolean
  /** Days a removed file stays in the recycle bin; null keeps it until deleted by hand. */
  binRetentionDays: number | null
  /** The kinds of file that may be uploaded: keys of UPLOAD_FILE_TYPES. */
  uploadTypes: string[]
  /** The largest one file may be, in MB. */
  uploadMaxMb: number
  /** The checks on an uploaded file that are switched off: keys of UPLOAD_CHECKS. */
  uploadChecksOff: string[]
  /** What it calls a client and an engagement. */
  terms: Terms
}

export interface OrganisationInput {
  name: string
  defaultCountryCode: string
  lockCountry: boolean
  defaultCurrency: string
  lockCurrency: boolean
  timeZone: string
  dateFormat: string
  clientsEnabled: boolean
  engagementsEnabled: boolean
  allowSelfApproval: boolean
  binRetentionDays: number | null
  uploadTypes: string[]
  uploadMaxMb: number
  terms: Terms
}

/** What switching clients or engagements off would hide. */
export interface ModuleDrift {
  clients: number
  engagements: number
}

/** How many records turning a lock on would move onto the default. */
export interface LocaleDrift {
  country: number
  currency: number
}

/** A team the caller can see: every team for a global admin, their own
 *  otherwise. `myRole` is null where a global admin is not in the team. */
export interface Team {
  id: string
  name: string
  /** The team's default NTT entity; null falls back to the organisation's. */
  defaultEntityId: string | null
  defaultEntityName: string
  memberCount: number
  /** Can be '' on an older team with no country set. */
  countryCode: string
  // Its place in the organisation, kept by global admins.
  /** One of the organisation's business units; null for none. */
  businessUnitId: string | null
  /** One of REGIONS, or '' for none set. */
  region: string
  /** Numbers its documents (CXD-SOW-0042); null for none. */
  referencePrefix: string | null
  /** How its document references are built, such as {prefix}-{category}-{year}-{seq}. */
  referencePattern: string
  /** One of CURRENCIES, or '' for the organisation's (ZAR). */
  defaultCurrency: string
  // How it works, kept by its team admins.
  email: string
  /** Who signs off its documents unless told otherwise. */
  approvers: { personId: string; name: string }[]
  /** The document categories it works in; empty means all of them. */
  categoryIds: string[]
  /** Its team admins, by name. */
  ownerNames: string[]
  /** Inactive: out of the switcher and of new work; what it owns stays. */
  isActive: boolean
  createdAtUtc: string
  myRole: TeamRole | null
}

export interface TeamsOverview {
  organisation: Organisation
  /** Holds Users & Access Roles write: sees every team, runs the organisation. */
  isGlobalAdmin: boolean
  teams: Team[]
}

export interface TeamMember {
  personId: string
  name: string
  email: string
  status: 'active' | 'disabled'
  role: TeamRole
}

/** One of a person's teams, for their detail drawer. */
export interface PersonTeam {
  teamId: string
  name: string
  role: TeamRole
}

export interface GlobalAdmin {
  personId: string
  name: string
  email: string
}

export interface TeamInput {
  name: string
  countryCode: string
  /** The profile half: only what is sent changes. */
  /** '' for none. */
  businessUnitId?: string
  region?: string
  referencePrefix?: string
  referencePattern?: string
  defaultCurrency?: string
  /** Omitted counts as active. */
  isActive?: boolean
}

export function getTeamsOverview() {
  return invokeQuery<TeamsOverview>(FN)
}

export function listTeamMembers(teamId: string) {
  return invokeQuery<{ members: TeamMember[] }>(FN, { resource: 'members', teamId }).then((r) => r.members)
}

export function listPersonTeams(personId: string) {
  return invokeQuery<{ teams: PersonTeam[] }>(FN, { resource: 'person', personId }).then((r) => r.teams)
}

export function listGlobalAdmins() {
  return invokeQuery<{ admins: GlobalAdmin[] }>(FN, { resource: 'admins' }).then((r) => r.admins)
}

export function createTeam(input: TeamInput) {
  return invokeMutation<{ message: string; id: string }>(FN, 'create_team', input)
}

export function updateTeam(teamId: string, input: TeamInput) {
  return invokeMutation<{ message: string }>(FN, 'update_team', { teamId, ...input })
}

export function deleteTeam(teamId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_team', { teamId })
}

/** Replaces the team's whole membership in one transaction. */
export function saveTeamMembers(teamId: string, members: { personId: string; role: TeamRole }[]) {
  return invokeMutation<{ message: string }>(FN, 'save_members', { teamId, members })
}

/** Adds one person to teams the caller runs, as a member, and takes them out of others. */
export function updatePersonTeams(personId: string, addTeamIds: string[], removeTeamIds: string[]) {
  return invokeMutation<{ message: string }>(FN, 'update_person_teams', { personId, addTeamIds, removeTeamIds })
}

/** Which of the checks on an uploaded file are switched off. The whole list, each time. */
export function saveUploadChecks(off: string[]) {
  return invokeMutation<{ message: string }>(FN, 'save_upload_checks', { off })
}

export function updateOrganisation(input: OrganisationInput) {
  return invokeMutation<{ message: string }>(FN, 'update_organisation', input)
}

export function getLocaleDrift(country: string, currency: string) {
  return invokeQuery<{ drift: LocaleDrift }>(FN, { resource: 'locale_drift', country, currency }).then((r) => r.drift)
}

export function getModuleDrift() {
  return invokeQuery<{ drift: ModuleDrift }>(FN, { resource: 'module_drift' }).then((r) => r.drift)
}

/** A unit in use is switched off rather than deleted. */
export interface BusinessUnit {
  id: string
  name: string
  isActive: boolean
  /** Teams in this unit. */
  teamCount: number
}

export interface BusinessUnitInput {
  name: string
  isActive?: boolean
}

export function listBusinessUnits() {
  return invokeQuery<{ units: BusinessUnit[] }>(FN, { resource: 'business_units' }).then((r) => r.units)
}

export function createBusinessUnit(input: BusinessUnitInput) {
  return invokeMutation<{ message: string; id: string }>(FN, 'create_business_unit', input)
}

export function updateBusinessUnit(unitId: string, input: BusinessUnitInput) {
  return invokeMutation<{ message: string }>(FN, 'update_business_unit', { unitId, ...input })
}

/** Refused while anything uses it. */
export function deleteBusinessUnit(unitId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_business_unit', { unitId })
}

/** Refused while anything uses it. */
export function deleteEngagementType(typeId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_engagement_type', { typeId })
}

/** A type in use is switched off rather than deleted. */
export interface EngagementType {
  id: string
  name: string
  sortOrder: number
  isActive: boolean
  /** Live engagements of this type. */
  engagementCount: number
  /** The business units it's offered to; none means all of them. */
  businessUnitIds: string[]
}

export interface EngagementTypeInput {
  name: string
  businessUnitIds: string[]
  isActive?: boolean
  sortOrder?: number
}

export function listEngagementTypes() {
  return invokeQuery<{ types: EngagementType[] }>(FN, { resource: 'engagement_types' }).then((r) => r.types)
}

export function createEngagementType(input: EngagementTypeInput) {
  return invokeMutation<{ message: string; id: string }>(FN, 'create_engagement_type', input)
}

export function updateEngagementType(typeId: string, input: EngagementTypeInput) {
  return invokeMutation<{ message: string }>(FN, 'update_engagement_type', { typeId, ...input })
}

/** Our legal entities: the NTT companies a document can be from. */
export function listOurEntities() {
  return invokeQuery<{ entities: LegalEntity[] }>(FN, { resource: 'our_entities' }).then((r) => r.entities)
}

export function saveOurEntity(input: LegalEntityInput) {
  return invokeMutation<{ message: string; id: string }>(FN, 'save_our_entity', input)
}

export function deleteOurEntity(entityId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_our_entity', { entityId })
}

export interface TeamSettingsInput {
  /** Null hands the choice back to the organisation's default. */
  defaultEntityId: string | null
  email: string
  approverIds: string[]
}

/** A team admin's settings, saved together in one transaction. */
export function saveTeamSettings(teamId: string, input: TeamSettingsInput) {
  return invokeMutation<{ message: string }>(FN, 'save_team_settings', { teamId, ...input })
}

/** A kind of file. One that files use is switched off rather than deleted. */
export interface DocumentCategory {
  id: string
  name: string
  /** A short code such as SOW; '' when it has none. */
  code: string
  sortOrder: number
  isActive: boolean
  /** Binding paper also takes a reference and effective dates. */
  isBinding: boolean
  /** Years an approved file is kept; null for none. */
  retentionYears: number | null
  /** Files of this category. */
  fileCount: number
  /** Who it's offered to; an empty list is everyone. */
  engagementTypeIds: string[]
  businessUnitIds: string[]
  /** The fields its files answer. */
  fields: CategoryField[]
}

export function listDocumentCategories() {
  return invokeQuery<{ categories: DocumentCategory[] }>(FN, { resource: 'categories' }).then((r) => r.categories)
}

export function saveDocumentCategory(input: {
  categoryId?: string
  name: string
  code: string
  /** Years an approved file is kept; null for none. */
  retentionYears: number | null
  isActive?: boolean
  isBinding?: boolean
  engagementTypeIds: string[]
  businessUnitIds: string[]
  /** Not sent leaves its fields as they are. */
  fields?: CategoryField[]
}) {
  return invokeMutation<{ message: string; id?: string }>(FN, 'save_document_category', input)
}

export function deleteDocumentCategory(categoryId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_document_category', { categoryId })
}

/** A type a file on one record may be. */
export interface DocumentTypeOption {
  name: string
  binding: boolean
  /** The fields a file of this type answers. */
  fields: CategoryField[]
}

/** The categories offered to one client or engagement; every active one when it isn't saved yet. */
export function getDocumentTypes(record: 'engagement' | 'client', recordId: string | null) {
  return invokeQuery<{ types: DocumentTypeOption[] }>(FN, { resource: 'document_types', record, recordId: recordId ?? undefined }).then((r) => r.types)
}

// ── Approver groups and approval rules ──────────────────────────────────────
export interface ApproverGroup {
  id: string
  /** Null for a group kept for the whole organisation. */
  teamId: string | null
  name: string
  /** Every member approves, rather than any one. */
  requiresAll: boolean
  members: { personId: string; name: string }[]
  /** The rules that send files to it. */
  ruleCount: number
}

export interface ApproverGroups {
  groups: ApproverGroup[]
  canEditOrganisation: boolean
  canEditTeam: boolean
}

/** The organisation's groups, and one team's when a team is named. */
export function listApproverGroups(teamId: string | null) {
  return invokeQuery<ApproverGroups>(FN, { resource: 'approver_groups', teamId: teamId ?? undefined })
}

export function saveApproverGroup(input: { groupId?: string; teamId: string | null; name: string; requiresAll: boolean; memberIds: string[] }) {
  return invokeMutation<{ message: string; id?: string }>(FN, 'save_approver_group', input)
}

export function deleteApproverGroup(groupId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_approver_group', { groupId })
}

/** The folders a new client or engagement starts with. */
export interface FolderTemplate {
  id: string
  kind: 'client' | 'engagement'
  /** Null for any team, or any type. Always null on the client template. */
  teamId: string | null
  engagementTypeId: string | null
  /** One path per folder ("Contracts/Signed"), a parent before what is inside it. */
  folders: string[]
}

export function listFolderTemplates() {
  return invokeQuery<{ templates: FolderTemplate[] }>(FN, { resource: 'folder_templates' }).then((r) => r.templates)
}

/** Changes a template's folders, or with no id makes the template for that kind, team and type. */
export function saveFolderTemplate(input: {
  templateId?: string
  kind: FolderTemplate['kind']
  teamId: string | null
  engagementTypeId: string | null
  folders: string[]
}) {
  return invokeMutation<{ message: string; id: string }>(FN, 'save_folder_template', input)
}

export function deleteFolderTemplate(templateId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_folder_template', { templateId })
}

export type RuleScope = 'team' | 'client' | 'engagement'

export interface ApprovalRules {
  rules: { categoryId: string; groupId: string }[]
  /** What an engagement falls back to: its client's rules, then its team's. */
  inherited: { categoryId: string; groupId: string; from: 'client' | 'team' }[]
  /** The groups a rule here can name. */
  groups: { id: string; teamId: string | null; name: string; requiresAll: boolean }[]
  categories: { id: string; name: string; isActive: boolean }[]
  canEdit: boolean
}

export function getApprovalRules(scope: RuleScope, id: string) {
  return invokeQuery<ApprovalRules>(FN, { resource: 'approval_rules', scope, id })
}

/** What a client or engagement not saved yet could be given: no rules of its own. */
export function getApprovalRuleOptions(teamId: string | null, clientId: string | null) {
  return invokeQuery<ApprovalRules>(FN, {
    resource: 'approval_rule_options',
    teamId: teamId ?? undefined,
    clientId: clientId ?? undefined,
  })
}

/** Sets or changes one category's rule; no group removes it. */
export function setApprovalRule(input: { scope: RuleScope; id: string; categoryId: string; groupId: string | null }) {
  return invokeMutation<{ message: string }>(FN, 'set_approval_rule', input)
}
