import { useId, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { CirclePlus, LockKeyhole, ShieldCheck, UserRound, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { AddCardSlot, PersonCardSkeleton } from '@/components/shared/card-skeletons'
import { Input } from '@/components/ui/input'
import { SheetFooter } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet } from '@/components/shared/app-sheet'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import {
  BUTTON_CANCEL,
  BUTTON_SAVE,
  FIELD_INPUT,
  FIELD_INVALID_INPUT,
  FormSection,
  NO_AUTOFILL,
  ReadOnlyValue,
  SelectField,
  useResetOnOpen,
} from '@/components/shared/dialog-form'
import { DateField } from '@/components/shared/date-fields'
import { PhoneField } from '@/components/shared/phone-field'
import { ToggleRow } from '@/components/shared/toggle-row'
import { SectionMenu } from '@/components/shared/section-menu'
import { PanelHeading } from '@/components/settings/panel-heading'
import { FilterField } from '@/components/shared/filter-drawer'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { RoleChips } from '@/components/access-roles/role-chips'
import { PANEL_BUTTON_PRIMARY, TAG } from '@/lib/ui-classes'
import { EMAIL_RE } from '@/lib/email'
import { useInvitePerson, usePeople, useUpdatePerson } from '@/hooks/use-people'
import { useAccessRoles } from '@/hooks/use-access-roles'
import { useUpdatePersonTeams, useOurEntities, usePersonTeams, useTeamsOverview } from '@/hooks/use-teams'
import { COUNTRIES, TEAM_ROLE_LABELS } from '@/lib/constants'
import { formatMoneyInput, parseMoneyInput } from '@/lib/format'
import { phoneError } from '@/lib/phone'
import { usePermissions } from '@/hooks/use-permissions'
import { useOrgLocale } from '@/hooks/use-org-locale'
import type { Person } from '@/types/entities'

// A person and their login are one thing, and sign-up is invite-only, so
// creating a person is inviting them.

// Mirrors the server's isPersonName in _shared/validation.ts. Keep the two in step.
const PERSON_NAME_RE = /^[\p{L}][\p{L}\p{M}\s.'’-]*$/u

interface PersonForm {
  firstName: string
  lastName: string
  email: string
  roleIds: string[]
  /** yyyy-MM-dd, or '' for no expiry. */
  expiresAt: string
  // What documents and approvals need.
  phone: string
  countryCode: string
  /** NONE for no employing entity. */
  employingEntityId: string
  /** NONE for no delegate. */
  delegateId: string
  canSign: boolean
  /** As typed, grouped; '' for no limit. */
  signingLimit: string
  /** Teams to add them to, and take them out of, on save. */
  addTeamIds: string[]
  removeTeamIds: string[]
}

// A select option cannot be ''; the form holds this for "none".
const NONE = 'none'
const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ value: c.code, label: c.name, flagCode: c.code }))

function formOf(person?: Person): PersonForm {
  return {
    firstName: person?.firstName ?? '',
    lastName: person?.lastName ?? '',
    email: person?.email ?? '',
    roleIds: person?.roleIds ?? [],
    expiresAt: person?.expiresAt ?? '',
    phone: person?.phone ?? '',
    countryCode: person?.countryCode ?? '',
    employingEntityId: person?.employingEntityId ?? NONE,
    delegateId: person?.delegateId ?? NONE,
    canSign: person?.canSign ?? false,
    signingLimit: person?.signingLimit ? formatMoneyInput(String(person.signingLimit)) : '',
    addTeamIds: [],
    removeTeamIds: [],
  }
}

export function PersonDrawer({
  open,
  onOpenChange,
  person,
  readOnly = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Absent on create, which sends the invite. */
  person?: Person
  /** Same fields, dimmed and made `inert`, as in ClientDialog. */
  readOnly?: boolean
}) {
  // Roles and expiry need Users & Access Roles write. Without it the section
  // doesn't render. Inviting needs it too, since an invite carries roles.
  const { can } = usePermissions()
  const locale = useOrgLocale()
  const accountOn = can('Users & Access Roles', 'write')
  const accessRoles = useAccessRoles(open && accountOn)
  const invitePerson = useInvitePerson()
  // The caller can add them to and take them out of teams they run here.
  // Team roles are changed from Teams in Settings.
  const personTeams = usePersonTeams(open && person ? person.id : null)
  const teamsOverview = useTeamsOverview(open)
  const updateTeams = useUpdatePersonTeams()
  // Our companies, for the employing entity. Everyone else, for a delegate.
  const ourEntities = useOurEntities(open)
  const people = usePeople(open)
  const updatePerson = useUpdatePerson()
  const [form, setForm] = useState<PersonForm>(() => formOf())
  // Set on the first blocked save, so empty required fields flag inline.
  const [attempted, setAttempted] = useState(false)
  // Inviting mails an address somebody typed, so it is confirmed first.
  const [confirmingInvite, setConfirmingInvite] = useState(false)
  // A team they're already in, waiting on the confirm before it's taken out.
  const [removingTeams, setRemovingTeams] = useState<{ teamId: string; name: string }[]>([])
  // Teams and access roles sit on a second page of the drawer. The form spans
  // both, so moving between them keeps every change.
  const [page, setPage] = useState<'details' | 'access'>('details')
  // The form as it opened, to tell whether anything has changed.
  const [initial, setInitial] = useState('')
  const formId = useId()
  const busy = invitePerson.isPending || updatePerson.isPending || updateTeams.isPending

  useResetOnOpen(open, () => {
    const start = formOf(person)
    const opened = { ...start, countryCode: locale.lockCountry || !person ? locale.defaultCountryCode : start.countryCode }
    setForm(opened)
    setInitial(JSON.stringify(opened))
    setAttempted(false)
    setConfirmingInvite(false)
    setRemovingTeams([])
    setPage('details')
  })

  function patch(fields: Partial<PersonForm>) {
    setForm((prev) => ({ ...prev, ...fields }))
  }

  const roleOptions = (accessRoles.data ?? [])
    .filter((r) => r.enabled)
    .map((r) => ({ value: r.id, label: r.name }))

  const firstNameInvalid = attempted && !PERSON_NAME_RE.test(form.firstName.trim())
  const lastNameInvalid = attempted && !PERSON_NAME_RE.test(form.lastName.trim())
  const emailInvalid = attempted && !person && !EMAIL_RE.test(form.email.trim())
  const rolesInvalid = attempted && accountOn && form.roleIds.length === 0
  const phoneInvalid = attempted && !!form.phone && !!phoneError(form.phone)
  const limitInvalid = attempted && form.canSign && !!form.signingLimit.trim() && !(parseMoneyInput(form.signingLimit) ?? 0)

  const entityOptions = [
    { value: NONE, label: 'Not Set' },
    ...(ourEntities.data ?? [])
      .filter((e) => e.isActive || e.id === person?.employingEntityId)
      .map((e) => ({ value: e.id, label: e.registeredName })),
  ]
  const inTeams = new Set((personTeams.data ?? []).map((t) => t.teamId))
  const runnableTeams = (teamsOverview.data?.teams ?? []).filter(
    (t) => t.isActive && (teamsOverview.data?.isGlobalAdmin || t.myRole === 'team_admin'),
  )
  const teamOptions = runnableTeams.map((t) => ({ value: t.id, label: t.name, countryCode: t.countryCode }))
  const runs = new Set(teamOptions.map((o) => o.value))
  // Their teams as they'll be after Save: minus removals, plus additions.
  const shownTeams = [
    ...(personTeams.data ?? [])
      .filter((t) => !form.removeTeamIds.includes(t.teamId))
      .map((t) => ({ ...t, removable: !readOnly && runs.has(t.teamId) })),
    ...teamOptions
      .filter((o) => form.addTeamIds.includes(o.value))
      .map((o) => ({ teamId: o.value, name: o.label, role: 'member' as const, removable: !readOnly })),
  ]
  // The dropdown's ticks: the teams they'll be in after Save, among those the caller runs.
  const tickedTeams = shownTeams.filter((t) => runs.has(t.teamId)).map((t) => t.teamId)
  function setTeamIds(ids: string[]) {
    const adding = ids.filter((id) => !tickedTeams.includes(id))
    const leaving = tickedTeams.filter((id) => !ids.includes(id))
    // Re-ticking a team taken out before Save just cancels the removal.
    const addTeamIds = [...form.addTeamIds.filter((id) => !leaving.includes(id)), ...adding.filter((id) => !inTeams.has(id))]
    const removeTeamIds = form.removeTeamIds.filter((id) => !adding.includes(id))
    patch({ addTeamIds, removeTeamIds })
    // Leaving a team they're already in asks first.
    const saved = leaving.filter((id) => inTeams.has(id))
    if (saved.length) setRemovingTeams(saved.map((id) => ({ teamId: id, name: teamOptions.find((o) => o.value === id)?.label ?? 'the team' })))
  }

  const showTeams = !!person || (!readOnly && runnableTeams.length > 0)
  const hasAccessPage = showTeams || accountOn
  const sections = [
    { key: 'details' as const, label: 'User Details', icon: UserRound, hint: 'Who they are and how to reach them.' },
    { key: 'access' as const, label: 'Teams and Access', icon: LockKeyhole, hint: 'The teams they are in and what they may do.' },
  ]
  const shown = sections.find((s) => s.key === page)!
  // Someone being edited shows Done until something changes, as Settings does.
  const dirty = JSON.stringify(form) !== initial

  // Anyone active but the person themselves.
  const delegateOptions = [
    { value: NONE, label: 'No Delegate' },
    ...(people.data ?? [])
      .filter((p) => p.status === 'active' && p.id !== person?.id)
      .map((p) => ({ value: p.id, label: `${p.firstName} ${p.lastName}`.trim() }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ]

  // The working details, and signing authority when the caller may set it.
  function detailsOut() {
    return {
      phone: form.phone,
      countryCode: form.countryCode,
      employingEntityId: form.employingEntityId === NONE ? null : form.employingEntityId,
      delegateId: form.delegateId === NONE ? null : form.delegateId,
      ...(accountOn
        ? { canSign: form.canSign, signingLimit: form.canSign && form.signingLimit.trim() ? parseMoneyInput(form.signingLimit) : null }
        : {}),
    }
  }

  async function save(confirmed = false) {
    setAttempted(true)
    const firstName = form.firstName.trim()
    const lastName = form.lastName.trim()
    const detailsBlocked =
      !PERSON_NAME_RE.test(firstName) ||
      !PERSON_NAME_RE.test(lastName) ||
      (!person && !EMAIL_RE.test(form.email.trim())) ||
      (!!form.phone && !!phoneError(form.phone)) ||
      (form.canSign && !!form.signingLimit.trim() && !(parseMoneyInput(form.signingLimit) ?? 0))
    const accessBlocked = accountOn && form.roleIds.length === 0
    // Show the page with the field that needs fixing.
    if (detailsBlocked || accessBlocked) {
      setPage(detailsBlocked ? 'details' : 'access')
      return
    }
    if (!person && !confirmed) {
      setConfirmingInvite(true)
      return
    }
    try {
      let personId = person?.id
      if (person) {
        await updatePerson.mutateAsync({
          id: person.id,
          input: {
            firstName,
            lastName,
            ...detailsOut(),
            ...(accountOn ? { roleIds: form.roleIds, expiresAt: form.expiresAt || null } : {}),
          },
        })
      } else {
        const invited = await invitePerson.mutateAsync({
          firstName,
          lastName,
          email: form.email.trim().toLowerCase(),
          roleIds: form.roleIds,
          expiresAt: form.expiresAt || null,
          ...detailsOut(),
        })
        personId = invited.id
      }
      if (personId && (form.addTeamIds.length > 0 || form.removeTeamIds.length > 0)) {
        await updateTeams.mutateAsync({ personId, addTeamIds: form.addTeamIds, removeTeamIds: form.removeTeamIds })
      }
      onOpenChange(false)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : `Unable to ${person ? 'update' : 'invite'} the person.`)
    }
  }

  return (
    <>
      <AppSheet
        // Escape or a backdrop click asks before dropping unsaved edits.
        unsavedValue={form}
        open={open}
        onOpenChange={onOpenChange}
        // Held on a spinner until every list the fields read from is in, so
        // they open filled rather than filling in one by one.
        loading={accessRoles.isLoading || personTeams.isLoading || teamsOverview.isLoading || ourEntities.isLoading || people.isLoading}
        title={readOnly ? 'User Details' : person ? 'Edit User' : 'Invite User'}
        subtitle={person ? 'Who they are and what they may reach.' : 'An invite to sign in goes to their email when you save.'}
        // Wide, for the section menu down the left.
        width={820}
        footer={
          <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
            {readOnly || (person && !dirty) ? (
              // Keyed apart, or Done would be reused as Cancel and fade from blue.
              <Button key="done" type="button" className={BUTTON_SAVE} onClick={() => onOpenChange(false)}>
                Done
              </Button>
            ) : (
              <>
                <Button key="cancel" type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button key="save" type="submit" form={formId} className={BUTTON_SAVE} disabled={busy}>
                  {busy ? <Spinner /> : person ? 'Save Changes' : 'Send Invite'}
                </Button>
              </>
            )}
          </SheetFooter>
        }
      >
        <div className="flex min-h-0 flex-1">
        {hasAccessPage && <SectionMenu label="User sections" sections={sections} section={page} onSection={setPage} />}
        {/* A real form so Enter saves. The :not([data-chip-action]) keeps the
            38px rule off the role chips' remove buttons. */}
        <form
          id={formId}
          // inert takes the whole body out of the tab order and pointer reach at once.
          inert={readOnly || undefined}
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
          className={cn(
            'scrollbar-slim grid min-h-0 min-w-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 py-5 [&_button:not([data-chip-action]):not([role=switch])]:h-row! [&_input]:h-row!',
            readOnly && 'opacity-60',
          )}
        >
          {/* The heading's own margin does the spacing, so the grid's gap is taken back. */}
          <div className="col-span-2 -mb-4">
            <PanelHeading title={shown.label} hint={shown.hint} />
          </div>
          {page === 'details' ? (
            <>
              <FormSection label="Personal Details" />
              <FilterField label="First Name" required>
                <Input
                  value={form.firstName}
                  placeholder="First Name"
                  autoComplete={NO_AUTOFILL}
                  spellCheck={false}
                  maxLength={60}
                  aria-invalid={firstNameInvalid || undefined}
                  className={cn(FIELD_INPUT, firstNameInvalid && FIELD_INVALID_INPUT)}
                  onChange={(e) => patch({ firstName: e.target.value })}
                />
              </FilterField>
              <FilterField label="Last Name" required>
                <Input
                  value={form.lastName}
                  placeholder="Last Name"
                  autoComplete={NO_AUTOFILL}
                  spellCheck={false}
                  maxLength={60}
                  aria-invalid={lastNameInvalid || undefined}
                  className={cn(FIELD_INPUT, lastNameInvalid && FIELD_INVALID_INPUT)}
                  onChange={(e) => patch({ lastName: e.target.value })}
                />
              </FilterField>
              {/* Typed once, when inviting. After that it reads as plain text. */}
              <FilterField label="Email" required={!person} className="col-span-2">
                {person ? (
                  <ReadOnlyValue>{form.email || '-'}</ReadOnlyValue>
                ) : (
                  <Input
                    type="email"
                    value={form.email}
                    placeholder="name@company.com"
                    autoComplete={NO_AUTOFILL}
                    spellCheck={false}
                    maxLength={200}
                    aria-invalid={emailInvalid || undefined}
                    className={cn(FIELD_INPUT, emailInvalid && FIELD_INVALID_INPUT)}
                    onChange={(e) => patch({ email: e.target.value })}
                  />
                )}
              </FilterField>

              <FormSection label="Country and Phone" />
              <SelectField
                label="Country"
                placeholder="Select Country"
                value={form.countryCode}
                disabled={locale.lockCountry}
                options={COUNTRY_OPTIONS}
                onChange={(v) => patch({ countryCode: v })}
                contentClassName="max-h-48"
              />
              <FilterField label="Phone">
                <PhoneField
                  value={form.phone}
                  onChange={(v) => patch({ phone: v })}
                  defaultCountry={form.countryCode || locale.defaultCountryCode}
                  invalid={phoneInvalid}
                />
              </FilterField>

              <FormSection label="Employing Entity and Delegate" />
              {/* The NTT company they sign "for and on behalf of". */}
              <SelectField
                label="Employing Entity"
                value={form.employingEntityId}
                options={entityOptions}
                onChange={(v) => patch({ employingEntityId: v })}
              />
              {/* Who approves in their place, while they are away. */}
              <SelectField
                label="Approval Delegate"
                value={form.delegateId}
                options={delegateOptions}
                searchable
                onChange={(v) => patch({ delegateId: v })}
                contentClassName="max-h-[210px]"
              />

              {accountOn && (
                <>
                  <FormSection label="Approval Authority" />
                  <ToggleRow
                    className="col-span-2"
                    leadingIcon={ShieldCheck}
                    label="Authorised to Approve"
                    description="May approve up to the limit below. Or any amount if left blank."
                    checked={form.canSign}
                    onCheckedChange={(v) => patch({ canSign: v, signingLimit: v ? form.signingLimit : '' })}
                  />
                  {form.canSign && (
                    <FilterField label="Approval Limit">
                      {/* One field: the currency, a rule, then the amount. */}
                      <div
                        className={cn(
                          'flex h-row items-stretch overflow-hidden rounded-input border bg-input-bg focus-within:border-ring',
                          limitInvalid ? 'border-warning/45' : 'border-input hover:border-input-hover',
                        )}
                      >
                        <span className="flex shrink-0 items-center border-r border-border px-3 text-body text-foreground tabular-nums">
                          {locale.defaultCurrency}
                        </span>
                        <Input
                          value={form.signingLimit}
                          inputMode="decimal"
                          placeholder="No Limit"
                          autoComplete={NO_AUTOFILL}
                          maxLength={20}
                          aria-invalid={limitInvalid || undefined}
                          className={cn(
                            'h-full min-w-0 flex-1 px-3 text-body md:text-body tabular-nums',
                            'rounded-none border-0 shadow-none bg-transparent dark:bg-transparent',
                            'focus-visible:ring-0 aria-invalid:ring-0 aria-invalid:border-0',
                            limitInvalid && 'placeholder:text-warning/70',
                          )}
                          onChange={(e) => patch({ signingLimit: formatMoneyInput(e.target.value) })}
                        />
                      </div>
                    </FilterField>
                  )}
                </>
              )}
            </>
          ) : (
            <>
              {showTeams && (
                <>
                  <FormSection label="Teams and Team Roles" />
                  {!readOnly && runnableTeams.length > 0 && (
                    <div className="col-span-2">
                      <FilterMultiSelect
                        label="Teams"
                        values={tickedTeams}
                        onChange={setTeamIds}
                        options={teamOptions.map((o) => ({ value: o.value, label: o.label, flagCode: o.countryCode || undefined }))}
                        allLabel="Select Teams"
                      />
                    </div>
                  )}
                  <div className="col-span-2 flex min-h-6 flex-wrap items-center gap-3">
                    {person && personTeams.isLoading ? (
                      <Spinner />
                    ) : person && personTeams.isError && personTeams.data === undefined ? (
                      <span className="text-helper text-muted-foreground">Could not load their teams.</span>
                    ) : shownTeams.length === 0 ? (
                      <span className="text-helper text-muted-foreground">Not in a team yet.</span>
                    ) : (
                      // Additions and removals wait for Save with the rest.
                      shownTeams.map((t) => (
                        <span key={t.teamId} className={TAG}>
                          {t.name} ({TEAM_ROLE_LABELS[t.role]})
                          {t.removable && (
                            <button
                              type="button"
                              data-chip-action=""
                              aria-label={`Remove from ${t.name}`}
                              title={`Remove from ${t.name}`}
                              onClick={() =>
                                form.addTeamIds.includes(t.teamId)
                                  ? patch({ addTeamIds: form.addTeamIds.filter((id) => id !== t.teamId) })
                                  : setRemovingTeams([{ teamId: t.teamId, name: t.name }])
                              }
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

              {accountOn && (
                <>
                  <FormSection label="Access Roles and Expiry" />
                  <FilterMultiSelect
                    label="Access Roles"
                    required
                    values={form.roleIds}
                    onChange={(v) => patch({ roleIds: v })}
                    options={roleOptions}
                    allLabel="Select Access Roles"
                    keepPlaceholder
                    invalid={rolesInvalid}
                  />
                  <FilterField label="Access Expires">
                    <DateField
                      id="person-expires"
                      value={form.expiresAt}
                      onChange={(v) => patch({ expiresAt: v })}
                      placeholder="Never"
                    />
                  </FilterField>
                  {form.roleIds.length > 0 && (
                    <div className="col-span-2 flex min-h-6 flex-wrap items-center gap-3">
                      <RoleChips values={form.roleIds} options={roleOptions} onChange={(v) => patch({ roleIds: v })} />
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </form>
        </div>
      </AppSheet>

      <ConfirmDialog
        open={removingTeams.length > 0}
        onOpenChange={(o) => !o && setRemovingTeams([])}
        title="Remove from Team"
        message={`${form.firstName.trim() || 'They'} will be taken out of ${removingTeams.length > 1 ? `${removingTeams.length} teams` : (removingTeams[0]?.name ?? 'the team')} when you save, and stop seeing ${removingTeams.length > 1 ? 'their' : 'its'} documents.`}
        confirmLabel="Remove"
        onConfirm={() => {
          patch({ removeTeamIds: [...form.removeTeamIds, ...removingTeams.map((t) => t.teamId)] })
          setRemovingTeams([])
        }}
      />
      <ConfirmDialog
        open={confirmingInvite}
        onOpenChange={setConfirmingInvite}
        title="Send Invite"
        message={`An invite to sign in will be emailed to ${form.email.trim()}. Check the address is right before sending.`}
        confirmLabel="Send Invite"
        pending={invitePerson.isPending}
        onConfirm={() => {
          setConfirmingInvite(false)
          void save(true)
        }}
      />
    </>
  )
}

export function InvitePersonButton({ asCard = false }: { asCard?: boolean }) {
  const [open, setOpen] = useState(false)
  // An invite always carries roles, so it needs Users & Access Roles write too.
  const { can } = usePermissions()
  if (!can('Users', 'write') || !can('Users & Access Roles', 'write')) return null

  return (
    <>
      {asCard ? (
        <AddCardSlot
          label="Invite user"
          transitionName="add-card-slot"
          onClick={() => setOpen(true)}
          // Matches however far open the cards beside it are.
          render={() => <PersonCardSkeleton />}
        />
      ) : (
        <Button size="sm" className={PANEL_BUTTON_PRIMARY} onClick={() => setOpen(true)}>
          <CirclePlus size={14} />
          Invite User
        </Button>
      )}
      <PersonDrawer open={open} onOpenChange={setOpen} />
    </>
  )
}
