import { useMemo, useState } from 'react'
import {
  KeyRound,
  Plus,
  RotateCcw,
  Trash2,
  UserRound,
  UserRoundCheck,
  UserRoundPlus,
  UserRoundX,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { Spinner } from '@/components/ui/spinner'
import { PageLoading } from '@/components/shared/page-loading'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { Ribbon, RibbonButton, RibbonGroup } from '@/components/shared/ribbon'
import { TABLE_EMPTY, TABLE_TD, TABLE_TH, TABLE_TR } from '@/components/shared/table-chrome'
import { ColumnChoiceFilter, ColumnHeading, ColumnTextFilter } from '@/components/documents/column-filter'
import { TreeRow, type TreeAction } from '@/components/documents/document-tree'
import { PersonDrawer } from '@/components/people/person-drawer'
import { TeamDrawer } from '@/components/teams/team-drawer'
import { TeamDialog } from '@/components/teams/team-dialog'
import { useAccessRoles } from '@/hooks/use-access-roles'
import { useDeletePerson, usePeople, useResetPersonMfa, useSetPersonDisabled } from '@/hooks/use-people'
import { usePermissions } from '@/hooks/use-permissions'
import { useDeleteTeam, useTeamMembers, useTeamsOverview, useUpdateTeam } from '@/hooks/use-teams'
import { TEAM_ROLE_LABELS, type TeamRole } from '@/lib/constants'
import { countryName, formatDateTime } from '@/lib/format'
import { tr } from '@/lib/terms'
import type { Person } from '@/types/entities'

const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'disabled', label: 'Disabled' },
]

// One line of the list: a person, or (for someone who can't read Users) a
// member of the team picked, which is all a team shows them.
type Row = { id: string; name: string; email: string; status: 'active' | 'disabled'; person?: Person; teamRole?: TeamRole }

type Confirm = 'reset-mfa' | 'disable' | 'delete-user' | 'team-inactive' | 'delete-team'

/**
 * Users and teams on one page: the teams down the left, and on the right
 * everyone who may sign in, or the members of the team picked.
 */
export default function PeopleRoute() {
  const { can } = usePermissions()
  const mayReadUsers = can('Users', 'read')
  // An invite always carries roles, so it needs Users & Access Roles write too.
  const mayManageAccess = can('Users & Access Roles', 'write')
  const mayInvite = can('Users', 'write') && mayManageAccess
  const mayDelete = mayManageAccess && can('Users', 'delete')

  const overview = useTeamsOverview()
  const isGlobalAdmin = overview.data?.isGlobalAdmin ?? false
  // Inactive teams sink behind active ones.
  const teams = useMemo(
    () => [...(overview.data?.teams ?? [])].sort((a, b) => Number(!a.isActive) - Number(!b.isActive) || a.name.localeCompare(b.name)),
    [overview.data],
  )
  const [teamId, setTeamId] = useState<string | null>(null)
  const team = teams.find((t) => t.id === teamId)
  const members = useTeamMembers(team?.id ?? null)

  const people = usePeople(mayReadUsers)
  const accessRoles = useAccessRoles(can('Users & Access Roles', 'read'))
  const roleNameById = useMemo(() => new Map((accessRoles.data ?? []).map((r) => [r.id, r.name])), [accessRoles.data])
  const roleNames = (person: Person) => person.roleIds.map((id) => roleNameById.get(id)).filter(Boolean).join(', ')

  const [search, setSearch] = useState('')
  const [roleIds, setRoleIds] = useState<string[]>([])
  const [statuses, setStatuses] = useState<string[]>([])
  const filtered = !!search.trim() || roleIds.length > 0 || statuses.length > 0
  function clearFilters() {
    setSearch('')
    setRoleIds([])
    setStatuses([])
  }

  const rows = useMemo(() => {
    const teamRoleOf = new Map((members.data ?? []).map((m) => [m.personId, m.role]))
    const all: Row[] = mayReadUsers
      ? (people.data ?? [])
          .filter((p) => !team || teamRoleOf.has(p.id))
          .map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`, email: p.email, status: p.status, person: p, teamRole: teamRoleOf.get(p.id) }))
      : team
        ? (members.data ?? []).map((m) => ({ id: m.personId, name: m.name, email: m.email, status: m.status, teamRole: m.role }))
        : []
    const text = search.trim().toLowerCase()
    return (
      all
        .filter(
          (r) =>
            (!text || `${r.name} ${r.email}`.toLowerCase().includes(text)) &&
            (statuses.length === 0 || statuses.includes(r.status)) &&
            (roleIds.length === 0 || !!r.person?.roleIds.some((id) => roleIds.includes(id))),
        )
        // Disabled people sink behind active ones.
        .sort((a, b) => Number(a.status === 'disabled') - Number(b.status === 'disabled') || a.name.localeCompare(b.name))
    )
  }, [mayReadUsers, people.data, members.data, team, search, statuses, roleIds])
  const loading = overview.isLoading || (mayReadUsers && people.isLoading) || (!!team && members.isLoading)
  const failed = mayReadUsers ? people.isError && people.data === undefined : !!team && members.isError && members.data === undefined

  const [picked, setPicked] = useState<string | null>(null)
  const selected = rows.find((r) => r.id === picked)?.person

  // The drawers keep what they showed while they slide away.
  const [personDrawer, setPersonDrawer] = useState<{ open: boolean; person?: Person }>({ open: false })
  const [teamDrawer, setTeamDrawer] = useState<{ open: boolean; id: string | null }>({ open: false, id: null })
  const [creatingTeam, setCreatingTeam] = useState(false)
  const openTeam = (id: string) => setTeamDrawer({ open: true, id })

  const setDisabled = useSetPersonDisabled()
  const deletePerson = useDeletePerson()
  const resetMfa = useResetPersonMfa()
  const updateTeam = useUpdateTeam()
  const deleteTeam = useDeleteTeam()
  // The kind outlives the dialog closing, so its wording stays through the animation.
  const [confirming, setConfirming] = useState<{ open: boolean; kind: Confirm }>({ open: false, kind: 'disable' })
  const setConfirm = (kind: Confirm) => setConfirming({ open: true, kind })
  const selectedName = selected ? `${selected.firstName} ${selected.lastName}` : 'this user'
  const CONFIRMS: Record<Confirm, { title: string; message: string; label: string; run: () => Promise<unknown> }> = {
    'reset-mfa': {
      title: 'Reset MFA',
      message: `Reset ${selectedName}'s authenticator? They will be signed out and have to register a new device on their next sign-in.`,
      label: 'Reset',
      run: () => resetMfa.mutateAsync(selected!.id),
    },
    disable: {
      title: 'Disable',
      message: `Disable ${selectedName}? They will not be able to sign in until enabled again.`,
      label: 'Disable',
      run: () => setDisabled.mutateAsync({ id: selected!.id, isDisabled: true }),
    },
    'delete-user': {
      title: 'Delete',
      message: `Delete ${selectedName}? Their login is removed. This can't be undone.`,
      label: 'Delete',
      run: () => deletePerson.mutateAsync(selected!.id),
    },
    'team-inactive': {
      title: 'Make Team Inactive',
      message: `Make ${team?.name ?? 'this team'} inactive? ${tr('It leaves the team switcher and is not offered for new engagements. What it owns stays, and you can make it active again.')}`,
      label: 'Make Inactive',
      run: () => setTeamActive(false),
    },
    'delete-team': {
      title: 'Delete Team',
      message: `Delete ${team?.name ?? 'this team'}? Its ${team?.memberCount === 1 ? 'member loses' : 'members lose'} the membership. ${tr('A team that owns engagements cannot be deleted.')} This cannot be undone.`,
      label: 'Delete',
      run: async () => {
        await deleteTeam.mutateAsync(team!.id)
        setTeamId(null)
      },
    },
  }
  async function setTeamActive(active: boolean) {
    if (!team) return
    try {
      await updateTeam.mutateAsync({ teamId: team.id, input: { name: team.name, countryCode: team.countryCode, isActive: active } })
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to change the team.')
    }
  }
  const pending = setDisabled.isPending || deletePerson.isPending || resetMfa.isPending || updateTeam.isPending || deleteTeam.isPending

  const action = (icon: LucideIcon, label: string, onSelect: () => void): TreeAction => ({ icon, label, onSelect })
  const rootActions = [
    ...(mayInvite ? [action(UserRoundPlus, 'Invite User', () => setPersonDrawer({ open: true }))] : []),
    ...(isGlobalAdmin ? [action(Plus, 'New Team', () => setCreatingTeam(true))] : []),
  ]
  const columns = team ? 7 : 6

  // The first load is one wait: the teams and the users arrive together.
  if (overview.isLoading || (mayReadUsers && people.isLoading)) return <PageLoading />

  return (
    // -m-6 cancels the shell's padding so the page runs to its edges.
    <div className="-m-6 h-svh">
      <div className="flex h-full flex-col">
        <Ribbon label="User and team commands" className="rounded-none border-x-0 border-t-0 py-3">
          {(mayInvite || isGlobalAdmin) && (
            <RibbonGroup label="New">
              {mayInvite && <RibbonButton icon={UserRoundPlus} label="Invite User" onClick={() => setPersonDrawer({ open: true })} />}
              {isGlobalAdmin && <RibbonButton icon={Plus} label="New Team" onClick={() => setCreatingTeam(true)} />}
            </RibbonGroup>
          )}
          {/* What can be done with the user picked. */}
          {mayReadUsers && (
            <RibbonGroup label="User">
              <RibbonButton icon={UserRound} label="Open User" disabled={!selected} onClick={() => selected && setPersonDrawer({ open: true, person: selected })} />
              {mayManageAccess && <RibbonButton icon={KeyRound} label="Reset MFA" disabled={!selected} onClick={() => setConfirm('reset-mfa')} />}
              {mayManageAccess &&
                (selected?.status === 'disabled' ? (
                  <RibbonButton
                    icon={UserRoundCheck}
                    label="Enable"
                    disabled={setDisabled.isPending}
                    onClick={() => setDisabled.mutate({ id: selected.id, isDisabled: false })}
                  />
                ) : (
                  <RibbonButton icon={UserRoundX} label="Disable" disabled={!selected} onClick={() => setConfirm('disable')} />
                ))}
              {mayDelete && <RibbonButton icon={Trash2} label="Delete" disabled={!selected} onClick={() => setConfirm('delete-user')} />}
            </RibbonGroup>
          )}
          {/* The team picked on the left. */}
          <RibbonGroup label="Team">
            <RibbonButton icon={UsersRound} label="Open Team" disabled={!team} onClick={() => team && openTeam(team.id)} />
            {isGlobalAdmin &&
              (team && !team.isActive ? (
                <RibbonButton icon={UserRoundCheck} label="Make Active" disabled={updateTeam.isPending} onClick={() => void setTeamActive(true)} />
              ) : (
                <RibbonButton icon={UserRoundX} label="Make Inactive" disabled={!team} onClick={() => setConfirm('team-inactive')} />
              ))}
            {isGlobalAdmin && <RibbonButton icon={Trash2} label="Delete Team" disabled={!team} onClick={() => setConfirm('delete-team')} />}
          </RibbonGroup>
          <RibbonGroup label="Filter">
            <RibbonButton icon={RotateCcw} label="Clear Filter" disabled={!filtered} onClick={clearFilters} />
          </RibbonGroup>
        </Ribbon>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <nav aria-label="Teams" className="scrollbar-slim flex w-[300px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border p-2">
            <TreeRow
              depth={0}
              icon={UsersRound}
              label="All Users"
              selected={!team}
              menu={rootActions}
              onSelect={() => {
                setTeamId(null)
                setPicked(null)
              }}
            />
            {teams.map((t) => (
              <TreeRow
                key={t.id}
                depth={1}
                icon={UsersRound}
                label={t.isActive ? t.name : `${t.name} (Inactive)`}
                selected={team?.id === t.id}
                menu={[action(UsersRound, 'Open Team', () => openTeam(t.id))]}
                onSelect={() => {
                  setTeamId(t.id)
                  setPicked(null)
                }}
              />
            ))}
          </nav>

          <div className="flex min-w-0 flex-1 flex-col">
            {loading ? (
              <div className="flex min-h-0 flex-1 items-center justify-center">
                <Spinner className="size-6" />
              </div>
            ) : failed ? (
              <EmptyState title="Could not load the users." hint="Check your connection and try again." />
            ) : !mayReadUsers && !team ? (
              <EmptyState
                title={teams.length === 0 ? 'No teams yet.' : 'Pick a team to see its members.'}
                hint={teams.length === 0 ? 'You are not in a team yet. Ask a global admin to add you.' : undefined}
              />
            ) : (
              <div className="scrollbar-slim min-h-0 flex-1 overflow-auto">
                <table className="w-full min-w-[980px] table-fixed border-separate border-spacing-0 text-left [&_tbody_tr:last-child>td]:border-b">
                  <thead>
                    <tr>
                      <th className={cn(TABLE_TH, 'w-[170px]')}>Country</th>
                      <th className={cn(TABLE_TH, 'w-[24%]')}>
                        <ColumnHeading label="Name">
                          <ColumnTextFilter label="Name" value={search} placeholder="Search Users" onChange={setSearch} />
                        </ColumnHeading>
                      </th>
                      <th className={TABLE_TH}>Email</th>
                      <th className={TABLE_TH}>
                        <ColumnHeading label="Access Roles">
                          <ColumnChoiceFilter
                            label="Access Roles"
                            options={[...roleNameById].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))}
                            values={roleIds}
                            onChange={setRoleIds}
                          />
                        </ColumnHeading>
                      </th>
                      {team && <th className={cn(TABLE_TH, 'w-[130px]')}>Team Role</th>}
                      <th className={cn(TABLE_TH, 'w-[120px]')}>
                        <ColumnHeading label="Status">
                          <ColumnChoiceFilter label="Status" options={STATUS_OPTIONS} values={statuses} onChange={setStatuses} />
                        </ColumnHeading>
                      </th>
                      <th className={cn(TABLE_TH, 'w-[150px]')}>Last Sign-in</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 && (
                      <tr>
                        <td className={TABLE_EMPTY} colSpan={columns}>
                          {filtered ? 'No users match your filters.' : team ? 'This team has no members yet.' : 'Nobody has been invited yet.'}
                        </td>
                      </tr>
                    )}
                    {rows.map((row) => (
                      <tr
                        key={row.id}
                        aria-selected={row.id === picked}
                        onClick={() => setPicked(row.id)}
                        onDoubleClick={() => row.person && setPersonDrawer({ open: true, person: row.person })}
                        className={cn(TABLE_TR, 'h-row cursor-pointer', row.id === picked && 'bg-row-hover', row.status === 'disabled' && 'text-muted-foreground')}
                      >
                        <td className={TABLE_TD}>
                          {row.person?.countryCode ? (
                            <span className="flex min-w-0 items-center gap-2">
                              <img src={`/flags/${row.person.countryCode}.png`} alt="" loading="lazy" className="size-4 shrink-0" />
                              <span className="truncate">{countryName(row.person.countryCode)}</span>
                            </span>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className={TABLE_TD}>
                          <span className="block truncate" title={row.name}>
                            {row.name}
                          </span>
                        </td>
                        <td className={TABLE_TD}>
                          <span className="block truncate" title={row.email}>
                            {row.email}
                          </span>
                        </td>
                        <td className={TABLE_TD}>
                          <span className="block truncate" title={row.person ? roleNames(row.person) : undefined}>
                            {(row.person && roleNames(row.person)) || '-'}
                          </span>
                        </td>
                        {team && <td className={TABLE_TD}>{row.teamRole ? TEAM_ROLE_LABELS[row.teamRole] : '-'}</td>}
                        <td className={TABLE_TD}>{row.status === 'disabled' ? 'Disabled' : 'Active'}</td>
                        <td className={TABLE_TD}>{row.person?.lastSignInAtUtc ? formatDateTime(row.person.lastSignInAtUtc) : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      <PersonDrawer open={personDrawer.open} onOpenChange={(open) => setPersonDrawer((d) => ({ ...d, open }))} person={personDrawer.person} />
      <TeamDrawer open={teamDrawer.open} onOpenChange={(open) => setTeamDrawer((d) => ({ ...d, open }))} teamId={teamDrawer.id} />
      {/* A new team opens straight into its drawer, to add members. */}
      <TeamDialog open={creatingTeam} onOpenChange={setCreatingTeam} onCreated={openTeam} />

      <ConfirmDialog
        open={confirming.open}
        onOpenChange={(open) => setConfirming((c) => ({ ...c, open }))}
        title={CONFIRMS[confirming.kind].title}
        message={CONFIRMS[confirming.kind].message}
        confirmLabel={CONFIRMS[confirming.kind].label}
        pending={pending}
        onConfirm={async () => {
          try {
            await CONFIRMS[confirming.kind].run()
            setConfirming((c) => ({ ...c, open: false }))
          } catch {
            // Reported in place by the hook.
          }
        }}
      />
    </div>
  )
}
