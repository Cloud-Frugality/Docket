import { useState } from 'react'
import { Check, CirclePlus, TextCursorInput, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { FIELD_INPUT, SelectField } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { CardHeaderButton } from '@/components/shared/entity-card'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { PanelHeading } from '@/components/settings/panel-heading'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import { useDeleteFolderTemplate, useEngagementTypes, useFolderTemplates, useSaveFolderTemplate, useTeamsOverview } from '@/hooks/use-teams'
import type { FolderTemplate } from '@/lib/api/teams'
import { PANEL_BUTTON, PANEL_BUTTON_PRIMARY } from '@/lib/ui-classes'
import { tr } from '@/lib/terms'

const TILE = 'rounded-card border border-border px-4'
const ROW = 'flex items-center gap-3'
// The add row and a tile being edited are raised, as in the other Settings lists.
const RAISED = 'bg-surface-raised'
const CLEAR = 'opacity-80!'
// A select can't hold an empty value, so "any" has a name.
const ANY = 'any'
const HOW = 'One folder per line. Put a folder inside another with a slash: Contracts/Signed.'

// The template being made, or the one being changed (its folders only).
interface Draft {
  id: string | null
  kind: FolderTemplate['kind']
  teamId: string
  engagementTypeId: string
  text: string
}
const NEW: Draft = { id: null, kind: 'engagement', teamId: ANY, engagementTypeId: ANY, text: '' }
const linesOf = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean)

/**
 * The folders a new client or engagement starts with. Clients have one
 * template; an engagement takes the closest to its team and type.
 */
export function FolderTemplatesPanel({ open }: { open: boolean }) {
  const query = useFolderTemplates(open)
  const teams = useTeamsOverview(open)
  const types = useEngagementTypes(open)
  const save = useSaveFolderTemplate()
  const remove = useDeleteFolderTemplate()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [toDelete, setToDelete] = useState<FolderTemplate | null>(null)

  const teamName = (id: string | null) => (id ? (teams.data?.teams.find((t) => t.id === id)?.name ?? 'A team that has gone') : 'Any Team')
  const typeName = (id: string | null) => (id ? (types.data?.find((t) => t.id === id)?.name ?? 'A type that has gone') : 'Any Type')
  const titleOf = (t: FolderTemplate) => (t.kind === 'client' ? tr('New Clients') : `${tr('New Engagements')}: ${teamName(t.teamId)}, ${typeName(t.engagementTypeId)}`)

  // The hooks report a failure themselves.
  async function saveDraft() {
    if (!draft) return
    try {
      await save.mutateAsync({
        templateId: draft.id ?? undefined,
        kind: draft.kind,
        teamId: draft.kind === 'client' || draft.teamId === ANY ? null : draft.teamId,
        engagementTypeId: draft.kind === 'client' || draft.engagementTypeId === ANY ? null : draft.engagementTypeId,
        folders: linesOf(draft.text),
      })
      setDraft(null)
    } catch {
      // Already shown.
    }
  }

  if (query.isLoading || teams.isLoading || types.isLoading) return <PanelSpinner />

  const templates = [...(query.data ?? [])].sort((a, b) => Number(a.kind !== 'client') - Number(b.kind !== 'client') || titleOf(a).localeCompare(titleOf(b)))
  const folders = (current: Draft) => (
    <FilterField label="Folders">
      <Textarea
        value={current.text}
        rows={7}
        placeholder={'Contracts\nContracts/Signed\nCorrespondence'}
        spellCheck={false}
        className={cn(FIELD_INPUT, 'min-h-[160px]')}
        onChange={(e) => setDraft({ ...current, text: e.target.value })}
      />
      <span className="text-helper text-muted-foreground">{HOW}</span>
    </FilterField>
  )

  return (
    <>
      <PanelHeading
        title="Folder Templates"
        hint={tr('The folders a new client or engagement starts with. An engagement takes the closest match to its team and type.')}
      />
      {!query.data ? (
        <EmptyState title="Could not load the folder templates." hint="Check your connection and try again." />
      ) : (
        <div className="flex flex-col gap-3 [&_button[role=combobox]]:h-row!">
          {draft && draft.id === null ? (
            <div className={cn(TILE, RAISED, 'flex flex-col gap-3 p-3.5')}>
              <SelectField
                label="For"
                value={draft.kind}
                options={[
                  { value: 'engagement', label: tr('New Engagements') },
                  { value: 'client', label: tr('New Clients') },
                ]}
                onChange={(kind) => setDraft({ ...draft, kind: kind as FolderTemplate['kind'] })}
              />
              {draft.kind === 'engagement' && (
                <div className="grid grid-cols-2 gap-3">
                  <SelectField
                    label="Team"
                    value={draft.teamId}
                    options={[{ value: ANY, label: 'Any Team' }, ...(teams.data?.teams ?? []).filter((t) => t.isActive).map((t) => ({ value: t.id, label: t.name }))]}
                    onChange={(teamId) => setDraft({ ...draft, teamId })}
                    contentClassName="max-h-48"
                  />
                  <SelectField
                    label={tr('Engagement Type')}
                    value={draft.engagementTypeId}
                    options={[{ value: ANY, label: 'Any Type' }, ...(types.data ?? []).filter((t) => t.isActive).map((t) => ({ value: t.id, label: t.name }))]}
                    onChange={(engagementTypeId) => setDraft({ ...draft, engagementTypeId })}
                    contentClassName="max-h-48"
                  />
                </div>
              )}
              {folders(draft)}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => setDraft(null)}>
                  Cancel
                </Button>
                <Button type="button" size="sm" className={PANEL_BUTTON_PRIMARY} disabled={linesOf(draft.text).length === 0 || save.isPending} onClick={() => void saveDraft()}>
                  {save.isPending ? <Spinner /> : <CirclePlus size={14} />}
                  Add Template
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setDraft(NEW)}
              className={cn(TILE, ROW, RAISED, 'cursor-pointer py-3.5 text-left transition-colors hover:border-input-hover')}
            >
              <CirclePlus size={16} strokeWidth={1.5} className="shrink-0 text-primary" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-body text-foreground">Add Folder Template</span>
                <span className="text-helper text-muted-foreground">Say what it is for, then list its folders.</span>
              </span>
            </button>
          )}

          {templates.map((template) => {
            const mine = draft?.id === template.id ? draft : null
            if (mine) {
              const unchanged = linesOf(mine.text).join('\n') === template.folders.join('\n')
              return (
                <div key={template.id} className={cn(TILE, RAISED, 'flex flex-col gap-3 p-3.5')}>
                  <div className={ROW}>
                    <span className="min-w-0 flex-1 truncate text-body text-foreground">{titleOf(template)}</span>
                    <CardHeaderButton icon={Check} label="Save" className={CLEAR} onClick={() => void saveDraft()} disabled={save.isPending || unchanged} />
                    <CardHeaderButton icon={X} label="Cancel" className={CLEAR} onClick={() => setDraft(null)} />
                    <CardHeaderButton icon={Trash2} label={`Delete the template for ${titleOf(template)}`} className={CLEAR} danger onClick={() => setToDelete(template)} />
                  </div>
                  {folders(mine)}
                </div>
              )
            }
            const count = template.folders.length
            const detail = count === 0 ? 'No folders' : `${count} ${count === 1 ? 'folder' : 'folders'}: ${template.folders.join(', ')}`
            return (
              <div key={template.id} className={cn(TILE, ROW, 'py-3 transition-colors hover:border-input-hover hover:bg-row-hover')}>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-body text-foreground" title={titleOf(template)}>
                    {titleOf(template)}
                  </span>
                  <span className="truncate text-helper text-muted-foreground" title={detail}>
                    {detail}
                  </span>
                </span>
                <CardHeaderButton
                  icon={TextCursorInput}
                  className="size-5"
                  iconClassName="size-5"
                  label={`Edit the template for ${titleOf(template)}`}
                  onClick={() =>
                    setDraft({
                      id: template.id,
                      kind: template.kind,
                      teamId: template.teamId ?? ANY,
                      engagementTypeId: template.engagementTypeId ?? ANY,
                      text: template.folders.join('\n'),
                    })
                  }
                />
              </div>
            )
          })}

          <p className="text-helper text-muted-foreground">
            {tr('A template only shapes clients and engagements made after it. Changing one leaves the folders already made alone.')}
          </p>
        </div>
      )}

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(next) => !next && setToDelete(null)}
        title="Delete Folder Template"
        message={toDelete ? `Delete the template for ${titleOf(toDelete)}? Folders it has already made stay.` : ''}
        confirmLabel="Delete"
        pending={remove.isPending}
        onConfirm={async () => {
          if (!toDelete) return
          try {
            await remove.mutateAsync(toDelete.id)
            setDraft(null)
            setToDelete(null)
          } catch {
            // Already shown.
          }
        }}
      />
    </>
  )
}
