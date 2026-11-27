import { useId, useState } from 'react'
import type { PendingDocument } from '@/components/shared/documents-field'
import { notifyError } from '@/lib/notify'
import { DateRangeField } from '@/components/shared/date-fields'
import { Briefcase, CalendarRange, Paperclip, ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { SheetFooter } from '@/components/ui/sheet'
import { AppSheet } from '@/components/shared/app-sheet'
import { SectionMenu } from '@/components/shared/section-menu'
import { PanelHeading } from '@/components/settings/panel-heading'
import { Spinner } from '@/components/ui/spinner'
import {
  BUTTON_CANCEL,
  BUTTON_SAVE,
  FIELD_INPUT,
  FIELD_INVALID_INPUT,
  FormSection,
  NO_AUTOFILL,
  SelectField,
  useResetOnOpen,
} from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { EngagementDocuments } from '@/components/engagements/engagement-documents'
import { ApprovalRulesEditor, type PendingRule } from '@/components/approval/approval-rules-editor'
import { COUNTRIES, ENGAGEMENT_STATUSES, ENGAGEMENT_STATUS_LABELS, type EngagementStatus } from '@/lib/constants'
import { useCreateEngagement, useUpdateEngagement, useUploadEngagementDocument } from '@/hooks/use-engagements'
import { useClientEntities, useClients } from '@/hooks/use-clients'
import { isOffered } from '@/lib/list-links'
import { useEngagementTypes, useOurEntities, useSetApprovalRule } from '@/hooks/use-teams'
import { usePermissions } from '@/hooks/use-permissions'
import { useOrgLocale } from '@/hooks/use-org-locale'
import { ALL_TEAMS, useCurrentTeam } from '@/context/team-context'
import type { Client, Engagement } from '@/types/entities'
import { tr } from '@/lib/terms'

// Every engagement has an owning team, whose members change it, and a type
// from the list global admins keep.

interface EngagementForm {
  name: string
  reference: string
  teamId: string
  typeId: string
  status: EngagementStatus
  country: string
  dateFrom: string
  dateTo: string
  description: string
  /** DEFAULT_ENTITY for the default on either side. */
  ourEntityId: string
  clientEntityId: string
}

// The calendar's year list spans ten years either way.
const YEAR_NOW = new Date().getFullYear()
const CAL_START = new Date(YEAR_NOW - 10, 0, 1)
const CAL_END = new Date(YEAR_NOW + 10, 11, 31)

// The select's "Default" choice; a select option cannot be the empty string,
// so the form holds this and the save sends ''.
const DEFAULT_ENTITY = 'default'
const entityIdOut = (v: string) => (v === DEFAULT_ENTITY ? '' : v)

function formOf(engagement: Engagement | undefined, defaultTeamId: string): EngagementForm {
  return {
    name: engagement?.engagementName ?? '',
    reference: engagement?.reference ?? '',
    teamId: engagement?.teamId ?? defaultTeamId,
    typeId: engagement?.engagementTypeId ?? '',
    // New engagements start as prospects.
    status: engagement?.status ?? 'prospective',
    country: engagement?.countryCode ?? '',
    dateFrom: engagement?.startDate ?? '',
    dateTo: engagement?.endDate ?? '',
    description: engagement?.description ?? '',
    ourEntityId: engagement?.ourEntityId ?? DEFAULT_ENTITY,
    clientEntityId: engagement?.clientEntityId ?? DEFAULT_ENTITY,
  }
}

const STATUS_OPTIONS = ENGAGEMENT_STATUSES.map((s) => ({ value: s, label: ENGAGEMENT_STATUS_LABELS[s] }))
const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ value: c.code, label: c.name, flagCode: c.code }))

// The drawer's sections, down its left.
const SECTIONS = [
  { key: 'details', label: 'Engagement Details', icon: Briefcase, hint: 'What the work is and which team owns it.' },
  { key: 'terms', label: 'Entities and Dates', icon: CalendarRange, hint: 'Who the contract is between, and when it runs.' },
  { key: 'attachments', label: 'Attachments', icon: Paperclip, hint: 'The files that belong to this engagement.' },
  { key: 'approval', label: 'Approval Rules', icon: ShieldCheck, hint: 'Which approver group each document category goes to for this engagement.' },
] as const
type SectionKey = (typeof SECTIONS)[number]['key']

// Create without `engagement`, edit with it. Resets on every open rather than
// keying by id, so the close animation isn't cut short by an unmount.
export function EngagementDialog({
  open,
  onOpenChange,
  clientId,
  client,
  engagement,
  onCreated,
  readOnly: readOnlyProp = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Null only when creating from the All Engagements page, which asks for the client. */
  clientId: string | null
  /** Shown above the engagement's fields on read-only views, so you can see whose work it is. */
  client?: Client
  engagement?: Engagement
  /** Same fields, dimmed and made `inert`, as in ClientDialog. */
  readOnly?: boolean
  /** Gets the new engagement's id (null if it couldn't be found) so a caller can jump to it. */
  onCreated?: (engagementId: string | null) => void
}) {
  const createEngagement = useCreateEngagement()
  const updateEngagement = useUpdateEngagement()
  const { can } = usePermissions()
  const { teams, isGlobalAdmin, currentTeamId } = useCurrentTeam()
  const types = useEngagementTypes(open)
  // Live clients only: the server refuses an engagement under an archived one.
  const pickClient = clientId === null && !engagement
  const clients = useClients()
  const clientOptions = (clients.data ?? [])
    .filter((c) => !c.isArchived)
    .map((c) => ({ value: c.id, label: c.clientName }))
    .sort((a, b) => a.label.localeCompare(b.label))
  const [pickedClientId, setPickedClientId] = useState('')
  const targetClientId = clientId ?? engagement?.clientId ?? pickedClientId
  const targetClient = clients.data?.find((c) => c.id === targetClientId)
  const uploadDocument = useUploadEngagementDocument()
  // Who the contract is between: one of our companies and one of the client's.
  const ourEntities = useOurEntities(open)
  const clientEntities = useClientEntities(open && targetClientId ? targetClientId : null)
  // The client's entities load again when another client is picked, so only the first load holds the form.
  const loading = types.isLoading || clients.isLoading || ourEntities.isLoading || (!pickClient && clientEntities.isLoading)

  // Every team for a global admin, your own otherwise. The switcher's team is
  // the default when it is one of them.
  const teamOptions = teams
    .filter((t) => isGlobalAdmin || t.myRole !== null)
    .map((t) => ({ value: t.id, label: t.name }))
  // A new engagement starts on its team's country, else the organisation's.
  // Locked, the organisation's is the only one.
  const locale = useOrgLocale()
  const startCountry = (teamId: string) =>
    locale.lockCountry ? locale.defaultCountryCode : teams.find((t) => t.id === teamId)?.countryCode || locale.defaultCountryCode
  const defaultTeamId =
    currentTeamId && currentTeamId !== ALL_TEAMS && teamOptions.some((o) => o.value === currentTeamId)
      ? currentTeamId
      : teamOptions.length === 1
        ? teamOptions[0].value
        : ''
  // Only the owning team changes an engagement, and nobody changes one under
  // an archived client.
  const ownsIt = !engagement || isGlobalAdmin || teams.some((t) => t.id === engagement.teamId && t.myRole !== null)
  const readOnly = readOnlyProp || !can('Engagements', 'write') || !ownsIt || !!targetClient?.isArchived

  const [form, setForm] = useState<EngagementForm>(() => formOf(undefined, ''))
  const ownTeam = teams.find((t) => t.id === form.teamId)
  // The active types offered to the team's business unit, plus the one this
  // engagement already has, so opening it does not blank the field.
  const typeOptions = (types.data ?? [])
    .filter((t) => (t.isActive && isOffered(t.businessUnitIds, ownTeam?.businessUnitId ?? null)) || t.id === engagement?.engagementTypeId)
    .map((t) => ({ value: t.id, label: t.name }))
  const orgDefault = (ourEntities.data ?? []).find((e) => e.isDefault)
  const ourDefaultName = ownTeam?.defaultEntityName || orgDefault?.registeredName || 'none set yet'
  const clientDefaultName = (clientEntities.data ?? []).find((e) => e.isDefault)?.registeredName ?? 'none set yet'
  // Live entities, plus the one this engagement already names if it has since
  // been switched off, so opening it does not change it.
  const ourOptions = [
    { value: DEFAULT_ENTITY, label: `Default (${ourDefaultName})` },
    ...(ourEntities.data ?? [])
      .filter((e) => e.isActive || e.id === engagement?.ourEntityId)
      .map((e) => ({ value: e.id, label: e.registeredName })),
  ]
  const clientEntityOptions = [
    { value: DEFAULT_ENTITY, label: `Default (${clientDefaultName})` },
    ...(clientEntities.data ?? [])
      .filter((e) => e.isActive || e.id === engagement?.clientEntityId)
      .map((e) => ({ value: e.id, label: e.tradingName ? `${e.registeredName} (trading as ${e.tradingName})` : e.registeredName })),
  ]
  // Set on the first blocked save, so empty required fields flag inline.
  const [attempted, setAttempted] = useState(false)
  const saving = createEngagement.isPending || updateEngagement.isPending
  const formId = useId()

  // Files dropped before the engagement exists. They upload once the save returns an id.
  const [pendingDocuments, setPendingDocuments] = useState<PendingDocument[]>([])
  // Approval rules picked before the engagement exists, saved the same way.
  const [pendingRules, setPendingRules] = useState<PendingRule[]>([])
  const setRule = useSetApprovalRule()

  const [page, setPage] = useState<SectionKey>('details')
  const shown = SECTIONS.find((s) => s.key === page)!
  // What the drawer holds, and what it held as it opened, to tell whether
  // anything has changed.
  const current = [form, pickedClientId, pendingDocuments.map((p) => p.file.name), pendingRules]
  const [initial, setInitial] = useState('')
  const dirty = JSON.stringify(current) !== initial

  useResetOnOpen(open, () => {
    const start = formOf(engagement, defaultTeamId)
    const opened = { ...start, country: locale.lockCountry || !engagement ? startCountry(start.teamId) : start.country }
    setForm(opened)
    setInitial(JSON.stringify([opened, '', [], []]))
    setPickedClientId('')
    setPendingDocuments([])
    setPendingRules([])
    setAttempted(false)
    setPage('details')
  }, !loading)

  function patch(fields: Partial<EngagementForm>) {
    setForm((prev) => ({ ...prev, ...fields }))
  }

  // Status always has a value, so it needs no check.
  const clientInvalid = attempted && !targetClientId
  const nameInvalid = attempted && !form.name.trim()
  const teamInvalid = attempted && !form.teamId
  const typeInvalid = attempted && !form.typeId
  const countryInvalid = attempted && !form.country
  const datesInvalid = attempted && (!form.dateFrom || !form.dateTo)

  // A failed upload doesn't undo the save. The engagement is real either way
  // and the file can be attached again.
  async function attachPending(id: string) {
    if (pendingDocuments.length === 0) return
    try {
      await Promise.all(pendingDocuments.map(({ file, metadata }) => uploadDocument.mutateAsync({ engagementId: id, file, metadata })))
      setPendingDocuments([])
    } catch {
      // useUploadEngagementDocument already toasts the reason.
    }
  }

  // Like the files: a rule that fails doesn't undo the save, and can be set again.
  async function savePendingRules(id: string) {
    try {
      for (const rule of pendingRules) await setRule.mutateAsync({ scope: 'engagement', id, ...rule })
      setPendingRules([])
    } catch {
      // useSetApprovalRule already reports the reason.
    }
  }

  async function onSave() {
    setAttempted(true)
    // Shown inline, on the section with the field to fix.
    if (!targetClientId || !form.name.trim() || !form.teamId || !form.typeId || !form.country) return setPage('details')
    if (!form.dateFrom || !form.dateTo) return setPage('terms')
    // Mirrors the server's isDisplayName: free-form, but not just punctuation.
    if (!/[\p{L}\p{N}]/u.test(form.name.trim())) {
      notifyError(tr('Engagement name must contain at least one letter or number.'))
      return
    }
    if (form.dateFrom > form.dateTo) {
      notifyError(tr('An engagement cannot end before it starts.'))
      return
    }
    const input = {
      clientId: targetClientId,
      engagementName: form.name.trim(),
      engagementTypeId: form.typeId,
      teamId: form.teamId,
      status: form.status,
      countryCode: form.country,
      startDate: form.dateFrom,
      endDate: form.dateTo,
      reference: form.reference.trim(),
      description: form.description.trim(),
      ourEntityId: entityIdOut(form.ourEntityId),
      clientEntityId: entityIdOut(form.clientEntityId),
    }

    try {
      if (engagement) {
        await updateEngagement.mutateAsync({ id: engagement.id, input })
        await attachPending(engagement.id)
      } else {
        const created = await createEngagement.mutateAsync(input)
        if (created.engagementId) {
          await attachPending(created.engagementId)
          await savePendingRules(created.engagementId)
        }
        onCreated?.(created.engagementId ?? null)
      }
      onOpenChange(false)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : tr(`Unable to ${engagement ? 'update' : 'create'} the engagement.`))
    }
  }

  return (
    <AppSheet
      // Escape or a backdrop click asks before dropping unsaved edits.
      unsavedValue={current}
      open={open}
      onOpenChange={onOpenChange}
      // Held on a spinner until the lists the fields read from are in.
      loading={loading}
      title={tr(readOnly ? 'Engagement Details' : engagement ? 'Edit Engagement' : 'Create Engagement')}
      subtitle={
        engagement && !ownsIt
          ? `Owned by ${engagement.teamName}. Only that team's members can change it.`
          : 'What the work is, which team owns it, and the dates it covers.'
      }
      // Wide, for the section menu down the left.
      width={820}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          {readOnly || (engagement && !dirty) ? (
            // Keyed apart, or Done would be reused as Cancel and fade from blue.
            <Button key="done" type="button" className={BUTTON_SAVE} onClick={() => onOpenChange(false)}>
              Done
            </Button>
          ) : (
            <>
              <Button
                key="cancel"
                type="button"
                variant="outline"
                className={BUTTON_CANCEL}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button key="save" type="submit" form={formId} className={BUTTON_SAVE} disabled={saving}>
                {saving ? <Spinner /> : engagement ? 'Save Changes' : tr('Save Engagement')}
              </Button>
            </>
          )}
        </SheetFooter>
      }
    >
      {/* A real form so Enter submits. The footer's Save sits outside it and
          joins through the form attribute. */}
      <div className="flex min-h-0 flex-1">
      <SectionMenu label={tr('Engagement sections')} sections={SECTIONS} section={page} onSection={setPage} />
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault()
          void onSave()
        }}
        className="scrollbar-slim grid min-h-0 min-w-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 py-5 [&_button:not([data-documents]_button)]:h-row! [&_input]:h-row!"
      >
        <div className="col-span-2 -mb-4">
          <PanelHeading title={shown.label} hint={shown.hint} />
        </div>
        {/* Only the fields go read-only, so the files can still be downloaded. */}
        <div
          inert={readOnly || undefined}
          className={cn('col-span-2 grid grid-cols-2 gap-4', readOnly && 'opacity-60', (page === 'attachments' || page === 'approval') && 'hidden')}
        >
        {page === 'details' && (
          <>
        {readOnly && client && (
          <>
            <FormSection label={tr('Client Details')} />
            <FilterField label={tr('Client')} className="col-span-2">
              <Input value={client.clientName} readOnly className={FIELD_INPUT} />
            </FilterField>
            <FilterField label="Industry">
              <Input value={client.industry} readOnly className={FIELD_INPUT} />
            </FilterField>
            <FilterField label="Country">
              <Input
                value={COUNTRIES.find((c) => c.code === client.countryCode)?.name ?? client.countryCode}
                readOnly
                className={FIELD_INPUT}
              />
            </FilterField>
          </>
        )}

        <FormSection label={tr('Engagement Details')} />
        {/* Asked for when there is no client yet; fixed when it was opened from one. */}
        {!engagement && (
          <div className="col-span-2">
            <SelectField
              label={tr('Client')}
              required
              placeholder={tr('Select Client')}
              value={targetClientId}
              disabled={!pickClient}
              invalid={clientInvalid}
              options={clientOptions}
              onChange={(v) => {
                setPickedClientId(v)
                patch({ clientEntityId: DEFAULT_ENTITY })
              }}
              contentClassName="max-h-48"
            />
          </div>
        )}
        <FilterField label={tr('Engagement Name')} required className="col-span-2">
          <div className="relative">
            <Input
              value={form.name}
              placeholder={tr('Engagement Name')}
              autoComplete={NO_AUTOFILL}
              spellCheck={false}
              maxLength={200}
              aria-invalid={nameInvalid || undefined}
              className={cn(FIELD_INPUT, 'pr-9', nameInvalid && FIELD_INVALID_INPUT)}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </div>
        </FilterField>
        <FilterField label="Reference">
          <Input
            value={form.reference}
            placeholder="Example: SOW-0042"
            autoComplete={NO_AUTOFILL}
            spellCheck={false}
            maxLength={100}
            className={FIELD_INPUT}
            onChange={(e) => patch({ reference: e.target.value })}
          />
        </FilterField>
        <SelectField
          label="Owning Team"
          required
          placeholder="Select Team"
          value={form.teamId}
          invalid={teamInvalid}
          // A team you are not in still shows by name on a read-only view.
          options={
            engagement && !teamOptions.some((o) => o.value === engagement.teamId)
              ? [...teamOptions, { value: engagement.teamId, label: engagement.teamName }]
              : teamOptions
          }
          onChange={(v) => {
            patch({ teamId: v, ...(!engagement && form.country === startCountry(form.teamId) ? { country: startCountry(v) } : {}) })
            // Another team has other approver groups, so rules picked for the last one go.
            setPendingRules([])
          }}
        />
        <SelectField label="Type" required placeholder="Select Type" value={form.typeId} invalid={typeInvalid} options={typeOptions} onChange={(v) => patch({ typeId: v })} />
        <SelectField label="Country" required placeholder="Select Country" value={form.country} invalid={countryInvalid} disabled={locale.lockCountry} options={COUNTRY_OPTIONS} onChange={(v) => patch({ country: v })} contentClassName="max-h-48" />

        <FormSection label="Description" />
        <FilterField label="Description" className="col-span-2">
          <Textarea
            value={form.description}
            rows={3}
            placeholder={tr('What the engagement covers')}
            maxLength={1000}
            className={cn(FIELD_INPUT, 'min-h-[96px]')}
            onChange={(e) => patch({ description: e.target.value })}
          />
        </FilterField>
          </>
        )}

        {page === 'terms' && (
          <>
        <FormSection label={tr('Our Entity and Client Entity')} />
        <SelectField label="Our Entity" value={form.ourEntityId} options={ourOptions} onChange={(v) => patch({ ourEntityId: v })} />
        <SelectField
          label={tr('Client Entity')}
          value={form.clientEntityId}
          disabled={!targetClientId}
          options={clientEntityOptions}
          onChange={(v) => patch({ clientEntityId: v })}
        />

        <FormSection label="Dates and Status" />
        <FilterField label="Period" required>
          <DateRangeField
            id="engagement-dates"
            from={form.dateFrom}
            to={form.dateTo}
            onChange={(from, to) => patch({ dateFrom: from, dateTo: to })}
            placeholder="Select Dates"
            invalid={datesInvalid}
            startMonth={CAL_START}
            endMonth={CAL_END}
          />
        </FilterField>
        <SelectField label="Status" placeholder="Select Status" value={form.status} options={STATUS_OPTIONS} onChange={(v) => patch({ status: v as EngagementStatus })} />
          </>
        )}

        </div>

        {/* Saved on their own, a rule at a time. */}
        {page === 'approval' &&
          (engagement ? (
            <div className="col-span-2">
              <ApprovalRulesEditor scope="engagement" id={engagement.id} open={open} />
            </div>
          ) : form.teamId ? (
            <div className="col-span-2">
              <ApprovalRulesEditor
                scope="engagement"
                open={open}
                pending={{ rules: pendingRules, onChange: setPendingRules, teamId: form.teamId, clientId: targetClientId || null }}
              />
            </div>
          ) : (
            <p className="col-span-2 text-helper text-muted-foreground">Pick the owning team on Details first. Its approver groups are offered here.</p>
          ))}
        {page === 'attachments' && (
          <EngagementDocuments
            engagementId={engagement?.id ?? null}
            pending={pendingDocuments}
            onPendingChange={setPendingDocuments}
            readOnly={readOnly}
          />
        )}
      </form>
      </div>

    </AppSheet>
  )
}
