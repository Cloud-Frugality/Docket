import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { CirclePlus, Eye, History, TextCursorInput, Settings2, Upload } from 'lucide-react'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { PanelBreadcrumb } from '@/components/shared/panel-breadcrumb'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { StatusDot } from '@/components/shared/status-dot'
import { SectionCard } from '@/components/templates/section-card'
import { SectionSettingsDrawer } from '@/components/templates/section-settings-drawer'
import { FieldsPanel } from '@/components/templates/fields-panel'
import { FieldDrawer } from '@/components/templates/field-drawer'
import { PublishDrawer } from '@/components/templates/publish-drawer'
import { TemplateDetailsDrawer } from '@/components/templates/template-details-drawer'
import { VersionsDrawer } from '@/components/templates/versions-drawer'
import { useSaveTemplateDraft, useTemplate } from '@/hooks/use-templates'
import { usePermissions } from '@/hooks/use-permissions'
import { extractPlaceholders, isBuiltinPlaceholder, previewFields, type FieldView } from '@/lib/template-fields'
import { TEMPLATE_STATUS_LABELS } from '@/lib/constants'
import { PANEL_BUTTON, PANEL_BUTTON_PRIMARY, PANEL_PADDING } from '@/lib/ui-classes'
import type { SaveDraftInput, TemplateSection } from '@/lib/api/templates'

// The Markdown renderer arrives with the Preview tab, not with the page.
const TemplatePreview = lazy(() => import('@/components/templates/template-preview'))

type FieldEdits = SaveDraftInput['fieldEdits']

/**
 * The template editor, a full page rather than a drawer: sections on the left,
 * the fields their placeholders imply on the right, and a Preview tab. Changes
 * are held here until Save Draft; the published version stays in use until
 * Publish freezes the next one.
 */
export default function TemplateEditorRoute() {
  const navigate = useNavigate()
  const { templateId = '' } = useParams<{ templateId: string }>()
  const query = useTemplate(templateId)
  const save = useSaveTemplateDraft()
  const { can } = usePermissions()

  const [sections, setSections] = useState<TemplateSection[]>([])
  const [edits, setEdits] = useState<FieldEdits>({})
  const [deleteKeys, setDeleteKeys] = useState<string[]>([])
  // The live fields' order once the author moves one; null leaves it to the saved order.
  const [fieldOrder, setFieldOrder] = useState<string[] | null>(null)
  const [seededFrom, setSeededFrom] = useState<string | null>(null)
  const [tab, setTab] = useState<'edit' | 'preview'>('edit')
  const [settingsFor, setSettingsFor] = useState<string | null>(null)
  const [deletingSection, setDeletingSection] = useState<TemplateSection | null>(null)
  const [openField, setOpenField] = useState<FieldView | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [versionsOpen, setVersionsOpen] = useState(false)

  const data = query.data
  const savedSections = data?.sections
  // Seed the draft from the server once per load, and again after a save
  // brings back what was just written. A refetch while editing leaves the
  // edit alone.
  const serverSnapshot = savedSections ? JSON.stringify(savedSections) : null
  const dirty =
    (serverSnapshot !== null && JSON.stringify(sections) !== serverSnapshot) ||
    Object.keys(edits).length > 0 ||
    deleteKeys.length > 0 ||
    fieldOrder !== null
  if (serverSnapshot !== null && serverSnapshot !== seededFrom && !dirty) {
    setSeededFrom(serverSnapshot)
    setSections(savedSections!)
  }

  // Leaving with unsaved work asks first, as a drawer does.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const fields = useMemo(
    () => previewFields(data?.fields ?? [], sections, edits, deleteKeys, fieldOrder ?? []),
    [data?.fields, sections, edits, deleteKeys, fieldOrder],
  )
  const builtinsUsed = useMemo(() => extractPlaceholders(sections).filter(isBuiltinPlaceholder), [sections])

  if (query.isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    )
  }
  if (!data) {
    return (
      <EmptyState
        title={query.isError ? 'Could not load the template.' : 'Template not found.'}
        hint="It may have been deleted, or belong to a team you are not in."
        action={
          <Button variant="outline" className="text-body font-normal" onClick={() => navigate('/templates')}>
            All Templates
          </Button>
        }
      />
    )
  }

  const template = data.template
  const readOnly = !template.canEdit || !can('Templates', 'write') || template.status === 'archived'
  const tone = template.status === 'published' ? 'success' : template.status === 'draft' ? 'info' : 'neutral'

  function patchSection(key: string, patch: Partial<TemplateSection>) {
    setSections((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)))
  }

  function moveSection(index: number, direction: -1 | 1) {
    setSections((prev) => {
      const next = [...prev]
      const [moved] = next.splice(index, 1)
      next.splice(index + direction, 0, moved)
      return next
    })
  }

  function addSection() {
    const taken = new Set(sections.map((s) => s.key))
    let n = sections.length + 1
    while (taken.has(`section_${n}`)) n += 1
    setSections((prev) => [
      ...prev,
      { key: `section_${n}`, title: `Section ${n}`, body: '', edit_mode: 'open', default_included: true, include_if: null },
    ])
  }

  async function saveDraft(): Promise<boolean> {
    try {
      await save.mutateAsync({
        templateId,
        input: { sections, fieldEdits: edits, deleteFieldKeys: deleteKeys, ...(fieldOrder ? { fieldOrder } : {}) },
      })
      setEdits({})
      setDeleteKeys([])
      setFieldOrder(null)
      return true
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to save the draft.')
      return false
    }
  }

  // Publishing works on what is saved, so unsaved work is saved first.
  async function startPublish() {
    if (dirty && !(await saveDraft())) return
    setPublishOpen(true)
  }

  function moveField(key: string, direction: -1 | 1) {
    const keys = fields.filter((f) => !f.is_orphaned).map((f) => f.key)
    const at = keys.indexOf(key)
    if (at < 0 || at + direction < 0 || at + direction >= keys.length) return
    ;[keys[at], keys[at + direction]] = [keys[at + direction], keys[at]]
    setFieldOrder(keys)
  }

  const settingsSection = sections.find((s) => s.key === settingsFor) ?? null

  return (
    <div className="-m-6 flex h-svh flex-col">
      <header className={cn('flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-border', PANEL_PADDING, 'pb-6')}>
        <PanelBreadcrumb
          crumbs={[{ label: 'All Templates', onClick: () => navigate('/templates') }, { label: template.name }]}
          variant="back"
        />
        <span className="flex items-center gap-3 text-helper text-muted-foreground">
          <StatusDot tone={tone} label={TEMPLATE_STATUS_LABELS[template.status]} />
          <span>{template.currentVersion > 0 ? `Version ${template.currentVersion}` : 'Never published'}</span>
          {(dirty || (template.currentVersion > 0 && template.hasUnpublishedChanges)) && (
            <span className="text-warning">{dirty ? 'Unsaved changes' : 'Unpublished changes'}</span>
          )}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => setTab(tab === 'edit' ? 'preview' : 'edit')}>
            {tab === 'edit' ? <Eye size={14} /> : <TextCursorInput size={14} />}
            {tab === 'edit' ? 'Preview' : 'Edit'}
          </Button>
          {/* Readable by anyone who can open the template. */}
          {template.currentVersion > 0 && (
            <Button variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => setVersionsOpen(true)}>
              <History size={14} />
              Versions
            </Button>
          )}
          {!readOnly && (
            <>
              <Button variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => setDetailsOpen(true)}>
                <Settings2 size={14} />
                Details
              </Button>
              <Button variant="ghost" size="sm" className={PANEL_BUTTON} disabled={!dirty || save.isPending} onClick={() => void saveDraft()}>
                {save.isPending ? <Spinner /> : 'Save Draft'}
              </Button>
              <Button size="sm" className={PANEL_BUTTON_PRIMARY} disabled={save.isPending} onClick={() => void startPublish()}>
                <Upload size={14} />
                Publish
              </Button>
            </>
          )}
        </span>
      </header>

      {tab === 'preview' ? (
        <div className={cn('scrollbar-slim min-h-0 flex-1 overflow-y-auto', PANEL_PADDING)}>
          <Suspense
            fallback={
              <div className="flex items-center justify-center py-16">
                <Spinner />
              </div>
            }
          >
            <TemplatePreview sections={sections} fields={fields} />
          </Suspense>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className={cn('scrollbar-slim flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto', PANEL_PADDING)}>
            {readOnly && (
              <p className="text-helper text-muted-foreground">
                {template.status === 'archived'
                  ? 'This template is archived. Restore it from its card to change it.'
                  : template.scope === 'organisation'
                    ? 'An organisation template. Only a global admin can change it.'
                    : `Only a team admin of ${template.teamName} can change this template.`}
              </p>
            )}
            {sections.map((s, i) => (
              <SectionCard
                key={s.key}
                section={s}
                index={i}
                count={sections.length}
                fields={fields}
                readOnly={readOnly}
                textLocked={template.fromWord}
                onChange={(patch) => patchSection(s.key, patch)}
                onMove={(direction) => moveSection(i, direction)}
                onSettings={() => setSettingsFor(s.key)}
                onDelete={() => setDeletingSection(s)}
              />
            ))}
            {!readOnly && !template.fromWord && (
              <div>
                <Button variant="ghost" size="sm" className={PANEL_BUTTON} onClick={addSection}>
                  <CirclePlus size={14} />
                  Add Section
                </Button>
              </div>
            )}
          </div>
          <aside className="scrollbar-slim w-[360px] shrink-0 overflow-y-auto border-l border-border px-5 py-6">
            <FieldsPanel
              fields={fields}
              builtins={builtinsUsed}
              readOnly={readOnly}
              onOpen={setOpenField}
              onDelete={(key) => setDeleteKeys((prev) => [...prev, key])}
              onMove={moveField}
            />
          </aside>
        </div>
      )}

      <SectionSettingsDrawer
        open={!!settingsFor}
        onOpenChange={(next) => !next && setSettingsFor(null)}
        section={settingsSection}
        fields={fields}
        onApply={(patch) => settingsFor && patchSection(settingsFor, patch)}
      />
      <FieldDrawer
        open={!!openField}
        onOpenChange={(next) => !next && setOpenField(null)}
        field={openField}
        readOnly={readOnly}
        fromWord={template.fromWord}
        onApply={(key, meta) => setEdits((prev) => ({ ...prev, [key]: meta }))}
      />
      <ConfirmDialog
        open={!!deletingSection}
        onOpenChange={(next) => !next && setDeletingSection(null)}
        title="Delete Section"
        message={
          deletingSection
            ? `Delete "${deletingSection.title}"? Fields only it uses become orphaned until deleted. Nothing is saved until Save Draft.`
            : ''
        }
        confirmLabel="Delete"
        onConfirm={() => {
          if (deletingSection) setSections((prev) => prev.filter((s) => s.key !== deletingSection.key))
          setDeletingSection(null)
        }}
      />
      <TemplateDetailsDrawer open={detailsOpen} onOpenChange={setDetailsOpen} template={template} />
      <VersionsDrawer open={versionsOpen} onOpenChange={setVersionsOpen} templateId={templateId} currentVersion={template.currentVersion} />
      <PublishDrawer open={publishOpen} onOpenChange={setPublishOpen} templateId={templateId} />
    </div>
  )
}
