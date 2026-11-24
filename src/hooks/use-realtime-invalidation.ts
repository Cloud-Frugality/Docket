import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { QK } from '@/lib/query-keys'

// Database triggers broadcast on the private 'app:invalidate' channel when a
// shared table changes, so one person's save refreshes another's open view.
// The signal carries only the table name, never row data.
//
// The map is deliberately generous, matching what the mutation hooks
// invalidate, so no dependent view is left stale. react-query only refetches
// what's mounted.
const INVALIDATE: Record<string, string[]> = {
  engagements: [QK.engagements, QK.clients],
  clients: [QK.clients],
  engagement_types: [QK.engagementTypes, QK.engagements],
  business_units: [QK.businessUnits],
  legal_entities: [QK.ourEntities, QK.clientEntities, QK.teams, QK.engagements],
  profiles: [QK.people],
  // The two record tables the Documents page lists.
  engagement_documents: [QK.engagementDocuments, QK.documents, QK.documentFacets, QK.documentVersions, QK.fileApproval, QK.documentDashboard, QK.documentFolders],
  client_documents: [QK.clientDocuments, QK.documents, QK.documentFacets, QK.documentVersions, QK.fileApproval, QK.documentDashboard, QK.documentFolders],
  document_folders: [QK.documentFolders],
  document_events: [QK.documentHistory],
  document_disposals: [QK.documentDisposals],
  // Who may see what changes every list of files and folders.
  document_access: [QK.documentAccess, QK.documentFolders, QK.documents, QK.documentFacets, QK.documentVersions, QK.documentDashboard, QK.engagementDocuments, QK.clientDocuments],
  // A share changes what the person it names sees.
  document_shares: [QK.documentAccess, QK.documents, QK.documentFacets, QK.documentVersions, QK.documentDashboard],
  document_categories: [QK.documentCategories, QK.documentTypes],
  document_category_engagement_types: [QK.documentCategories, QK.documentTypes],
  document_category_business_units: [QK.documentCategories, QK.documentTypes],
  // Who a waiting file is with follows the groups, their members and the rules.
  folder_templates: [QK.folderTemplates],
  approver_groups: [QK.approverGroups, QK.approvalRules, QK.fileApproval, QK.documentDashboard],
  approver_group_members: [QK.approverGroups, QK.fileApproval, QK.documentDashboard],
  approval_rules: [QK.approvalRules, QK.approverGroups, QK.fileApproval, QK.documentDashboard],
  document_approvals: [QK.fileApproval, QK.documentDashboard],
  // Role changes reach other sessions' can() gates without waiting out the
  // stale time.
  access_roles: [QK.myAccess, QK.accessRoles, QK.accessRoleUsers],
  access_role_permissions: [QK.myAccess, QK.accessRoles],
  user_access_roles: [QK.myAccess, QK.accessRoleUsers, QK.people, QK.globalAdmins],
  // The switcher, the Teams and Organisation settings and a person's team list
  // all read from these.
  organisations: [QK.teams],
  teams: [QK.teams, QK.personTeams],
  team_members: [QK.teams, QK.teamMembers, QK.personTeams],
  // A team's approvers and categories ride the teams overview.
  team_approvers: [QK.teams],
  engagement_type_business_units: [QK.engagementTypes],
}

// One mutation can write several tables in quick succession, so a burst of
// signals is collected and flushed once, giving one refetch per key.
const FLUSH_MS = 200

export function useRealtimeInvalidation() {
  const queryClient = useQueryClient()

  useEffect(() => {
    const pending = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | null = null

    const flush = () => {
      timer = null
      for (const key of pending) {
        void queryClient.invalidateQueries({ queryKey: [key] })
      }
      pending.clear()
    }

    const channel = supabase
      .channel('app:invalidate', { config: { private: true } })
      .on('broadcast', { event: 'change' }, (message) => {
        const table = typeof message.payload?.table === 'string' ? message.payload.table : ''
        for (const key of INVALIDATE[table] ?? []) pending.add(key)
        if (pending.size > 0 && timer === null) timer = setTimeout(flush, FLUSH_MS)
      })
      .subscribe((status) => {
        // Without the channel data is still fresh within staleTime, so a
        // failure only warns.
        if (status === 'CHANNEL_ERROR') console.warn('Realtime invalidation channel failed; falling back to staleTime.')
      })

    return () => {
      if (timer !== null) clearTimeout(timer)
      void supabase.removeChannel(channel)
    }
  }, [queryClient])
}
