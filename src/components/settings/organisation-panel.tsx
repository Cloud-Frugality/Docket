import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { BanknoteArrowDown, BriefcaseBusiness, Building2, GlobeLock, UserCheck } from 'lucide-react'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { FIELD_INPUT, FIELD_INVALID_INPUT, FormSection, NO_AUTOFILL, SelectField } from '@/components/shared/dialog-form'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { FilterField } from '@/components/shared/filter-drawer'
import { PageTrail } from '@/components/shared/page-trail'
import { ToggleRow } from '@/components/shared/toggle-row'
import type { PanelProps } from '@/components/settings/panel'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import { PanelHeading } from '@/components/settings/panel-heading'
import { COUNTRIES, CURRENCIES, DATE_FORMATS, TIME_ZONES } from '@/lib/constants'
import { countryName } from '@/lib/format'
import { DEFAULT_TERMS, MAX_TERM, type Terms } from '@/lib/terms'
import { DEFAULT_UPLOAD_MAX_MB, DEFAULT_UPLOAD_TYPES, UPLOAD_FILE_TYPES, UPLOAD_MAX_MB_CEILING, UPLOAD_MAX_MB_CHOICES } from '@/lib/upload-rules'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { RoleChips } from '@/components/access-roles/role-chips'
import { TAG } from '@/lib/ui-classes'
import type { LocaleDrift, ModuleDrift } from '@/lib/api/teams'
import { useGlobalAdmins, useLocaleDriftCheck, useModuleDriftCheck, useTeamsOverview, useUpdateOrganisation } from '@/hooks/use-teams'

// The section's two pages, named in its trail.
const PAGES = [
  { page: 'details', label: 'Organisation Details', hint: 'Its name, its defaults, and how it shows dates.' },
  { page: 'records', label: 'Clients and Engagements', hint: 'Whether it uses them, and what it calls them.' },
] as const
type Page = (typeof PAGES)[number]['page']

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ value: c.code, label: c.name, flagCode: c.code }))
const CURRENCY_OPTIONS = CURRENCIES.map((c) => ({ value: c, label: c }))
// A select can't hold an empty value, so "no automatic delete" has a name.
const BIN_NEVER = 'never'
const BIN_OPTIONS = [
  { value: BIN_NEVER, label: 'Never (Until Deleted by Hand)' },
  ...[30, 60, 90, 180, 365].map((days) => ({ value: String(days), label: `${days} Days` })),
]
// The same pill the other pickers in Settings show their picks as.
const PILL = 'h-row bg-pill py-0 transition-colors hover:border-input-hover'
const UPLOAD_TYPE_OPTIONS = UPLOAD_FILE_TYPES.map((t) => ({ value: t.key, label: t.label }))
const TIME_ZONE_OPTIONS = TIME_ZONES.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))
// Each format shown as the date it would print.
const DATE_FORMAT_OPTIONS = DATE_FORMATS.map((f) => ({ value: f, label: format(new Date(2026, 9, 31), f) }))

/**
 * The organisation's name, defaults, time zone and date format, for global
 * admins. Turning a lock on moves records that differ onto the default, so
 * saving asks first.
 */
export function OrganisationPanel({ open, onStateChange, actionsRef }: PanelProps) {
  const overview = useTeamsOverview(open)
  const admins = useGlobalAdmins(open)
  const updateOrganisation = useUpdateOrganisation()
  const driftCheck = useLocaleDriftCheck()
  const moduleCheck = useModuleDriftCheck()
  const [name, setName] = useState('')
  const [country, setCountry] = useState('ZA')
  const [lockCountry, setLockCountry] = useState(false)
  const [currency, setCurrency] = useState('ZAR')
  const [lockCurrency, setLockCurrency] = useState(false)
  const [timeZone, setTimeZone] = useState('Africa/Johannesburg')
  const [dateFormat, setDateFormat] = useState('dd MMM yyyy')
  const [clientsEnabled, setClientsEnabled] = useState(true)
  const [engagementsEnabled, setEngagementsEnabled] = useState(true)
  const [allowSelfApproval, setAllowSelfApproval] = useState(false)
  const [binDays, setBinDays] = useState(BIN_NEVER)
  const [uploadTypes, setUploadTypes] = useState<string[]>(DEFAULT_UPLOAD_TYPES)
  const [uploadMaxMb, setUploadMaxMb] = useState(DEFAULT_UPLOAD_MAX_MB)
  const [terms, setTerms] = useState<Terms>(DEFAULT_TERMS)
  const [attempted, setAttempted] = useState(false)
  const [page, setPage] = useState<Page>('details')
  // Set while the "this moves N records" confirmation is up.
  const [drift, setDrift] = useState<LocaleDrift | null>(null)
  // Set while the "this hides N records" confirmation is up.
  const [hides, setHides] = useState<ModuleDrift | null>(null)
  const organisation = overview.data?.organisation

  function reset() {
    setName(organisation?.name ?? '')
    setCountry(organisation?.defaultCountryCode ?? 'ZA')
    setLockCountry(organisation?.lockCountry ?? false)
    setCurrency(organisation?.defaultCurrency ?? 'ZAR')
    setLockCurrency(organisation?.lockCurrency ?? false)
    setTimeZone(organisation?.timeZone ?? 'Africa/Johannesburg')
    setDateFormat(organisation?.dateFormat ?? 'dd MMM yyyy')
    setClientsEnabled(organisation?.clientsEnabled ?? true)
    setEngagementsEnabled(organisation?.engagementsEnabled ?? true)
    setAllowSelfApproval(organisation?.allowSelfApproval ?? false)
    setBinDays(organisation?.binRetentionDays ? String(organisation.binRetentionDays) : BIN_NEVER)
    setUploadTypes(organisation?.uploadTypes ?? DEFAULT_UPLOAD_TYPES)
    setUploadMaxMb(organisation?.uploadMaxMb ?? DEFAULT_UPLOAD_MAX_MB)
    setTerms(organisation?.terms ?? DEFAULT_TERMS)
    setAttempted(false)
  }

  useEffect(() => {
    reset()
    setPage('details')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organisation?.id, open])

  const dirty =
    !!organisation &&
    (name !== organisation.name ||
      country !== organisation.defaultCountryCode ||
      lockCountry !== organisation.lockCountry ||
      currency !== organisation.defaultCurrency ||
      lockCurrency !== organisation.lockCurrency ||
      timeZone !== organisation.timeZone ||
      dateFormat !== organisation.dateFormat ||
      clientsEnabled !== organisation.clientsEnabled ||
      engagementsEnabled !== organisation.engagementsEnabled ||
      allowSelfApproval !== organisation.allowSelfApproval ||
      binDays !== (organisation.binRetentionDays ? String(organisation.binRetentionDays) : BIN_NEVER) ||
      uploadMaxMb !== organisation.uploadMaxMb ||
      uploadTypes.length !== organisation.uploadTypes.length ||
      uploadTypes.some((t) => !organisation.uploadTypes.includes(t)) ||
      JSON.stringify(terms) !== JSON.stringify(organisation.terms))

  const nameInvalid = attempted && !name.trim()
  const termsMissing = Object.values(terms).some((v) => !v.trim())
  // One of the four words, in the same field as the rest.
  const termField = (key: keyof Terms, label: string) => (
    <FilterField label={label} required>
      <Input
        value={terms[key]}
        autoComplete={NO_AUTOFILL}
        maxLength={MAX_TERM}
        aria-invalid={(attempted && !terms[key].trim()) || undefined}
        className={cn(FIELD_INPUT, attempted && !terms[key].trim() && FIELD_INVALID_INPUT)}
        onChange={(e) => setTerms((prev) => ({ ...prev, [key]: e.target.value }))}
      />
    </FilterField>
  )
  // A lock being turned on (or kept on with a new default) moves records.
  const moves =
    !!organisation &&
    ((lockCountry && (!organisation.lockCountry || country !== organisation.defaultCountryCode)) ||
      (lockCurrency && (!organisation.lockCurrency || currency !== organisation.defaultCurrency)))
  const clientsGoOff = !!organisation && organisation.clientsEnabled && !clientsEnabled
  const engagementsGoOff = !!organisation && organisation.engagementsEnabled && !engagementsEnabled
  const saving = updateOrganisation.isPending || driftCheck.isPending || moduleCheck.isPending
  useEffect(() => onStateChange(dirty, saving), [dirty, saving, onStateChange])

  // Each confirmation in turn: what gets hidden, then what a lock moves.
  async function save(confirmed: 'none' | 'hides' | 'all' = 'none') {
    setAttempted(true)
    // A blocked save opens the page with the field to fix.
    if (!name.trim() || uploadTypes.length === 0) return setPage('details')
    if (termsMissing) return setPage('records')
    try {
      if ((clientsGoOff || engagementsGoOff) && confirmed === 'none') {
        const found = await moduleCheck.mutateAsync()
        const counted = {
          clients: clientsGoOff ? found.clients : 0,
          engagements: engagementsGoOff ? found.engagements : 0,
        }
        if (counted.clients + counted.engagements > 0) {
          setHides(counted)
          return
        }
      }
      if (moves && confirmed !== 'all') {
        const found = await driftCheck.mutateAsync({ country, currency })
        const counted = { country: lockCountry ? found.country : 0, currency: lockCurrency ? found.currency : 0 }
        if (counted.country + counted.currency > 0) {
          setDrift(counted)
          return
        }
      }
      await updateOrganisation.mutateAsync({
        name: name.trim(),
        defaultCountryCode: country,
        lockCountry,
        defaultCurrency: currency,
        lockCurrency,
        timeZone,
        dateFormat,
        clientsEnabled,
        engagementsEnabled,
        allowSelfApproval,
        binRetentionDays: binDays === BIN_NEVER ? null : Number(binDays),
        uploadTypes,
        uploadMaxMb,
        terms,
      })
      setAttempted(false)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to save the organisation.')
    }
  }

  // The drawer's footer runs these.
  useEffect(() => {
    actionsRef.current = { save: () => void save(), cancel: reset }
  })

  if (overview.isLoading || admins.isLoading) return <PanelSpinner />
  if (!organisation) return <EmptyState title="Could not load the organisation." hint="Check your connection and try again." />

  return (
    <>
      <PanelHeading title="Organisation" hint={PAGES.find((x) => x.page === page)!.hint} />
      {/* Under the heading, so the pages read as parts of Organisation. The
          trail brings its own drawer padding, which the pane already has. */}
      <div className="-mt-1 mb-4 [&>nav]:p-0">
        <PageTrail pages={PAGES} page={page} onPage={setPage} />
      </div>
      <div className="grid grid-cols-2 content-start gap-4 [&_button[role=combobox]]:h-row! [&_input]:h-row!">
        {page === 'details' ? (
          <>
        <FormSection label="Name" />
        <FilterField label="Organisation Name" required className="col-span-2">
          <Input
            value={name}
            autoComplete={NO_AUTOFILL}
            spellCheck={false}
            maxLength={200}
            aria-invalid={nameInvalid || undefined}
            className={cn(FIELD_INPUT, nameInvalid && FIELD_INVALID_INPUT)}
            onChange={(e) => setName(e.target.value)}
          />
        </FilterField>

        <FormSection label="Default Country and Currency" />
        <SelectField label="Default Country" value={country} options={COUNTRY_OPTIONS} onChange={setCountry} contentClassName="max-h-48" />
        <SelectField label="Default Currency" value={currency} options={CURRENCY_OPTIONS} onChange={setCurrency} />
        <ToggleRow
          className="col-span-2"
          leadingIcon={GlobeLock}
          label="Lock Country"
          description="Every country field is fixed to the default: the organisation works in that country alone."
          checked={lockCountry}
          onCheckedChange={setLockCountry}
        />
        <ToggleRow
          className="col-span-2"
          leadingIcon={BanknoteArrowDown}
          label="Lock Currency"
          description="Teams use the default currency alone."
          checked={lockCurrency}
          onCheckedChange={setLockCurrency}
        />

        <FormSection label="Time Zone and Date Format" />
        <SelectField label="Time Zone" value={timeZone} options={TIME_ZONE_OPTIONS} onChange={setTimeZone} contentClassName="max-h-48" />
        <SelectField label="Date Format" value={dateFormat} options={DATE_FORMAT_OPTIONS} onChange={setDateFormat} />
        <p className="col-span-2 text-helper text-muted-foreground">The time zone decides what today is, for expiry dates and what is in force.</p>

        <FormSection label="Approvals" />
        <ToggleRow
          className="col-span-2"
          leadingIcon={UserCheck}
          label="Authors Can Approve Their Own"
          description="Off, a document always needs someone other than its author to approve it."
          checked={allowSelfApproval}
          onCheckedChange={setAllowSelfApproval}
        />

        <FormSection label="Recycle Bin" />
        <SelectField
          label="Delete Removed Files After"
          value={binDays}
          // What is saved stays on offer even if it is not one of the usual choices.
          options={BIN_OPTIONS.some((o) => o.value === binDays) ? BIN_OPTIONS : [...BIN_OPTIONS, { value: binDays, label: `${binDays} Days` }]}
          onChange={setBinDays}
        />
        <p className="col-span-2 text-helper text-muted-foreground">
          How long a removed file can still be restored. After that it is deleted for good. A file on hold or still in its retention period is kept.
        </p>

        <FormSection label="File Uploads" />
        <FilterMultiSelect
          label="File Types Allowed"
          required
          values={uploadTypes}
          onChange={setUploadTypes}
          options={UPLOAD_TYPE_OPTIONS}
          allLabel="Select File Types"
          invalid={attempted && uploadTypes.length === 0}
          keepPlaceholder
        />
        <SelectField
          label="Largest File"
          value={String(uploadMaxMb)}
          // What is saved stays on offer even if it is not one of the usual choices.
          options={(UPLOAD_MAX_MB_CHOICES.includes(uploadMaxMb) ? UPLOAD_MAX_MB_CHOICES : [...UPLOAD_MAX_MB_CHOICES, uploadMaxMb].sort((a, b) => a - b)).map(
            (mb) => ({ value: String(mb), label: `${mb}MB` }),
          )}
          onChange={(v) => setUploadMaxMb(Number(v))}
        />
        {/* What is picked shows as pills, in the list's own order, each with its own cross. */}
        {uploadTypes.length > 0 && (
          <div className="col-span-2">
            <RoleChips
              values={UPLOAD_TYPE_OPTIONS.map((o) => o.value as string).filter((key) => uploadTypes.includes(key))}
              options={UPLOAD_TYPE_OPTIONS}
              onChange={setUploadTypes}
              chipClassName={PILL}
            />
          </div>
        )}
        <p className="col-span-2 text-helper text-muted-foreground">
          {`What anyone may upload, to a client, an engagement or a feature request. ${UPLOAD_MAX_MB_CEILING}MB is the most a file can ever be. Files already stored stay.`}
        </p>

        <FormSection label="Global Admins" />
        <p className="col-span-2 text-helper text-muted-foreground">
          Anyone whose access role grants Access Roles write. Change this in Access Roles.
        </p>
        <div className="col-span-2 flex flex-wrap gap-3">
          {admins.isError && admins.data === undefined ? (
            <span className="text-helper text-muted-foreground">Could not load the global admins.</span>
          ) : (
            (admins.data ?? []).map((a) => (
              <span key={a.personId} className={TAG} title={a.email}>
                {a.name}
              </span>
            ))
          )}
        </div>
          </>
        ) : (
          <>
        <ToggleRow
          className="col-span-2"
          leadingIcon={Building2}
          label="Use Clients"
          description="Off, documents belong to a team alone and nothing asks for a client."
          checked={clientsEnabled}
          onCheckedChange={(v) => {
            setClientsEnabled(v)
            // An engagement always has a client.
            if (!v) setEngagementsEnabled(false)
          }}
        />
        <ToggleRow
          className="col-span-2"
          leadingIcon={BriefcaseBusiness}
          label="Use Engagements"
          description={clientsEnabled ? 'Off, engagements and engagement types are left out everywhere.' : 'Needs clients switched on.'}
          checked={engagementsEnabled}
          disabled={!clientsEnabled}
          onCheckedChange={setEngagementsEnabled}
        />

        {clientsEnabled && (
          <>
            <FormSection label="What They Are Called" />
            <p className="col-span-2 text-helper text-muted-foreground">
              Your own words, used everywhere in place of client and engagement. A law firm might say Matter, a builder Project.
            </p>
            {termField('client', 'One Client')}
            {termField('clients', 'Several Clients')}
            {engagementsEnabled && termField('engagement', 'One Engagement')}
            {engagementsEnabled && termField('engagements', 'Several Engagements')}
          </>
        )}

          </>
        )}
      </div>
      <ConfirmDialog
        open={!!drift}
        onOpenChange={(next) => !next && setDrift(null)}
        title="Lock to the Default"
        message={
          drift
            ? [
                drift.country > 0 &&
                  `${drift.country} ${drift.country === 1 ? 'record has' : 'records have'} a country other than ${countryName(country)} and will be changed to it.`,
                drift.currency > 0 &&
                  `${drift.currency} ${drift.currency === 1 ? 'team uses' : 'teams use'} a currency other than ${currency} and will be changed to it.`,
                'This cannot be undone.',
              ]
                .filter(Boolean)
                .join(' ')
            : ''
        }
        confirmLabel="Lock and Change"
        pending={updateOrganisation.isPending}
        onConfirm={() => {
          setDrift(null)
          void save('all')
        }}
      />
      <ConfirmDialog
        open={!!hides}
        onOpenChange={(next) => !next && setHides(null)}
        title="Switch Off"
        message={
          hides
            ? [
                hides.clients > 0 && `${plural(hides.clients, 'client', 'clients')} will be hidden.`,
                hides.engagements > 0 && `${plural(hides.engagements, 'engagement', 'engagements')} will be hidden.`,
                'Nothing is deleted. Switching back on brings it all back.',
              ]
                .filter(Boolean)
                .join(' ')
            : ''
        }
        confirmLabel="Switch Off"
        pending={updateOrganisation.isPending}
        onConfirm={() => {
          setHides(null)
          void save('hides')
        }}
      />
    </>
  )
}
