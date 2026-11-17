import { useId, useState } from 'react'
import type { PendingDocument } from '@/components/shared/documents-field'
import { notifyError } from '@/lib/notify'
import { Building2, CirclePlus, Paperclip, Scale, ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { AddCardSlot, ClientCardSkeleton } from '@/components/shared/card-skeletons'
import { Input } from '@/components/ui/input'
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
import { COUNTRIES, INDUSTRIES } from '@/lib/constants'
import { EMAIL_RE } from '@/lib/email'
import { PANEL_BUTTON_PRIMARY } from '@/lib/ui-classes'
import { useClientEntities, useCreateClient, useSaveClientEntity, useUpdateClient, useUploadClientDocument } from '@/hooks/use-clients'
import { EntityList } from '@/components/legal-entities/entity-list'
import { usePermissions } from '@/hooks/use-permissions'
import { useOrgLocale } from '@/hooks/use-org-locale'
import { ClientDocuments } from '@/components/clients/client-documents'
import { ApprovalRulesEditor } from '@/components/approval/approval-rules-editor'
import type { Client } from '@/types/entities'
import { tr } from '@/lib/terms'

// Registration details live on the client's legal entities, listed under the
// form, not on the client itself.

interface ClientForm {
  clientName: string
  shortName: string
  industry: string
  countryCode: string
  primaryContactName: string
  primaryContactEmail: string
}

function formOf(client?: Client): ClientForm {
  return {
    clientName: client?.clientName ?? '',
    shortName: client?.shortName ?? '',
    industry: client?.industry ?? '',
    countryCode: client?.countryCode ?? '',
    primaryContactName: client?.primaryContactName ?? '',
    primaryContactEmail: client?.primaryContactEmail ?? '',
  }
}

// The drawer's sections, down its left.
const SECTIONS = [
  { key: 'details', label: 'Client Details', icon: Building2, hint: 'Who the client is and who to talk to there.' },
  { key: 'entities', label: 'Legal Entities', icon: Scale, hint: 'The companies of its group that a contract can name.' },
  { key: 'attachments', label: 'Attachments', icon: Paperclip, hint: 'The files that belong to this client.' },
  { key: 'approval', label: 'Approval Rules', icon: ShieldCheck, hint: 'Which approver group each document category goes to for this client.' },
] as const
type SectionKey = (typeof SECTIONS)[number]['key']

const INDUSTRY_OPTIONS = INDUSTRIES.map((i) => ({ value: i, label: i }))
const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ value: c.code, label: c.name, flagCode: c.code }))

// Create without `client`, edit with it. Resets on every open rather than
// keying by client id, so the close animation isn't cut short by an unmount.
export function ClientDialog({
  open,
  onOpenChange,
  client,
  readOnly: readOnlyProp = false,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  client?: Client
  /** Gets the new client's id, so a caller can fill the picker it opened this from. */
  onCreated?: (clientId: string) => void
  /** Same fields, dimmed and made `inert` so they can't be tabbed into. */
  readOnly?: boolean
}) {
  const createClient = useCreateClient()
  const updateClient = useUpdateClient()
  const uploadDocument = useUploadClientDocument()
  const { can } = usePermissions()
  // A new client starts on the organisation's country; locked, it can have no other.
  const locale = useOrgLocale()
  // An archived client has to be restored before it can change.
  const readOnly = readOnlyProp || !!client?.isArchived || !can('Clients', 'write')
  const [form, setForm] = useState<ClientForm>(() => formOf())
  // Set on the first blocked save, so empty required fields flag inline.
  const [attempted, setAttempted] = useState(false)
  const saving = createClient.isPending || updateClient.isPending
  const formId = useId()
  // Files picked before the client exists. They upload once the save returns an id.
  const [pendingDocuments, setPendingDocuments] = useState<PendingDocument[]>([])

  const [page, setPage] = useState<SectionKey>('details')
  const shown = SECTIONS.find((s) => s.key === page)!
  // What the drawer holds, and what it held as it opened, to tell whether
  // anything has changed.
  const current = [form, pendingDocuments.map((p) => p.file.name)]
  const [initial, setInitial] = useState('')
  const dirty = JSON.stringify(current) !== initial

  useResetOnOpen(open, () => {
    const start = formOf(client)
    const opened = { ...start, countryCode: locale.lockCountry || !client ? locale.defaultCountryCode : start.countryCode }
    setForm(opened)
    setInitial(JSON.stringify([opened, []]))
    setPendingDocuments([])
    setAttempted(false)
    setPage('details')
  })

  function patch(fields: Partial<ClientForm>) {
    setForm((prev) => ({ ...prev, ...fields }))
  }

  const nameInvalid = attempted && !form.clientName.trim()
  const industryInvalid = attempted && !form.industry
  const countryInvalid = attempted && !form.countryCode
  // Optional, but a typed address has to be one.
  const emailTyped = form.primaryContactEmail.trim()
  const emailInvalid = attempted && !!emailTyped && !EMAIL_RE.test(emailTyped)

  // A failed upload doesn't undo the save. The client is real either way and
  // the file can be attached again.
  async function attachPending(id: string) {
    if (pendingDocuments.length === 0) return
    try {
      await Promise.all(pendingDocuments.map(({ file, metadata }) => uploadDocument.mutateAsync({ clientId: id, file, metadata })))
      setPendingDocuments([])
    } catch {
      // useUploadClientDocument already toasts the reason.
    }
  }

  async function onSave() {
    setAttempted(true)
    // Shown inline, on the section with the field to fix.
    if (!form.clientName.trim() || !form.industry || !form.countryCode || (!!emailTyped && !EMAIL_RE.test(emailTyped))) return setPage('details')
    // Mirrors the server's isDisplayName: free-form, but not just punctuation.
    if (!/[\p{L}\p{N}]/u.test(form.clientName.trim())) {
      setPage('details')
      notifyError(tr('Client name must contain at least one letter or number.'))
      return
    }
    const input = {
      clientName: form.clientName.trim(),
      shortName: form.shortName.trim(),
      industry: form.industry,
      countryCode: form.countryCode,
      primaryContactName: form.primaryContactName.trim(),
      primaryContactEmail: emailTyped.toLowerCase(),
    }

    try {
      if (client) {
        await updateClient.mutateAsync({ id: client.id, input })
      } else {
        const created = await createClient.mutateAsync(input)
        // By id, not a name lookup, which gets clients with similar names wrong.
        if (created.id) {
          await attachPending(created.id)
          onCreated?.(created.id)
        }
      }
      onOpenChange(false)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : tr(`Unable to ${client ? 'update' : 'create'} the client.`))
    }
  }

  return (
    <AppSheet
      // Escape or a backdrop click asks before dropping unsaved edits.
      unsavedValue={current}
      open={open}
      onOpenChange={onOpenChange}
      title={tr(readOnly ? 'Client Details' : client ? 'Edit Client' : 'Create Client')}
      subtitle={
        client?.isArchived
          ? tr('This client is archived. Restore it from its card to change it.')
          : tr('Who the client is, the industry they trade in, and who to talk to there.')
      }
      // Wide, for the section menu down the left.
      width={820}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          {readOnly || (client && !dirty) ? (
            // Keyed apart, or Done would be reused as Cancel and fade from blue.
            <Button key="done" type="button" className={BUTTON_SAVE} onClick={() => onOpenChange(false)}>
              Done
            </Button>
          ) : (
            <>
              <Button key="cancel" type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button key="save" type="submit" form={formId} className={BUTTON_SAVE} disabled={saving}>
                {saving ? <Spinner /> : client ? 'Save Changes' : tr('Save Client')}
              </Button>
            </>
          )}
        </SheetFooter>
      }
    >
      {/* A real form so Enter submits. The footer's Save sits outside it and
          joins through the form attribute. */}
      <div className="flex min-h-0 flex-1">
      <SectionMenu label={tr('Client sections')} sections={SECTIONS} section={page} onSection={setPage} />
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault()
          void onSave()
        }}
        // The 38px button rule stops at the attachments block, whose drop zone
        // and row icons keep their own sizes.
        className="scrollbar-slim grid min-h-0 min-w-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 py-5 [&_button:not([data-documents]_button)]:h-row! [&_input]:h-row!"
      >
        <div className="col-span-2 -mb-4">
          <PanelHeading title={shown.label} hint={shown.hint} />
        </div>
        {/* Only the fields go read-only, so the files can still be downloaded. */}
        <div
          inert={readOnly || undefined}
          className={cn('col-span-2 grid grid-cols-2 gap-4', readOnly && 'opacity-60', page !== 'details' && 'hidden')}
        >
        <FormSection label={tr('Client Details')} />
        <FilterField label={tr('Client Name')} required className="col-span-2">
          <div className="relative">
            <Input
              value={form.clientName}
              placeholder={tr('Client Name')}
              autoComplete={NO_AUTOFILL}
              spellCheck={false}
              maxLength={120}
              aria-invalid={nameInvalid || undefined}
              className={cn(FIELD_INPUT, 'pr-9', nameInvalid && FIELD_INVALID_INPUT)}
              onChange={(e) => patch({ clientName: e.target.value })}
            />
          </div>
        </FilterField>
        <FilterField label="Short Name">
          <Input
            value={form.shortName}
            placeholder="Example: MB"
            autoComplete={NO_AUTOFILL}
            spellCheck={false}
            maxLength={50}
            className={FIELD_INPUT}
            onChange={(e) => patch({ shortName: e.target.value })}
          />
        </FilterField>
        <SelectField label="Industry" required placeholder="Select Industry" value={form.industry} invalid={industryInvalid} options={INDUSTRY_OPTIONS} onChange={(v) => patch({ industry: v })} />
        <SelectField label="Head Office" required placeholder="Select Country" value={form.countryCode} invalid={countryInvalid} disabled={locale.lockCountry} options={COUNTRY_OPTIONS} onChange={(v) => patch({ countryCode: v })} contentClassName="max-h-48" />
        <div />

        <FormSection label="Contact Name and Email" />
        <FilterField label="Contact Name">
          <Input
            value={form.primaryContactName}
            placeholder="Contact Name"
            autoComplete={NO_AUTOFILL}
            spellCheck={false}
            maxLength={200}
            className={FIELD_INPUT}
            onChange={(e) => patch({ primaryContactName: e.target.value })}
          />
        </FilterField>
        <FilterField label="Contact Email">
          <Input
            type="email"
            value={form.primaryContactEmail}
            placeholder="name@company.com"
            autoComplete={NO_AUTOFILL}
            spellCheck={false}
            maxLength={200}
            aria-invalid={emailInvalid || undefined}
            className={cn(FIELD_INPUT, emailInvalid && FIELD_INVALID_INPUT)}
            onChange={(e) => patch({ primaryContactEmail: e.target.value })}
          />
        </FilterField>
        </div>

        {/* Saved on their own, like the files, so they sit outside the
            read-only wrapper. */}
        {page === 'entities' &&
          (client ? (
            <ClientEntities clientId={client.id} clientName={client.clientName} readOnly={readOnly} />
          ) : (
            <p className="col-span-2 text-helper text-muted-foreground">
              {tr("Its default legal entity is created from the client name. Add the group's other companies once it is saved.")}
            </p>
          ))}
        {/* Saved on their own, a rule at a time. */}
        {page === 'approval' &&
          (client ? (
            <div className="col-span-2">
              <ApprovalRulesEditor scope="client" id={client.id} open={open} />
            </div>
          ) : (
            <p className="col-span-2 text-helper text-muted-foreground">{tr('Approval rules can be set once the client is saved.')}</p>
          ))}
        {page === 'attachments' && (
          <ClientDocuments
            clientId={client?.id ?? null}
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

/** The client's legal entities, read and saved on their own. */
function ClientEntities({ clientId, clientName, readOnly }: { clientId: string; clientName: string; readOnly: boolean }) {
  const entities = useClientEntities(clientId)
  const save = useSaveClientEntity()
  return (
    <EntityList
      entities={entities.data ?? []}
      loading={entities.isLoading}
      failed={entities.isError && entities.data === undefined}
      owner={clientName}
      readOnly={readOnly}
      onSave={(input) => save.mutateAsync({ clientId, input })}
      saving={save.isPending}
    />
  )
}

export function CreateClientDialog({
  asCard = false,
  disabled = false,
}: {
  asCard?: boolean
  /** Greys the toolbar button while the same button shows in the centred prompt. */
  disabled?: boolean
}) {
  // Each instance keeps its own open state, which is simpler than lifting it
  // into the route for the two triggers.
  const [open, setOpen] = useState(false)
  const { can } = usePermissions()
  if (!can('Clients', 'write')) return null

  return (
    <>
      {asCard ? (
        <AddCardSlot label={tr('New client')} onClick={() => setOpen(true)} render={() => <ClientCardSkeleton />} />
      ) : (
        <Button size="sm" className={PANEL_BUTTON_PRIMARY} disabled={disabled} onClick={() => setOpen(true)}>
          <CirclePlus size={14} />
          {tr('New Client')}
        </Button>
      )}
      <ClientDialog open={open} onOpenChange={setOpen} />
    </>
  )
}
