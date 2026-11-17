import { useEffect, useMemo, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { Hash, Trash2, UserCheck, UsersRound, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SheetFooter } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet, SheetHeaderAction } from '@/components/shared/app-sheet'
import {
  BUTTON_CANCEL,
  BUTTON_SAVE,
  FIELD_INPUT,
  FIELD_INVALID_INPUT,
  FormSection,
  NO_AUTOFILL,
  ReadOnlyValue,
  SelectField,
} from '@/components/shared/dialog-form'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { FilterField } from '@/components/shared/filter-drawer'
import { SectionMenu } from '@/components/shared/section-menu'
import { PanelHeading } from '@/components/settings/panel-heading'
import { usePermissions } from '@/hooks/use-permissions'
import { useOrgLocale } from '@/hooks/use-org-locale'
import { usePeople } from '@/hooks/use-people'
import {
  useBusinessUnits,
  useDeleteTeam,
  useOurEntities,
  useSaveTeamMembers,
  useSaveTeamSettings,
  useTeamMembers,
  useTeamsOverview,
  useUpdateTeam,
} from '@/hooks/use-teams'
import { COUNTRIES, CURRENCIES, CURRENCY_NAMES, REGIONS, TEAM_ROLE_LABELS, type TeamRole } from '@/lib/constants'
import { EMAIL_RE } from '@/lib/email'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { RoleChips } from '@/components/access-roles/role-chips'
import { TAG } from '@/lib/ui-classes'
import type { Team } from '@/lib/api/teams'
import { tr } from '@/lib/terms'

interface DraftMember {
  personId: string
  name: string
  email: string
  role: TeamRole
}

// The team takes the organisation's default entity; a select option cannot be ''.
const ORG_DEFAULT = 'organisation'
const ACTIVE = 'active'
const INACTIVE = 'inactive'
export const STATUS_OPTIONS = [
  { value: ACTIVE, label: 'Active' },
  { value: INACTIVE, label: 'Inactive' },
]
const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ value: c.code, label: c.name, flagCode: c.code }))
// "Not set" for the business unit, region and currency selects; an option
// cannot be ''.
const NOT_SET = 'none'
const REGION_OPTIONS = [{ value: NOT_SET, label: 'Not Set' }, ...REGIONS.map((r) => ({ value: r, label: r }))]
const fromSelect = (v: string) => (v === NOT_SET ? '' : v)
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x))
// The drawer's sections, down its left.
const PAGES = [
  { key: 'details', label: 'Team Details', icon: UsersRound, hint: 'What the team is called and where it sits.' },
  { key: 'settings', label: 'Approvers and Members', icon: UserCheck, hint: 'Who is in the team and who approves its documents.' },
  { key: 'references', label: 'References', icon: Hash, hint: 'How its document reference numbers are built.' },
] as const
type Page = (typeof PAGES)[number]['key']
const membersOf = (rows: readonly DraftMember[] | undefined) =>
  (rows ?? []).map(({ personId, name, email, role }) => ({ personId, name, email, role }))

/**
 * One team, opened from its card on the Teams page. Whatever the caller may
 * change is editable in place: global admins own a team's profile and delete
 * teams; team admins (or a global admin) own its settings and members;
 * everyone else reads.
 */
export function TeamDrawer({
  open,
  onOpenChange,
  teamId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  teamId: string | null
}) {
  const overview = useTeamsOverview(open)
  const isGlobalAdmin = overview.data?.isGlobalAdmin ?? false
  const list = overview.data?.teams ?? []
  const selected: Team | undefined = list.find((t) => t.id === teamId)
  const members = useTeamMembers(open && selected ? selected.id : null)

  const { can } = usePermissions()
  // The organisation's defaults and locks: a locked country or currency shows,
  // fixed.
  const locale = useOrgLocale()
  const currencyLabel = (c: string) => `${c} (${CURRENCY_NAMES[c] ?? c})`
  // The organisation's currency is the "not set" option, so it is listed once.
  const currencyOptions = [
    { value: NOT_SET, label: `${currencyLabel(locale.defaultCurrency)} - Default` },
    ...CURRENCIES.filter((c) => c !== locale.defaultCurrency).map((c) => ({ value: c, label: currencyLabel(c) })),
  ]
  // A team that picked the organisation's currency outright reads as the default.
  const ownCurrency = (c: string) => (c === locale.defaultCurrency ? '' : c)
  const units = useBusinessUnits(open)
  // Switched-off units stay listed for a team already in one.
  const unitOptions = [
    { value: NOT_SET, label: 'Not Set' },
    ...(units.data ?? []).filter((u) => u.isActive || u.id === selected?.businessUnitId).map((u) => ({ value: u.id, label: u.name })),
  ]
  const canEditDetails = isGlobalAdmin
  const canEditMembers = isGlobalAdmin || selected?.myRole === 'team_admin'
  // The roster is only needed for adding members and picking approvers.
  const people = usePeople(open && !!selected && canEditMembers && can('Users', 'read'))
  const ourEntities = useOurEntities(open)

  const updateTeam = useUpdateTeam()
  const saveMembers = useSaveTeamMembers()
  const saveSettings = useSaveTeamSettings()
  const deleteTeam = useDeleteTeam()
  const [toDelete, setToDelete] = useState<Team | null>(null)
  // Saved members waiting on the confirm before they leave.
  const [removingMembers, setRemovingMembers] = useState<DraftMember[]>([])

  const [name, setName] = useState('')
  const [status, setStatus] = useState(ACTIVE)
  const [countryCode, setCountryCode] = useState('')
  const [entityId, setEntityId] = useState(ORG_DEFAULT)
  // Its place in the organisation (global admins) and how it works (its
  // team admins).
  const [businessUnit, setBusinessUnit] = useState(NOT_SET)
  const [region, setRegion] = useState(NOT_SET)
  const [prefix, setPrefix] = useState('')
  const [pattern, setPattern] = useState('')
  const [currency, setCurrency] = useState(NOT_SET)
  const [email, setEmail] = useState('')
  const [approverIds, setApproverIds] = useState<string[]>([])
  const [draft, setDraft] = useState<DraftMember[]>([])
  // Whether the person has changed the members on this step. Until they do,
  // the draft follows the loaded members (which arrive after the team).
  const [membersTouched, setMembersTouched] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [page, setPage] = useState<Page>('details')
  const shown = PAGES.find((p) => p.key === page)!
  const saving = updateTeam.isPending || saveMembers.isPending || saveSettings.isPending

  function reseed() {
    setName(selected?.name ?? '')
    setStatus(selected?.isActive === false ? INACTIVE : ACTIVE)
    setCountryCode(selected?.countryCode ?? '')
    setEntityId(selected?.defaultEntityId ?? ORG_DEFAULT)
    setBusinessUnit(selected?.businessUnitId ?? NOT_SET)
    setRegion(selected?.region || NOT_SET)
    setPrefix(selected?.referencePrefix ?? '')
    setPattern(selected?.referencePattern ?? '')
    setCurrency(ownCurrency(selected?.defaultCurrency ?? '') || NOT_SET)
    setEmail(selected?.email ?? '')
    setApproverIds((selected?.approvers ?? []).map((a) => a.personId))
    setDraft(membersOf(members.data))
    setMembersTouched(false)
    setAttempted(false)
  }

  // Each opening starts the team's fields afresh. Keyed on the id, not the
  // object, so a refetch never wipes a change in progress.
  useEffect(() => {
    if (!open) return
    reseed()
    setPage('details')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selected?.id])

  const detailsDirty =
    !!selected &&
    (name !== selected.name || countryCode !== selected.countryCode || (status === ACTIVE) !== selected.isActive)
  const profileDirty =
    !!selected &&
    (fromSelect(businessUnit) !== (selected.businessUnitId ?? '') ||
      fromSelect(region) !== selected.region ||
      prefix !== (selected.referencePrefix ?? '') ||
      pattern !== selected.referencePattern ||
      fromSelect(currency) !== ownCurrency(selected.defaultCurrency))
  const settingsDirty =
    !!selected &&
    (entityId !== (selected.defaultEntityId ?? ORG_DEFAULT) ||
      email !== selected.email ||
      !sameSet(approverIds, selected.approvers.map((a) => a.personId)))
  const membersDirty = membersTouched && !!members.data && JSON.stringify(draft) !== JSON.stringify(membersOf(members.data))
  const dirty = detailsDirty || profileDirty || settingsDirty || membersDirty

  // The members arrive after the team; seed them once they do, unless the
  // person has already started changing them.
  useEffect(() => {
    if (!membersTouched) setDraft(membersOf(members.data))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members.data])

  // Every change to the members goes through here, so the step knows.
  function changeMembers(update: (prev: DraftMember[]) => DraftMember[]) {
    setMembersTouched(true)
    setDraft(update)
  }

  // Anyone active, plus the current members even when the roster can't be read.
  const memberOptions = useMemo(() => {
    const roster = (people.data ?? [])
      .filter((p) => p.status === 'active')
      .map((p) => ({ value: p.id, label: `${p.firstName} ${p.lastName}`.trim() }))
    const others = draft.filter((m) => !roster.some((o) => o.value === m.personId)).map((m) => ({ value: m.personId, label: m.name }))
    return [...roster, ...others].sort((a, b) => a.label.localeCompare(b.label))
  }, [people.data, draft])

  // The dropdown's ticks: new ones join as members, unticked ones leave.
  function setMemberIds(ids: string[]) {
    const joining = (people.data ?? [])
      .filter((p) => ids.includes(p.id) && !draft.some((m) => m.personId === p.id))
      .map((p) => ({ personId: p.id, name: `${p.firstName} ${p.lastName}`.trim(), email: p.email, role: 'member' as TeamRole }))
    if (joining.length) changeMembers((prev) => [...prev, ...joining].sort((a, b) => a.name.localeCompare(b.name)))
    const leaving = draft.filter((m) => !ids.includes(m.personId))
    if (leaving.length) removeMembers(leaving)
  }

  // A saved member asks before going; one added since the drawer opened just goes.
  function removeMembers(leaving: DraftMember[]) {
    const saved = leaving.filter((m) => (members.data ?? []).some((s) => s.personId === m.personId))
    const unsaved = leaving.filter((m) => !saved.includes(m))
    if (unsaved.length) changeMembers((prev) => prev.filter((d) => !unsaved.some((m) => m.personId === d.personId)))
    if (saved.length) setRemovingMembers(saved)
  }

  const nameInvalid = attempted && !name.trim()
  const countryInvalid = attempted && !countryCode
  const prefixInvalid = attempted && !!prefix.trim() && !/^[A-Z0-9]{2,6}$/.test(prefix.trim())
  // The server checks the tokens; here only that the running number is there.
  const patternInvalid = attempted && !pattern.includes('{seq}')
  const exampleReference = pattern
    .replaceAll('{prefix}', prefix.trim() || 'CXD')
    .replaceAll('{client}', 'MERIDIAN')
    .replaceAll('{category}', 'SOW')
    .replaceAll('{year}', '2026')
    .replaceAll('{seq}', '0042')
  const emailInvalid = attempted && !!email.trim() && !EMAIL_RE.test(email.trim())

  // Approvers are anyone active; the saved ones stay named even when the
  // roster cannot be read.
  const approverOptions = [
    ...(people.data ?? []).filter((p) => p.status === 'active').map((p) => ({ value: p.id, label: `${p.firstName} ${p.lastName}`.trim() })),
    ...(selected?.approvers ?? [])
      .filter((a) => !(people.data ?? []).some((p) => p.id === a.personId))
      .map((a) => ({ value: a.personId, label: a.name })),
  ].sort((a, b) => a.label.localeCompare(b.label))

  async function save() {
    if (!selected) return
    setAttempted(true)
    // A blocked save opens the page with the field to fix.
    if (canEditDetails && (!name.trim() || !countryCode)) return setPage('details')
    if (canEditMembers && !!email.trim() && !EMAIL_RE.test(email.trim())) return setPage('settings')
    if (canEditDetails && ((!!prefix.trim() && !/^[A-Z0-9]{2,6}$/.test(prefix.trim())) || !pattern.includes('{seq}'))) return setPage('references')
    try {
      if (canEditDetails && (detailsDirty || profileDirty)) {
        await updateTeam.mutateAsync({
          teamId: selected.id,
          input: {
            name: name.trim(),
            countryCode,
            isActive: status === ACTIVE,
            businessUnitId: fromSelect(businessUnit),
            region: fromSelect(region),
            referencePrefix: prefix.trim(),
            referencePattern: pattern.trim(),
            defaultCurrency: fromSelect(currency),
          },
        })
      }
      if (canEditMembers && settingsDirty) {
        await saveSettings.mutateAsync({
          teamId: selected.id,
          input: {
            defaultEntityId: entityId === ORG_DEFAULT ? null : entityId,
            email: email.trim(),
            approverIds,
          },
        })
      }
      if (canEditMembers && membersDirty) {
        await saveMembers.mutateAsync({ teamId: selected.id, members: draft.map(({ personId, role }) => ({ personId, role })) })
      }
      // Saved: the drawer closes, no toast.
      setAttempted(false)
      onOpenChange(false)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to save the team.')
    }
  }

  function confirmDelete() {
    if (!toDelete) return
    const id = toDelete.id
    deleteTeam.mutate(id, {
      onSuccess: () => {
        setToDelete(null)
        if (teamId === id) onOpenChange(false)
      },
    })
  }

  const yourRole = selected?.myRole ? TEAM_ROLE_LABELS[selected.myRole] : isGlobalAdmin ? 'Global Admin' : '-'
  const entityOptions = [
    {
      value: ORG_DEFAULT,
      label: `Organisation Default (${(ourEntities.data ?? []).find((e) => e.isDefault)?.registeredName ?? 'none set yet'})`,
    },
    ...(ourEntities.data ?? [])
      .filter((e) => e.isActive || e.id === selected?.defaultEntityId)
      .map((e) => ({ value: e.id, label: e.registeredName })),
  ]
  return (
    <>
      <AppSheet
        open={open}
        onOpenChange={onOpenChange}
        // The step's own reading of "changed", so members arriving after the
        // drawer opens never count as an edit.
        unsavedValue={selected ? dirty : undefined}
        // Held on a spinner until every list the fields read from is in, so
        // they open filled rather than filling in one by one.
        loading={overview.isLoading || members.isLoading || units.isLoading || people.isLoading || ourEntities.isLoading}
        title="Team"
        subtitle={selected?.name ?? 'Who is in it, and who runs it.'}
        // Wide, for the section menu down the left.
        width={820}
        actions={
          selected && isGlobalAdmin && (
            <SheetHeaderAction icon={Trash2} label={`Delete ${selected.name}`} onClick={() => setToDelete(selected)} danger />
          )
        }
        footer={
          <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
            {/* Done until something changes, then Cancel and Save Changes. Keyed
                apart, or Done would be reused as Cancel and fade from blue. */}
            {selected && dirty ? (
              <>
                <Button key="cancel" type="button" variant="outline" className={BUTTON_CANCEL} onClick={reseed}>
                  Cancel
                </Button>
                <Button key="save" type="button" className={BUTTON_SAVE} disabled={saving} onClick={() => void save()}>
                  {saving ? <Spinner /> : 'Save Changes'}
                </Button>
              </>
            ) : (
              <Button key="done" type="button" className={BUTTON_SAVE} onClick={() => onOpenChange(false)}>
                Done
              </Button>
            )}
          </SheetFooter>
        }
      >
        <div className="flex min-h-0 flex-1">
        {selected && <SectionMenu label="Team sections" sections={PAGES} section={page} onSection={setPage} />}
        <div className="scrollbar-slim grid min-h-0 min-w-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 py-5 [&_button[role=combobox]]:h-row! [&_input]:h-row!">
          {/* The heading's own margin does the spacing, so the grid's gap is taken back. */}
          {selected && (
            <div className="col-span-2 -mb-4">
              <PanelHeading title={shown.label} hint={shown.hint} />
            </div>
          )}
          {overview.isError && overview.data === undefined ? (
            <div className="col-span-2">
              <EmptyState title="Could not load the teams." hint="Check your connection and try again." />
            </div>
          ) : !selected ? (
            <div className="col-span-2">
              <EmptyState title="Team not found." hint="It may have been deleted." />
            </div>
          ) : page === 'details' ? (
            // The team, editable as far as the caller's rights go.
            <>
              <FormSection label="Team Details" />
              {canEditDetails ? (
                <FilterField label="Team Name" required>
                  <Input
                    value={name}
                    placeholder="Example: CX & Design"
                    autoComplete={NO_AUTOFILL}
                    spellCheck={false}
                    maxLength={200}
                    aria-invalid={nameInvalid || undefined}
                    className={cn(FIELD_INPUT, nameInvalid && FIELD_INVALID_INPUT)}
                    onChange={(e) => setName(e.target.value)}
                  />
                </FilterField>
              ) : (
                <FilterField label="Team Name">
                  <ReadOnlyValue>{selected.name}</ReadOnlyValue>
                </FilterField>
              )}
              <SelectField label="Status" value={status} disabled={!canEditDetails} options={STATUS_OPTIONS} onChange={setStatus} />
              <SelectField
                label="Country"
                required={canEditDetails}
                placeholder="Select Country"
                value={countryCode}
                invalid={countryInvalid}
                disabled={!canEditDetails || locale.lockCountry}
                options={COUNTRY_OPTIONS}
                onChange={setCountryCode}
                contentClassName="max-h-48"
              />
              <FilterField label="Your Role">
                <ReadOnlyValue>{yourRole}</ReadOnlyValue>
              </FilterField>
              {status === INACTIVE && (
                <p className="col-span-2 text-helper text-muted-foreground">
                  {tr('Inactive: out of the team switcher, and not offered for new engagements or templates. What it already owns stays.')}
                </p>
              )}

              <FormSection label="Business Unit, Region and Currency" />
              <SelectField label="Business Unit" value={businessUnit} disabled={!canEditDetails} options={unitOptions} onChange={setBusinessUnit} />
              <SelectField label="Region" value={region} disabled={!canEditDetails} options={REGION_OPTIONS} onChange={setRegion} />
              <SelectField label="Default Currency" value={currency} disabled={!canEditDetails || locale.lockCurrency} options={currencyOptions} onChange={setCurrency} />
            </>
          ) : page === 'references' ? (
            <>
              <FormSection label="Reference Prefix and Pattern" />
              <FilterField label="Reference Prefix">
                <Input
                  value={prefix}
                  disabled={!canEditDetails}
                  placeholder="Example: CXD"
                  autoComplete={NO_AUTOFILL}
                  spellCheck={false}
                  maxLength={6}
                  aria-invalid={prefixInvalid || undefined}
                  className={cn(FIELD_INPUT, prefixInvalid && FIELD_INVALID_INPUT)}
                  onChange={(e) => setPrefix(e.target.value.toUpperCase())}
                />
              </FilterField>
              <FilterField label="Reference Pattern" required className="col-span-2">
                <Input
                  value={pattern}
                  disabled={!canEditDetails}
                  autoComplete={NO_AUTOFILL}
                  spellCheck={false}
                  maxLength={100}
                  aria-invalid={patternInvalid || undefined}
                  className={cn(FIELD_INPUT, patternInvalid && FIELD_INVALID_INPUT)}
                  onChange={(e) => setPattern(e.target.value)}
                />
              </FilterField>
              {canEditDetails && (
                <p className="col-span-2 text-helper text-muted-foreground">
                  {`Documents are numbered like ${exampleReference}. Use {prefix}, {client}, {category}, {year} and {seq}; the number restarts for each year and category the pattern shows. The prefix is 2 to 6 capital letters or digits.`}
                </p>
              )}
            </>
          ) : (
            <>

              <FormSection label="Email, Entity and Approvers" />
              <FilterField label="Team Email">
                <Input
                  type="email"
                  value={email}
                  disabled={!canEditMembers}
                  placeholder="team@company.com"
                  autoComplete={NO_AUTOFILL}
                  spellCheck={false}
                  maxLength={200}
                  aria-invalid={emailInvalid || undefined}
                  className={cn(FIELD_INPUT, emailInvalid && FIELD_INVALID_INPUT)}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </FilterField>
              {/* The company this team's documents come from unless an
                  engagement says otherwise. */}
              <SelectField
                label="Default Entity"
                value={entityId}
                disabled={!canEditMembers}
                options={entityOptions}
                onChange={setEntityId}
              />
              <div className="col-span-2 [&_button]:h-row!">
                <FilterMultiSelect
                  label="Default Approvers"
                  values={approverIds}
                  onChange={setApproverIds}
                  options={approverOptions}
                  allLabel={canEditMembers ? 'Select Approvers' : 'None Set'}
                  disabled={!canEditMembers}
                  keepPlaceholder
                />
              </div>
              {approverIds.length > 0 && (
                <div className="col-span-2 flex min-h-6 flex-wrap items-center gap-3">
                  {canEditMembers ? (
                    <RoleChips values={approverIds} options={approverOptions} onChange={setApproverIds} />
                  ) : (
                    // Read only: the names, without the chips' remove crosses.
                    approverIds.map((id) => (
                      <span key={id} className={TAG}>
                        {approverOptions.find((o) => o.value === id)?.label ?? 'Unknown'}
                      </span>
                    ))
                  )}
                </div>
              )}

              <FormSection label="Members and Team Roles" />
              {canEditMembers && (
                <div className="col-span-2 [&_button]:h-row!">
                  <FilterMultiSelect
                    label="Members"
                    values={draft.map((m) => m.personId)}
                    onChange={setMemberIds}
                    options={memberOptions}
                    allLabel={can('Users', 'read') ? 'Select Members' : 'You cannot read Users'}
                    disabled={!can('Users', 'read')}
                  />
                </div>
              )}
              <div className="col-span-2 flex min-h-6 flex-wrap items-center gap-3">
                {members.isLoading ? (
                  <Spinner />
                ) : members.isError && members.data === undefined ? (
                  <span className="text-helper text-muted-foreground">Could not load the members.</span>
                ) : (
                  // Changes wait for Save with the rest.
                  draft.map((m) => (
                    <span key={m.personId} className={TAG} title={m.email}>
                      {m.name}
                      {canEditMembers ? (
                        // Two roles, so a click swaps between them.
                        <button
                          type="button"
                          title={m.role === 'team_admin' ? 'Make a member' : 'Make a team admin'}
                          onClick={() =>
                            changeMembers((prev) =>
                              prev.map((d) => (d.personId === m.personId ? { ...d, role: d.role === 'team_admin' ? 'member' : 'team_admin' } : d)),
                            )
                          }
                          className="cursor-pointer text-muted-foreground transition-colors hover:text-primary"
                        >
                          ({TEAM_ROLE_LABELS[m.role]})
                        </button>
                      ) : (
                        <span className="text-muted-foreground">({TEAM_ROLE_LABELS[m.role]})</span>
                      )}
                      {canEditMembers && (
                        <button
                          type="button"
                          aria-label={`Remove ${m.name}`}
                          title={`Remove ${m.name}`}
                          onClick={() => removeMembers([m])}
                          className="cursor-pointer rounded-badge text-muted-foreground transition-colors hover:text-error"
                        >
                          <X size={12} strokeWidth={1.5} />
                        </button>
                      )}
                    </span>
                  ))
                )}
              </div>
            </>
          )}
        </div>
        </div>
      </AppSheet>

      <ConfirmDialog
        open={removingMembers.length > 0}
        onOpenChange={(next) => !next && setRemovingMembers([])}
        title={removingMembers.length > 1 ? 'Remove Members' : 'Remove Member'}
        message={`${removingMembers.length > 1 ? `${removingMembers.length} people` : (removingMembers[0]?.name ?? 'They')} will be taken out of ${selected?.name ?? 'the team'} when you save, and stop seeing its documents.`}
        confirmLabel="Remove"
        onConfirm={() => {
          changeMembers((prev) => prev.filter((d) => !removingMembers.some((m) => m.personId === d.personId)))
          setRemovingMembers([])
        }}
      />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(next) => !next && setToDelete(null)}
        title="Delete Team"
        message={
          toDelete
            ? `Delete the team "${toDelete.name}"? Its ${toDelete.memberCount === 1 ? 'member loses' : 'members lose'} the membership. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        pending={deleteTeam.isPending}
        onConfirm={confirmDelete}
      />
    </>
  )
}
