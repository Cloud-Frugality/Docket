import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  deleteApproverGroup,
  deleteFolderTemplate,
  getApprovalRuleOptions,
  listFolderTemplates,
  saveFolderTemplate,
  getApprovalRules,
  listApproverGroups,
  saveApproverGroup,
  setApprovalRule,
  type RuleScope,
  deleteDocumentCategory,
  getDocumentTypes,
  listDocumentCategories,
  saveDocumentCategory,
  createBusinessUnit,
  createEngagementType,
  createTeam,
  deleteBusinessUnit,
  deleteEngagementType,
  deleteTeam,
  getTeamsOverview,
  listBusinessUnits,
  listEngagementTypes,
  listGlobalAdmins,
  deleteOurEntity,
  listOurEntities,
  listPersonTeams,
  listTeamMembers,
  saveOurEntity,
  saveTeamMembers,
  saveTeamSettings,
  updateBusinessUnit,
  updateEngagementType,
  saveUploadChecks,
  updateOrganisation,
  updatePersonTeams,
  getLocaleDrift,
  getModuleDrift,
  updateTeam,
  type BusinessUnitInput,
  type EngagementTypeInput,
  type TeamInput,
  type TeamSettingsInput,
  type OrganisationInput,
} from '@/lib/api/teams'
import type { TeamRole } from '@/lib/constants'
import { QK } from '@/lib/query-keys'
import type { LegalEntityInput } from '@/types/entities'
import { useInvalidatingMutation } from '@/hooks/use-invalidating-mutation'

const TEAMS_KEY = [QK.teams] as const
// Every team change can move a person's team list and a team's member list.
const TEAM_KEYS = [TEAMS_KEY, [QK.teamMembers], [QK.personTeams]] as const

/** The organisation and the teams the caller can see. Every signed-in user
 *  reads it: the team switcher is built from it. */
export function useTeamsOverview(enabled = true) {
  return useQuery({ queryKey: TEAMS_KEY, queryFn: getTeamsOverview, enabled })
}

export function useTeamMembers(teamId: string | null) {
  return useQuery({
    queryKey: [QK.teamMembers, teamId],
    queryFn: () => listTeamMembers(teamId!),
    enabled: !!teamId,
  })
}

export function usePersonTeams(personId: string | null) {
  return useQuery({
    queryKey: [QK.personTeams, personId],
    queryFn: () => listPersonTeams(personId!),
    enabled: !!personId,
  })
}

export function useGlobalAdmins(enabled = true) {
  return useQuery({ queryKey: [QK.globalAdmins], queryFn: listGlobalAdmins, enabled })
}

function useTeamMutation<TVars, TData>(fn: (vars: TVars) => Promise<TData>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all(TEAM_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  })
}

// These four are fired from drawers, which show the failure in place.
export function useCreateTeam() {
  return useTeamMutation((input: TeamInput) => createTeam(input))
}

export function useUpdateTeam() {
  return useTeamMutation(({ teamId, input }: { teamId: string; input: TeamInput }) => updateTeam(teamId, input))
}

export function useSaveTeamMembers() {
  return useTeamMutation(
    ({ teamId, members }: { teamId: string; members: { personId: string; role: TeamRole }[] }) =>
      saveTeamMembers(teamId, members),
  )
}

export function useUpdatePersonTeams() {
  return useTeamMutation(
    ({ personId, addTeamIds, removeTeamIds }: { personId: string; addTeamIds: string[]; removeTeamIds: string[] }) =>
      updatePersonTeams(personId, addTeamIds, removeTeamIds),
  )
}

// A lock moves records onto the default, so everything that shows a country
// or currency refreshes with it.
export function useUpdateOrganisation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: OrganisationInput) => updateOrganisation(input),
    onSuccess: () => queryClient.invalidateQueries(),
  })
}

export function useSaveUploadChecks() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: saveUploadChecks,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QK.teams] }),
  })
}

/** Asked just before a lock is turned on, for its confirmation. */
export function useLocaleDriftCheck() {
  return useMutation({ mutationFn: ({ country, currency }: { country: string; currency: string }) => getLocaleDrift(country, currency) })
}

/** Asked just before clients or engagements are switched off, for its confirmation. */
export function useModuleDriftCheck() {
  return useMutation({ mutationFn: getModuleDrift })
}

// Fired from a ConfirmDialog with nothing open beneath to catch it.
export function useDeleteTeam() {
  return useInvalidatingMutation(TEAM_KEYS, (teamId: string) => deleteTeam(teamId), 'Unable to delete that team.')
}

// ── Business units ─────────────────────────────────────────────────────────
const UNITS_KEY = [QK.businessUnits] as const

export function useBusinessUnits(enabled = true) {
  return useQuery({ queryKey: UNITS_KEY, queryFn: listBusinessUnits, enabled })
}

function useUnitMutation<TVars, TData>(fn: (vars: TVars) => Promise<TData>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: UNITS_KEY }),
  })
}

export function useCreateBusinessUnit() {
  return useUnitMutation((input: BusinessUnitInput) => createBusinessUnit(input))
}

export function useUpdateBusinessUnit() {
  return useUnitMutation(({ unitId, input }: { unitId: string; input: BusinessUnitInput }) => updateBusinessUnit(unitId, input))
}

export function useDeleteBusinessUnit() {
  return useUnitMutation((unitId: string) => deleteBusinessUnit(unitId))
}

// ── Engagement types ───────────────────────────────────────────────────────
const TYPES_KEY = [QK.engagementTypes] as const

/** Every type, in the order global admins set. Forms offer only the active
 *  ones; the settings list shows them all. */
export function useEngagementTypes(enabled = true) {
  return useQuery({ queryKey: TYPES_KEY, queryFn: listEngagementTypes, enabled })
}

function useTypeMutation<TVars, TData>(fn: (vars: TVars) => Promise<TData>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    // A rename shows on every engagement card of that type.
    onSuccess: () =>
      Promise.all([TYPES_KEY, [QK.engagements]].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  })
}

export function useCreateEngagementType() {
  return useTypeMutation((input: EngagementTypeInput) => createEngagementType(input))
}

export function useUpdateEngagementType() {
  return useTypeMutation(({ typeId, input }: { typeId: string; input: EngagementTypeInput }) =>
    updateEngagementType(typeId, input),
  )
}

export function useDeleteEngagementType() {
  return useTypeMutation((typeId: string) => deleteEngagementType(typeId))
}

// ── Our legal entities ──────────────────────────────────────────────────────
export function useOurEntities(enabled = true) {
  return useQuery({ queryKey: [QK.ourEntities], queryFn: listOurEntities, enabled })
}

// Fired from drawers, which show failures in place. Teams and engagements
// show their entity by name, so they refresh too.
export function useSaveOurEntity() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: LegalEntityInput) => saveOurEntity(input),
    onSuccess: () =>
      Promise.all([[QK.ourEntities], TEAMS_KEY, [QK.engagements]].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  })
}

export function useDeleteOurEntity() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (entityId: string) => deleteOurEntity(entityId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QK.ourEntities] }),
  })
}

// A team admin's settings: default entity, email, approvers, categories.
export function useSaveTeamSettings() {
  return useTeamMutation(({ teamId, input }: { teamId: string; input: TeamSettingsInput }) => saveTeamSettings(teamId, input))
}

// ── Document categories ─────────────────────────────────────────────────────
export function useDocumentCategories(enabled = true) {
  return useQuery({ queryKey: [QK.documentCategories], queryFn: listDocumentCategories, enabled })
}

// A rename shows on every file of that category, and changes what the forms offer.
const CATEGORY_KEYS = [[QK.documentCategories], [QK.documentTypes], [QK.documents], [QK.documentFacets], [QK.engagementDocuments], [QK.clientDocuments]] as const

export function useSaveDocumentCategory() {
  return useInvalidatingMutation(CATEGORY_KEYS, saveDocumentCategory, 'Unable to save the document category.')
}

export function useDeleteDocumentCategory() {
  return useInvalidatingMutation(CATEGORY_KEYS, deleteDocumentCategory, 'Unable to delete the document category.')
}

/** The types a file on one client or engagement may be. */
export function useDocumentTypes(record: 'engagement' | 'client', recordId: string | null, enabled: boolean) {
  return useQuery({ queryKey: [QK.documentTypes, record, recordId], queryFn: () => getDocumentTypes(record, recordId), enabled })
}

// ── Approver groups and approval rules ──────────────────────────────────────
// A group or rule change moves who a waiting file is with.
const APPROVAL_KEYS = [[QK.approverGroups], [QK.approvalRules], [QK.fileApproval], [QK.documentDashboard]] as const

export function useFolderTemplates(enabled = true) {
  return useQuery({ queryKey: [QK.folderTemplates], queryFn: listFolderTemplates, enabled })
}

export function useSaveFolderTemplate() {
  return useInvalidatingMutation([[QK.folderTemplates]], saveFolderTemplate, 'Unable to save the folder template.')
}

export function useDeleteFolderTemplate() {
  return useInvalidatingMutation([[QK.folderTemplates]], deleteFolderTemplate, 'Unable to delete the folder template.')
}

export function useApproverGroups(teamId: string | null, enabled = true) {
  return useQuery({ queryKey: [QK.approverGroups, teamId], queryFn: () => listApproverGroups(teamId), enabled })
}

export function useSaveApproverGroup() {
  return useInvalidatingMutation(APPROVAL_KEYS, saveApproverGroup, 'Unable to save the approver group.')
}

export function useDeleteApproverGroup() {
  return useInvalidatingMutation(APPROVAL_KEYS, deleteApproverGroup, 'Unable to delete the approver group.')
}

export function useApprovalRules(scope: RuleScope, id: string | null, enabled = true) {
  return useQuery({
    queryKey: [QK.approvalRules, scope, id],
    queryFn: () => getApprovalRules(scope, id as string),
    enabled: enabled && !!id,
  })
}

export function useApprovalRuleOptions(teamId: string | null, clientId: string | null, enabled = true) {
  return useQuery({
    queryKey: [QK.approvalRules, 'new', teamId, clientId],
    queryFn: () => getApprovalRuleOptions(teamId, clientId),
    enabled,
  })
}

export function useSetApprovalRule() {
  return useInvalidatingMutation(APPROVAL_KEYS, setApprovalRule, 'Unable to save the approval rule.')
}
