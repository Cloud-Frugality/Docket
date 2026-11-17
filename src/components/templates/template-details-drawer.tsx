import { useId, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { Braces, FileText } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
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
  ReadOnlyValue,
  SelectField,
  useResetOnOpen,
} from '@/components/shared/dialog-form'
import { DropZone } from '@/components/shared/documents-field'
import { FilterField } from '@/components/shared/filter-drawer'
import { EmptyState } from '@/components/shared/empty-state'
import { SectionMenu } from '@/components/shared/section-menu'
import { PanelHeading } from '@/components/settings/panel-heading'
import { ToggleRow } from '@/components/shared/toggle-row'
import { useCreateTemplate, useDocumentCategories, useReplaceTemplateFile, useUpdateTemplateDetails } from '@/hooks/use-templates'
import { useEngagementTypes } from '@/hooks/use-teams'
import { useOrgModules } from '@/hooks/use-org-locale'
import { ALL_TEAMS, useCurrentTeam } from '@/context/team-context'
import { readTemplateFile, uploadTemplateFile, type TemplateScope, type TemplateSummary, type WordReading } from '@/lib/api/templates'
import { TEMPLATE_FIELD_TYPE_LABELS } from '@/lib/constants'
import { isOffered } from '@/lib/list-links'
import { TAG } from '@/lib/ui-classes'
import { tr } from '@/lib/terms'

const ANY_TYPE = 'any'
const NO_CATEGORY = 'none'
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const SECTIONS = [
  { key: 'details', label: 'Template Details', icon: FileText, hint: 'What it is for, who owns it, and its Word file.' },
  { key: 'fields', label: 'Fields', icon: Braces, hint: 'What was found in the Word file.' },
] as const
type Page = (typeof SECTIONS)[number]['key']

interface DetailsForm {
  name: string
  description: string
  scope: TemplateScope
  teamId: string
  categoryId: string
  typeId: string
  requiresClient: boolean
  requiresEngagement: boolean
}

/** A Word file uploaded on this opening, and what the server read from it. */
interface Upload {
  path: string
  fileName: string
  reading: WordReading
}

// "client_name" reads as "Client Name".
const labelOf = (key: string) => key.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')

/**
 * A template's details and its Word file. The file is read as soon as it's
 * picked, and the Fields section shows the fields and sections found in it. A
 * new template needs its file; the scope is picked when creating and fixed
 * after.
 */
export function TemplateDetailsDrawer({
  open,
  onOpenChange,
  template,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Absent when creating. */
  template?: TemplateSummary
  /** The new template's id, so the caller can open it in the editor. */
  onCreated?: (id: string) => void
}) {
  const createTemplate = useCreateTemplate()
  const updateDetails = useUpdateTemplateDetails()
  const replaceFile = useReplaceTemplateFile()
  const categories = useDocumentCategories(open)
  const modules = useOrgModules()
  const types = useEngagementTypes(open)
  const loading = categories.isLoading || types.isLoading
  const { teams, isGlobalAdmin, currentTeamId } = useCurrentTeam()
  // The teams a new team template may belong to: the ones the caller runs
  // (all of them for a global admin).
  const teamOptions = teams
    .filter((t) => isGlobalAdmin || t.myRole === 'team_admin')
    .map((t) => ({ value: t.id, label: t.name }))
  const scopeOptions = [
    ...(isGlobalAdmin ? [{ value: 'organisation', label: 'Organisation (every team)' }] : []),
    ...(teamOptions.length > 0 ? [{ value: 'team', label: 'One Team' }] : []),
  ]
  const [form, setForm] = useState<DetailsForm>(() => blank())
  const [attempted, setAttempted] = useState(false)
  const [upload, setUpload] = useState<Upload | null>(null)
  const [reading, setReading] = useState(false)
  const [page, setPage] = useState<Page>('details')
  const formId = useId()
  const saving = createTemplate.isPending || updateDetails.isPending || replaceFile.isPending

  function blank(): DetailsForm {
    const defaultTeam =
      currentTeamId && currentTeamId !== ALL_TEAMS && teamOptions.some((o) => o.value === currentTeamId)
        ? currentTeamId
        : (teamOptions[0]?.value ?? '')
    return {
      name: '',
      description: '',
      scope: isGlobalAdmin && teamOptions.length === 0 ? 'organisation' : 'team',
      teamId: defaultTeam,
      categoryId: '',
      typeId: ANY_TYPE,
      requiresClient: false,
      requiresEngagement: false,
    }
  }

  useResetOnOpen(open, () => {
    setForm(
      template
        ? {
            name: template.name,
            description: template.description,
            scope: template.scope,
            teamId: template.teamId ?? '',
            categoryId: template.documentCategoryId ?? '',
            typeId: template.engagementTypeId ?? ANY_TYPE,
            requiresClient: template.requiresClient,
            requiresEngagement: template.requiresEngagement,
          }
        : blank(),
    )
    setAttempted(false)
    setUpload(null)
    setPage('details')
  })

  function patch(fields: Partial<DetailsForm>) {
    setForm((prev) => ({ ...prev, ...fields }))
  }

  async function pickFile(file: File | undefined) {
    if (!file) return
    if (!/\.docx$/i.test(file.name)) {
      notifyError('Pick a Word document (.docx).')
      return
    }
    setReading(true)
    try {
      const path = await uploadTemplateFile(file)
      setUpload({ path, fileName: file.name, reading: await readTemplateFile(path) })
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to read that file.')
    } finally {
      setReading(false)
    }
  }

  const nameInvalid = attempted && !form.name.trim()
  const teamInvalid = attempted && form.scope === 'team' && !form.teamId
  const fileMissing = attempted && !template && !upload
  const detailsBlocked = !form.name.trim() || (form.scope === 'team' && !form.teamId) || (!template && !upload)
  const problems = upload?.reading.problems ?? []
  // The categories offered for this engagement type and this team's business
  // unit (an organisation template isn't held to one), plus the template's own.
  const teamId = template ? template.teamId : form.scope === 'team' ? form.teamId : null
  const unitId = teams.find((t) => t.id === teamId)?.businessUnitId ?? null
  const categoryOptions = [
    { value: NO_CATEGORY, label: 'No Category' },
    ...(categories.data ?? [])
      .filter(
        (c) =>
          c.id === template?.documentCategoryId ||
          (c.isActive &&
            (form.typeId === ANY_TYPE || isOffered(c.engagementTypeIds, form.typeId)) &&
            (teamId === null || isOffered(c.businessUnitIds, unitId))),
      )
      .map((c) => ({ value: c.id, label: c.name })),
  ]
  const typeOptions = [
    { value: ANY_TYPE, label: tr('Any Engagement Type') },
    ...(types.data ?? [])
      .filter((t) => t.isActive || t.id === template?.engagementTypeId)
      .map((t) => ({ value: t.id, label: t.name })),
  ]

  async function onSave() {
    setAttempted(true)
    // A blocked save opens the section with the field to fix.
    if (detailsBlocked) {
      setPage('details')
      return
    }
    if (problems.length) {
      setPage('fields')
      return
    }
    const details = {
      name: form.name.trim(),
      description: form.description.trim(),
      documentCategoryId: form.categoryId && form.categoryId !== NO_CATEGORY ? form.categoryId : null,
      engagementTypeId: form.typeId === ANY_TYPE ? null : form.typeId,
      requiresClient: form.requiresClient || form.requiresEngagement,
      requiresEngagement: form.requiresEngagement,
    }
    try {
      if (template) {
        await updateDetails.mutateAsync({ templateId: template.id, input: details })
        if (upload) await replaceFile.mutateAsync({ templateId: template.id, path: upload.path, fileName: upload.fileName })
      } else if (upload) {
        const created = await createTemplate.mutateAsync({
          ...details,
          scope: form.scope,
          teamId: form.scope === 'team' ? form.teamId : null,
          sourcePath: upload.path,
          sourceFileName: upload.fileName,
        })
        onCreated?.(created.id)
      }
      onOpenChange(false)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : `Unable to ${template ? 'save' : 'create'} the template.`)
    }
  }

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      unsavedValue={{ form, file: upload?.path ?? null }}
      // Held on a spinner until the lists the fields read from are in.
      loading={loading}
      title={template ? 'Template Details' : 'New Template'}
      subtitle="What the template is for, who owns it, and the Word file it's made from."
      width={820}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} className={BUTTON_SAVE} disabled={saving || reading}>
            {saving ? <Spinner /> : template ? 'Save Changes' : 'Create Template'}
          </Button>
        </SheetFooter>
      }
    >
      <div className="flex min-h-0 flex-1">
      <SectionMenu label="Template sections" sections={SECTIONS} section={page} onSection={setPage} />
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault()
          void onSave()
        }}
        className="scrollbar-slim grid min-w-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 py-5 [&_button[role=combobox]]:h-row! [&_input]:h-row!"
      >
        {/* The heading brings its own gap, so the grid's is taken back. */}
        <div className="col-span-2 -mb-4">
          <PanelHeading title={SECTIONS.find((s) => s.key === page)!.label} hint={SECTIONS.find((s) => s.key === page)!.hint} />
        </div>
        {page === 'details' ? (
          <>
            <FormSection label="Name, Owner and Description" />
            <FilterField label="Template Name" required className="col-span-2">
              <Input
                value={form.name}
                placeholder="Example: Statement of Work"
                autoComplete={NO_AUTOFILL}
                spellCheck={false}
                maxLength={200}
                aria-invalid={nameInvalid || undefined}
                className={cn(FIELD_INPUT, nameInvalid && FIELD_INVALID_INPUT)}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </FilterField>
            {template ? (
              <FilterField label="Owner" className="col-span-2">
                <ReadOnlyValue>{template.scope === 'organisation' ? 'Organisation (every team)' : template.teamName}</ReadOnlyValue>
              </FilterField>
            ) : (
              <>
                <SelectField
                  label="Scope"
                  required
                  value={form.scope}
                  options={scopeOptions}
                  onChange={(v) => patch({ scope: v as TemplateScope })}
                />
                {form.scope === 'team' ? (
                  <SelectField
                    label="Team"
                    required
                    placeholder="Select Team"
                    value={form.teamId}
                    invalid={teamInvalid}
                    options={teamOptions}
                    onChange={(v) => patch({ teamId: v })}
                  />
                ) : (
                  <div />
                )}
              </>
            )}
            <FilterField label="Description" className="col-span-2">
              <Textarea
                value={form.description}
                rows={2}
                placeholder="When to use this template"
                maxLength={1000}
                className={cn(FIELD_INPUT, 'min-h-[76px]')}
                onChange={(e) => patch({ description: e.target.value })}
              />
            </FilterField>

            <FormSection label={tr(modules.engagements ? 'Category and Engagement Type' : 'Category')} />
            <SelectField
              label="Document Category"
              value={form.categoryId || NO_CATEGORY}
              options={categoryOptions}
              onChange={(v) => patch({ categoryId: v })}
            />
            {modules.engagements ? (
              <SelectField label={tr('Engagement Type')} value={form.typeId} options={typeOptions} onChange={(v) => patch({ typeId: v })} />
            ) : (
              <div />
            )}

            {modules.clients && <FormSection label={tr(modules.engagements ? 'Client and Engagement' : 'Client')} />}
            {modules.clients && <ToggleRow
              className="col-span-2"
              label={tr('Needs a Client')}
              description={tr('A document made from it is filed against a client.')}
              checked={form.requiresClient || form.requiresEngagement}
              disabled={form.requiresEngagement}
              onCheckedChange={(v) => patch({ requiresClient: v })}
            />}
            {modules.engagements && <ToggleRow
              className="col-span-2"
              label={tr('Needs an Engagement')}
              description={tr("Filed against one of that client's engagements, as a SOW is.")}
              checked={form.requiresEngagement}
              onCheckedChange={(v) => patch({ requiresEngagement: v, requiresClient: v || form.requiresClient })}
            />}

            <FormSection label="Word File" />
            <div className="col-span-2 flex flex-col gap-2">
              {(upload || template?.sourceFileName) && (
                <span className="flex items-center gap-2 text-body text-foreground">
                  <FileText size={16} strokeWidth={1.5} className="shrink-0 text-primary" />
                  <span className="min-w-0 truncate">{upload?.fileName ?? template?.sourceFileName}</span>
                </span>
              )}
              <DropZone
                title={upload || template?.fromWord ? 'Replace the Word File' : 'Add the Word File'}
                hint="A .docx with placeholders such as {Client_Name} or {Start_Date-DateControl}. Up to 20 MB."
                accept={`.docx,${DOCX}`}
                busy={reading}
                onFiles={(files) => void pickFile(files?.[0])}
              />
              {fileMissing && <p className="text-helper text-error">Add the Word file.</p>}
            </div>
          </>
        ) : upload ? (
          <FileFields reading={upload.reading} />
        ) : (
          <div className="col-span-2">
            <EmptyState
              title="No file read yet"
              hint={template ? 'Replace the Word file to see what the new one holds.' : 'Add the Word file to see its fields and sections.'}
            />
          </div>
        )}
      </form>
      </div>
    </AppSheet>
  )
}

// What the file holds: problems first, then the fields people fill, the ones
// the app fills, and the sections.
function FileFields({ reading }: { reading: WordReading }) {
  return (
    <>
      {reading.problems.length > 0 && (
        <>
          <FormSection label="Problems to Fix in Word" />
          <ul className="col-span-2 flex flex-col gap-1.5">
            {reading.problems.map((p) => (
              <li key={p} className="text-body text-error">
                {p}
              </li>
            ))}
          </ul>
        </>
      )}

      <FormSection label="Fields People Fill In" />
      {reading.fields.length === 0 ? (
        <p className="col-span-2 text-helper text-muted-foreground">No placeholders need filling in.</p>
      ) : (
        <div className="col-span-2 flex flex-col divide-y divide-border rounded-card border border-border">
          {reading.fields.map((f) => (
            <div key={f.key} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-label text-foreground">{f.label}</span>
                {f.options.length > 0 && <span className="block truncate text-helper text-muted-foreground">{f.options.join(', ')}</span>}
              </span>
              <span className="shrink-0 text-helper text-muted-foreground">{f.required ? 'Required' : 'Optional'}</span>
              <span className={TAG}>{TEMPLATE_FIELD_TYPE_LABELS[f.type]}</span>
            </div>
          ))}
        </div>
      )}

      {reading.builtins.length > 0 && (
        <>
          <FormSection label="Filled In Automatically" />
          <div className="col-span-2 flex flex-wrap gap-3">
            {reading.builtins.map((key) => (
              <span key={key} className={TAG}>
                {labelOf(key)}
              </span>
            ))}
          </div>
        </>
      )}

      <FormSection label="Sections" />
      <div className="col-span-2 flex flex-wrap gap-3">
        {reading.sections.map((s) => (
          <span key={s.key} className={TAG}>
            {s.title}
          </span>
        ))}
      </div>
      {reading.fields.some((f) => f.type === 'table') && (
        <p className="col-span-2 text-helper text-muted-foreground">Set each table's columns in the template editor before publishing.</p>
      )}
    </>
  )
}
