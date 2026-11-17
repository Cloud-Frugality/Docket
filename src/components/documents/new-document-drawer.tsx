import { Fragment, useState } from 'react'
import { useNavigate } from 'react-router'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { notifyError } from '@/lib/notify'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SheetFooter } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet } from '@/components/shared/app-sheet'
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
import { EmptyState } from '@/components/shared/empty-state'
import { FilterField } from '@/components/shared/filter-drawer'
import { TickSelect } from '@/components/shared/tick-select'
import { ToggleRow } from '@/components/shared/toggle-row'
import { DocumentFieldInput, isWideField } from '@/components/documents/document-field-input'
import { CURRENCIES, CURRENCY_SYMBOLS } from '@/lib/constants'
import { conditionHolds, initialValues, isMissing, toPayloadValues, type FormValue } from '@/lib/document-form'
import { labelFromKey } from '@/lib/template-fields'
import { useCurrentTeam } from '@/context/team-context'
import { useOrgLocale, useOrgModules } from '@/hooks/use-org-locale'
import { useClients } from '@/hooks/use-clients'
import { useEngagements } from '@/hooks/use-engagements'
import { useCreateDocument, useGenerationForm, useGenerationTemplates } from '@/hooks/use-generated-documents'
import type { Engagement } from '@/types/entities'
import { tr } from '@/lib/terms'

// Radix Select can't hold an empty value, so "none" is a word.
const NONE = 'none'

/**
 * A new document in two steps under a trail: pick the template and what it's
 * for, then fill in its fields. Started from an engagement, the client,
 * engagement and team are fixed; from a client, the client is.
 */
export function NewDocumentDrawer({
  open,
  onOpenChange,
  client: clientProp,
  engagement: engagementProp,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  client?: { id: string; name: string }
  engagement?: Engagement
}) {
  // Kept while the drawer closes, so it doesn't change under the closing animation.
  const [kept, setKept] = useState({ client: clientProp, engagement: engagementProp })
  if (open && (kept.client?.id !== clientProp?.id || kept.engagement?.id !== engagementProp?.id)) {
    setKept({ client: clientProp, engagement: engagementProp })
  }
  const { client, engagement } = kept
  const navigate = useNavigate()
  const { teams, currentTeam, isGlobalAdmin } = useCurrentTeam()
  const locale = useOrgLocale()
  const modules = useOrgModules()
  const create = useCreateDocument()

  const fixedClientId = engagement?.clientId ?? client?.id ?? null
  const [step, setStep] = useState<'template' | 'details'>('template')
  const [teamId, setTeamId] = useState<string>('')
  const [clientId, setClientId] = useState<string>(NONE)
  const [engagementId, setEngagementId] = useState<string>(NONE)
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [currency, setCurrency] = useState('')
  const [values, setValues] = useState<Record<string, FormValue>>({})
  const [toggles, setToggles] = useState<Record<string, boolean>>({})
  // The template the values were started for, so picking another starts afresh.
  const [valuesFor, setValuesFor] = useState<string | null>(null)
  const [attempted, setAttempted] = useState(false)

  useResetOnOpen(open, () => {
    setStep('template')
    setTeamId(engagement?.teamId ?? currentTeam?.id ?? teams[0]?.id ?? '')
    setClientId(fixedClientId ?? NONE)
    setEngagementId(engagement?.id ?? NONE)
    setTemplateId(null)
    setTitle('')
    setValuesFor(null)
    setAttempted(false)
  })

  const clients = useClients(open && !fixedClientId && modules.clients)
  const pickedClientId = clientId === NONE ? null : clientId
  const engagements = useEngagements(open && !engagement && modules.engagements ? pickedClientId : null)
  // A document on an engagement belongs to its team, so only engagements of
  // the caller's own teams are offered.
  const engagementChoices = (engagements.data ?? []).filter((e) => isGlobalAdmin || teams.some((t) => t.id === e.teamId))
  const pickedEngagement = engagement ?? engagementChoices.find((e) => e.id === engagementId) ?? null
  const effectiveTeamId = pickedEngagement?.teamId ?? teamId
  const templates = useGenerationTemplates(open ? effectiveTeamId || null : null, pickedEngagement?.engagementTypeId ?? null)
  const template = (templates.data ?? []).find((t) => t.id === templateId) ?? null
  const form = useGenerationForm(open ? templateId : null)

  const clientName = client?.name ?? (clients.data ?? []).find((c) => c.id === pickedClientId)?.clientName ?? ''
  const blocker = !template
    ? 'Pick a template.'
    : template.requiresClient && !pickedClientId
      ? tr('This template needs a client.')
      : template.requiresEngagement && !pickedEngagement
        ? tr('This template needs an engagement.')
        : null

  const team = teams.find((t) => t.id === effectiveTeamId)
  const symbol = CURRENCY_SYMBOLS[currency] ?? currency
  const fields = form.data?.fields ?? []
  const removable = (form.data?.sections ?? []).filter((s) => s.editMode === 'removable')
  const missing = fields.filter((f) => isMissing(f, values[f.key])).map((f) => f.key)

  function toDetails() {
    if (blocker || !template) return
    if (valuesFor !== template.id) {
      setTitle(`${template.name}${clientName ? ` for ${clientName}` : ''}`)
      setCurrency(locale.lockCurrency ? locale.defaultCurrency : team?.defaultCurrency || locale.defaultCurrency)
      setAttempted(false)
    }
    setStep('details')
  }

  // The form loads after the step opens, so its starting values are taken here.
  if (step === 'details' && form.data && template && valuesFor !== template.id) {
    setValues(initialValues(form.data.fields))
    setToggles(Object.fromEntries(form.data.sections.filter((s) => s.editMode === 'removable').map((s) => [s.key, s.defaultIncluded])))
    setValuesFor(template.id)
  }

  async function save() {
    setAttempted(true)
    if (!template || !form.data) return
    if (!title.trim() || missing.length > 0) {
      notifyError('Fill in the required fields first.')
      return
    }
    try {
      const result = await create.mutateAsync({
        templateId: template.id,
        teamId: effectiveTeamId,
        clientId: pickedClientId,
        engagementId: pickedEngagement?.id ?? null,
        title: title.trim(),
        currency,
        values: toPayloadValues(form.data.fields, values),
        sections: toggles,
      })
      onOpenChange(false)
      navigate(`/documents/${result.id}`)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to create the document.')
    }
  }

  const crumbs = ['Template', ...(step === 'details' && template ? [template.name] : [])]
  const teamOptions = teams.map((t) => ({ value: t.id, label: t.name }))
  const clientOptions = [{ value: NONE, label: tr('No Client') }, ...(clients.data ?? []).map((c) => ({ value: c.id, label: c.clientName }))]
  const engagementOptions = [{ value: NONE, label: tr('No Engagement') }, ...engagementChoices.map((e) => ({ value: e.id, label: e.engagementName }))]

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      unsavedValue={step === 'details' ? { title, currency, values, toggles } : undefined}
      // Held on a spinner until the lists the fields read from are in.
      loading={clients.isLoading}
      title="New Document"
      subtitle="Pick a template, fill in its fields, and a draft is written for you."
      width={900}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {step === 'template' ? (
            <Button type="button" className={BUTTON_SAVE} disabled={!!blocker} title={blocker ?? undefined} onClick={toDetails}>
              Next
            </Button>
          ) : (
            <Button type="button" className={BUTTON_SAVE} disabled={create.isPending || !form.data} onClick={() => void save()}>
              {create.isPending ? <Spinner /> : 'Create Draft'}
            </Button>
          )}
        </SheetFooter>
      }
    >
      {/* The trail: the first crumb leads back, keeping what's been typed. */}
      <nav aria-label="Breadcrumb" className="flex shrink-0 items-center gap-1.5 px-5 pt-4 text-helper">
        {crumbs.map((label, i) => (
          <Fragment key={`${i}-${label}`}>
            {i > 0 && <ChevronRight size={12} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />}
            {i < crumbs.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep('template')}
                className="-mx-1.5 -my-1 cursor-pointer px-1.5 py-1 text-muted-foreground transition-colors hover:text-foreground"
              >
                {label}
              </button>
            ) : (
              <span aria-current="page" className="text-foreground">
                {label}
              </span>
            )}
          </Fragment>
        ))}
      </nav>

      <div className="scrollbar-slim grid min-h-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 py-5 [&_button[role=combobox]]:h-row! [&_input]:h-row!">
        {step === 'template' ? (
          <>
            <FormSection label={tr(modules.engagements ? 'Team, Client and Engagement' : modules.clients ? 'Team and Client' : 'Team')} />
            {engagement ? (
              <>
                <SelectField label="Team" value={engagement.teamId} disabled options={[{ value: engagement.teamId, label: engagement.teamName }]} onChange={() => {}} />
                <SelectField label={tr('Engagement')} value={engagement.id} disabled options={[{ value: engagement.id, label: engagement.engagementName }]} onChange={() => {}} />
              </>
            ) : (
              <>
                <SelectField
                  label="Team"
                  required
                  placeholder="Select Team"
                  value={pickedEngagement ? pickedEngagement.teamId : teamId}
                  // An engagement's document is its team's.
                  disabled={!!pickedEngagement}
                  options={pickedEngagement ? [{ value: pickedEngagement.teamId, label: pickedEngagement.teamName }] : teamOptions}
                  onChange={(v) => {
                    setTeamId(v)
                    setTemplateId(null)
                  }}
                />
                {modules.clients && <SelectField
                  label={tr('Client')}
                  placeholder={tr('Select Client')}
                  value={clientId}
                  disabled={!!client}
                  options={client ? [{ value: client.id, label: client.name }] : clientOptions}
                  searchable={!client}
                  onChange={(v) => {
                    setClientId(v)
                    setEngagementId(NONE)
                  }}
                />}
                {modules.engagements && <SelectField
                  label={tr('Engagement')}
                  placeholder={tr('Select Engagement')}
                  value={engagementId}
                  disabled={!pickedClientId}
                  options={engagementOptions}
                  searchable
                  onChange={(v) => {
                    setEngagementId(v)
                    setTemplateId(null)
                  }}
                />}
                {/* Fills the row's empty half. */}
                {modules.clients !== modules.engagements ? null : <div />}
              </>
            )}

            <FormSection label="Template" />
            <div className="col-span-2 overflow-hidden rounded-card border border-border">
              {templates.isLoading ? (
                <div className="flex justify-center py-10">
                  <Spinner />
                </div>
              ) : templates.isError ? (
                <EmptyState title="Could not load the templates." hint="Check your connection and try again." />
              ) : (templates.data ?? []).length === 0 ? (
                <EmptyState
                  title="No templates to use here."
                  hint={pickedEngagement ? tr('None is published for this engagement type.') : 'Publish a template first.'}
                />
              ) : (
                (templates.data ?? []).map((t) => (
                  <div
                    key={t.id}
                    role="radio"
                    aria-checked={t.id === templateId}
                    tabIndex={0}
                    onClick={() => setTemplateId(t.id)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setTemplateId(t.id))}
                    className="flex cursor-pointer items-center gap-3 border-b border-border px-4 py-3 transition-colors last:border-b-0 hover:bg-row-hover"
                  >
                    <TickSelect role="radio" checked={t.id === templateId} onSelect={() => setTemplateId(t.id)} label={t.name} />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-body text-foreground">{t.name}</span>
                      <span className="truncate text-helper text-muted-foreground">
                        {[
                          t.categoryName,
                          t.scope === 'organisation' ? 'Organisation template' : 'Team template',
                          `Version ${t.version}`,
                          t.requiresEngagement ? tr('Needs an engagement') : t.requiresClient ? tr('Needs a client') : null,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
            {template && blocker && <p className="col-span-2 text-helper text-warning">{blocker}</p>}
          </>
        ) : !form.data ? (
          <div className="col-span-2 flex justify-center py-10">
            {form.isError ? <EmptyState title="Could not load the template's form." hint="Check your connection and try again." /> : <Spinner />}
          </div>
        ) : (
          <>
            <FormSection label="Title and Currency" />
            <FilterField label="Title" required className="col-span-2">
              <Input
                value={title}
                autoComplete={NO_AUTOFILL}
                maxLength={200}
                aria-invalid={(attempted && !title.trim()) || undefined}
                className={cn(FIELD_INPUT, attempted && !title.trim() && FIELD_INVALID_INPUT)}
                onChange={(e) => setTitle(e.target.value)}
              />
            </FilterField>
            <SelectField
              label="Currency"
              required
              value={currency}
              disabled={locale.lockCurrency}
              options={CURRENCIES.map((c) => ({ value: c, label: c }))}
              onChange={setCurrency}
            />
            <div />

            {fields.length > 0 && <FormSection label="Template Fields" />}
            {fields.map((f) => (
              <div key={f.key} className={cn('min-w-0', isWideField(f) && 'col-span-2')}>
                <DocumentFieldInput
                  field={f}
                  value={values[f.key]}
                  invalid={attempted && missing.includes(f.key)}
                  symbol={symbol}
                  currency={currency}
                  onChange={(v) => setValues((prev) => ({ ...prev, [f.key]: v }))}
                />
              </div>
            ))}

            {removable.length > 0 && <FormSection label="Optional Sections" />}
            {removable.map((s) => {
              const holds = conditionHolds(s, values)
              return (
                <ToggleRow
                  key={s.key}
                  className="col-span-2"
                  label={s.title}
                  description={
                    holds
                      ? undefined
                      : `Left out unless ${labelFromKey(s.includeIf?.field ?? '')} is ${s.includeIf?.equals ?? ''}.`
                  }
                  checked={holds && (toggles[s.key] ?? s.defaultIncluded)}
                  disabled={!holds}
                  onCheckedChange={(v) => setToggles((prev) => ({ ...prev, [s.key]: v }))}
                />
              )
            })}
          </>
        )}
      </div>
    </AppSheet>
  )
}
