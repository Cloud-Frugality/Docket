import { useState } from 'react'
import { Check, CirclePlus, TextCursorInput, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { notifyError } from '@/lib/notify'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { FIELD_INPUT, FIELD_INVALID_INPUT, NO_AUTOFILL } from '@/components/shared/dialog-form'
import { CardHeaderButton } from '@/components/shared/entity-card'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { FilterField } from '@/components/shared/filter-drawer'
import { RoleChips } from '@/components/access-roles/role-chips'
import {
  useBusinessUnits,
  useCreateBusinessUnit,
  useCreateEngagementType,
  useDeleteBusinessUnit,
  useDeleteDocumentCategory,
  useDeleteEngagementType,
  useDocumentCategories,
  useSaveDocumentCategory,
  useEngagementTypes,
  useUpdateBusinessUnit,
  useUpdateEngagementType,
} from '@/hooks/use-teams'
import { isOffered } from '@/lib/list-links'
import { MAX_RETENTION_YEARS } from '@/lib/document-types'
import { useOrgModules } from '@/hooks/use-org-locale'
import { PANEL_BUTTON_PRIMARY, SWITCHED_OFF } from '@/lib/ui-classes'
import { CategoryFieldsEditor } from '@/components/settings/category-fields-editor'
import { PanelHeading } from '@/components/settings/panel-heading'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import { tr } from '@/lib/terms'

const LISTS = [
  { key: 'units', label: 'Business Units', hint: 'The parts of the organisation a team can belong to.' },
  { key: 'types', label: 'Engagement Types', hint: 'The kinds of work an engagement can be, and the business units each is offered to.' },
  { key: 'categories', label: 'Document Categories', hint: 'The kinds of file that can be stored, how long each is kept and who it is offered to.' },
] as const
type ListKey = (typeof LISTS)[number]['key']
type Option = { value: string; label: string }

/**
 * The organisation's short lists, a tile per entry, changed in place:
 * the row on top adds one, the edit button opens its name and who it's
 * offered to, the switch says whether it's still offered at all. Only an
 * entry nothing uses can be deleted, so whatever uses one keeps it.
 */
export function ListsPanel({ open }: { open: boolean }) {
  const [picked, setList] = useState<ListKey>('units')
  // Engagement types go with engagements.
  const modules = useOrgModules()
  const lists = LISTS.filter((l) => l.key !== 'types' || modules.engagements)
  const list = lists.some((l) => l.key === picked) ? picked : 'units'
  return (
    <div className="flex flex-col gap-4">
      <div className="-mb-4">
        <PanelHeading title="Lists" hint={LISTS.find((l) => l.key === list)!.hint} />
      </div>
      {/* Equal columns across the pane, in line with the add row. */}
      <span
        role="group"
        aria-label="Which list"
        className={cn('grid h-8 shrink-0 items-center rounded-badge border border-border p-0.5', lists.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}
      >
        {lists.map((l) => (
          <button
            key={l.key}
            type="button"
            aria-pressed={list === l.key}
            onClick={() => setList(l.key)}
            className={cn(
              'h-full cursor-pointer rounded-badge px-4 text-button transition-colors',
              list === l.key ? 'bg-surface-raised text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tr(l.label)}
          </button>
        ))}
      </span>
      {list === 'units' ? (
        <BusinessUnits open={open} />
      ) : list === 'types' ? (
        <EngagementTypes open={open} />
      ) : (
        <>
          <DocumentCategories open={open} />
          <CategoryFieldsEditor open={open} />
        </>
      )}
    </div>
  )
}

// A list's entries as another list's picker: the ones still in use to pick
// from, and every one by name, so a pick that has since been switched off
// still reads as its name.
const pickerOf = (rows: readonly { id: string; name: string; isActive: boolean }[] | undefined) => ({
  options: (rows ?? []).filter((r) => r.isActive).map((r) => ({ value: r.id, label: r.name })),
  names: (rows ?? []).map((r) => ({ value: r.id, label: r.name })),
})

function BusinessUnits({ open }: { open: boolean }) {
  const units = useBusinessUnits(open)
  const create = useCreateBusinessUnit()
  const update = useUpdateBusinessUnit()
  const remove = useDeleteBusinessUnit()
  return (
    <InlineList
      nameLabel="Business Unit"
      namePlaceholder="Example: Consulting"
      nameMax={100}
      countLabel="Teams"
      rows={(units.data ?? []).map((u) => ({ id: u.id, name: u.name, extra: '', years: '', count: u.teamCount, isActive: u.isActive, links: {} }))}
      loading={units.isLoading}
      failed={units.isError && units.data === undefined}
      onCreate={({ name }) => create.mutateAsync({ name })}
      onUpdate={(id, v) => update.mutateAsync({ unitId: id, input: { name: v.name, isActive: v.isActive } })}
      onDelete={(id) => remove.mutateAsync(id)}
    />
  )
}

function EngagementTypes({ open }: { open: boolean }) {
  const types = useEngagementTypes(open)
  const units = useBusinessUnits(open)
  const create = useCreateEngagementType()
  const update = useUpdateEngagementType()
  const remove = useDeleteEngagementType()
  return (
    <InlineList
      nameLabel={tr('Engagement Type')}
      namePlaceholder="Example: Time and Materials"
      nameMax={200}
      countLabel={tr('Engagements')}
      pickers={[{ key: 'units', label: 'Offered to Business Units', allLabel: 'All Business Units', ...pickerOf(units.data) }]}
      rows={(types.data ?? []).map((t) => ({
        id: t.id,
        name: t.name,
        extra: '',
        years: '',
        count: t.engagementCount,
        isActive: t.isActive,
        links: { units: t.businessUnitIds },
      }))}
      loading={types.isLoading || units.isLoading}
      failed={types.isError && types.data === undefined}
      onCreate={({ name }) => create.mutateAsync({ name, businessUnitIds: [] })}
      onUpdate={(id, v) => update.mutateAsync({ typeId: id, input: { name: v.name, isActive: v.isActive, businessUnitIds: v.links.units ?? [] } })}
      onDelete={(id) => remove.mutateAsync(id)}
    />
  )
}

function DocumentCategories({ open }: { open: boolean }) {
  const categories = useDocumentCategories(open)
  const types = useEngagementTypes(open)
  const units = useBusinessUnits(open)
  const save = useSaveDocumentCategory()
  const remove = useDeleteDocumentCategory()
  const modules = useOrgModules()
  return (
    <InlineList
      nameLabel="Document Category"
      namePlaceholder="Example: Statement of Work"
      nameMax={200}
      extra={{ label: 'Code', placeholder: 'SOW', max: 10, upper: true }}
      retention
      countLabel="Files"
      pickers={[
        ...(modules.engagements
          ? [{ key: 'types', label: tr('Offered for Engagement Types'), allLabel: tr('All Engagement Types'), ...pickerOf(types.data) }]
          : []),
        { key: 'units', label: 'Offered to Business Units', allLabel: 'All Business Units', ...pickerOf(units.data) },
      ]}
      // A category limited to types that none of its business units can use can never be picked for an engagement.
      warning={(links) => {
        const typeIds = links.types ?? []
        const unitIds = links.units ?? []
        if (!modules.engagements || typeIds.length === 0 || unitIds.length === 0) return null
        const reachable = (types.data ?? []).some((t) => typeIds.includes(t.id) && unitIds.some((u) => isOffered(t.businessUnitIds, u)))
        return reachable ? null : tr('None of those engagement types is offered to those business units, so no engagement could use this category.')
      }}
      rows={(categories.data ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        extra: c.code,
        years: c.retentionYears === null ? '' : String(c.retentionYears),
        count: c.fileCount,
        isActive: c.isActive,
        links: { types: c.engagementTypeIds, units: c.businessUnitIds },
      }))}
      loading={categories.isLoading || types.isLoading || units.isLoading}
      failed={categories.isError && categories.data === undefined}
      onCreate={({ name, extra, years }) => save.mutateAsync({ name, code: extra, retentionYears: toYears(years), engagementTypeIds: [], businessUnitIds: [] })}
      onUpdate={(id, v) =>
        save.mutateAsync({
          categoryId: id,
          name: v.name,
          code: v.extra,
          retentionYears: toYears(v.years),
          isActive: v.isActive,
          // Not on this form, so it keeps what it has.
          isBinding: categories.data?.find((c) => c.id === id)?.isBinding ?? false,
          engagementTypeIds: v.links.types ?? [],
          businessUnitIds: v.links.units ?? [],
        })
      }
      onDelete={(id) => remove.mutateAsync(id)}
    />
  )
}

/** Who an entry is offered to, by picker key; an empty list is everyone. */
type Links = Record<string, string[]>
interface Row {
  id: string
  name: string
  /** The list's second value (a category's code); '' when it has none. */
  extra: string
  /** Years an approved file is kept, as typed; '' for none or a list without it. */
  years: string
  count: number
  isActive: boolean
  links: Links
}
type Values = { name: string; extra: string; years: string; isActive: boolean; links: Links }

// Blank is no retention; otherwise whole years up to the limit.
const toYears = (typed: string) => (typed === '' ? null : Number(typed))
const validYears = (typed: string) => typed === '' || (Number(typed) >= 1 && Number(typed) <= MAX_RETENTION_YEARS)
interface Picker {
  key: string
  label: string
  /** What the picker reads with nothing picked. */
  allLabel: string
  options: Option[]
  /** Every entry by name, switched-off ones included. */
  names: Option[]
}

// One list: an add row on top, then a tile per entry with its edit button and switch.
function InlineList({
  nameLabel,
  namePlaceholder,
  nameMax,
  extra,
  retention = false,
  countLabel,
  pickers = [],
  warning,
  rows,
  loading,
  failed,
  onCreate,
  onUpdate,
  onDelete,
}: {
  nameLabel: string
  namePlaceholder: string
  nameMax: number
  /** The second column, for the lists that have one. */
  extra?: { label: string; placeholder: string; max: number; upper?: boolean }
  /** The list keeps a retention period per entry. */
  retention?: boolean
  /** What uses an entry, in the plural: "Teams". */
  countLabel: string
  /** The "offered to" pickers an entry has when edited. */
  pickers?: Picker[]
  /** A caution about the picks being made, or null. */
  warning?: (links: Links) => string | null
  rows: Row[]
  loading: boolean
  failed: boolean
  onCreate: (values: { name: string; extra: string; years: string }) => Promise<unknown>
  onUpdate: (id: string, values: Values) => Promise<unknown>
  /** Refused by the server while anything uses the entry. */
  onDelete: (id: string) => Promise<unknown>
}) {
  // Null until the add row is opened.
  const [adding, setAdding] = useState<{ name: string; extra: string; years: string } | null>(null)
  const [editing, setEditing] = useState<{ id: string; name: string; extra: string; years: string; links: Links } | null>(null)
  // The entry being asked about before it is deleted.
  const [toDelete, setToDelete] = useState<Row | null>(null)
  // The row or add box a save is running for.
  const [busy, setBusy] = useState<string | null>(null)
  const clean = (text: string) => (extra?.upper ? text.toUpperCase() : text)
  const noun = countLabel.toLowerCase()

  async function run(key: string, action: () => Promise<unknown>, done: () => void) {
    setBusy(key)
    try {
      await action()
      done()
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to save that.')
    } finally {
      setBusy(null)
    }
  }

  function add() {
    const name = adding?.name.trim()
    if (!adding || !name || !validYears(adding.years)) return
    void run('add', () => onCreate({ name, extra: adding.extra.trim(), years: adding.years }), () => setAdding(null))
  }

  function saveEdit(row: Row) {
    if (!editing || !editing.name.trim() || !validYears(editing.years)) return
    void run(
      row.id,
      () => onUpdate(row.id, { name: editing.name.trim(), extra: editing.extra.trim(), years: editing.years, isActive: row.isActive, links: editing.links }),
      () => setEditing(null),
    )
  }

  // Enter saves from anywhere in the row.
  const onEnter = (save: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      save()
    }
  }

  // The name and, where the list has them, its second value and retention,
  // each under its label so a filled field still says what it is.
  const inputs = <V extends { name: string; extra: string; years: string }>(values: V, change: (next: V) => void, save: () => void) => (
    <>
      <FilterField label={nameLabel} className="min-w-0 flex-1">
        <Input
          autoFocus
          value={values.name}
          placeholder={namePlaceholder}
          aria-label={nameLabel}
          autoComplete={NO_AUTOFILL}
          spellCheck={false}
          maxLength={nameMax}
          className={cn(FIELD_INPUT, 'w-full')}
          onChange={(e) => change({ ...values, name: e.target.value })}
          onKeyDown={onEnter(save)}
        />
      </FilterField>
      {extra && (
        <FilterField label={extra.label} className={extra.upper ? 'w-[96px] shrink-0' : 'min-w-0 flex-1'}>
          <Input
            value={values.extra}
            placeholder={extra.placeholder}
            aria-label={extra.label}
            autoComplete={NO_AUTOFILL}
            spellCheck={false}
            maxLength={extra.max}
            className={cn(FIELD_INPUT, 'w-full')}
            onChange={(e) => change({ ...values, extra: clean(e.target.value) })}
            onKeyDown={onEnter(save)}
          />
        </FilterField>
      )}
      {retention && (
        <FilterField label="Retention Years" className="w-[124px] shrink-0">
          <Input
            value={values.years}
            inputMode="numeric"
            placeholder="None"
            aria-label="Retention Years"
            title={`Years an approved file is kept, from 1 to ${MAX_RETENTION_YEARS}. Leave blank for none.`}
            aria-invalid={!validYears(values.years) || undefined}
            autoComplete={NO_AUTOFILL}
            maxLength={3}
            className={cn(FIELD_INPUT, 'w-full', !validYears(values.years) && FIELD_INVALID_INPUT)}
            onChange={(e) => change({ ...values, years: e.target.value.replace(/\D/g, '') })}
            onKeyDown={onEnter(save)}
          />
        </FilterField>
      )}
    </>
  )
  const TILE = 'rounded-card border border-border px-4'
  const ROW = 'flex items-center gap-3'
  // A row of labelled fields: its buttons line up with the inputs, not the labels.
  const FIELD_ROW = 'flex items-end gap-3'
  const ACTIONS = 'flex h-row shrink-0 items-center gap-3'
  // The add row and a tile being edited are raised; the values sit on the drawer's own background and answer the cursor.
  const RAISED = 'bg-surface-raised'
  // A row being changed shows its tick and cross plainly: they're its only way out.
  const CLEAR = 'opacity-100!'
  // Save reads as the action to take.
  const SAVE = 'text-primary opacity-100! hover:text-primary-hover'
  // As tall as the fields, and a step lighter than the raised tile they sit on.
  const PILL = 'h-row bg-pill py-0 transition-colors hover:border-input-hover'
  // Who a tile is limited to, in words; nothing when it's offered to everyone.
  const limits = (row: Row) =>
    pickers
      .map((p) => p.names.filter((o) => row.links[p.key]?.includes(o.value)).map((o) => o.label))
      .filter((names) => names.length > 0)
      .map((names) => `${names.join(', ')} only`)

  if (loading) return <PanelSpinner />
  if (failed) return <EmptyState title="Could not load the list." hint="Check your connection and try again." />

  return (
    <div className="grid grid-cols-2 gap-3 [&_button[data-size=default]]:h-row! [&_input]:h-row!">
      {adding ? (
        <div className={cn(TILE, FIELD_ROW, RAISED, 'col-span-2 py-3.5')}>
          {inputs(adding, setAdding, add)}
          <div className={ACTIONS}>
          <Button type="button" size="sm" className={cn(PANEL_BUTTON_PRIMARY, 'shrink-0')} disabled={!adding.name.trim() || !validYears(adding.years) || busy === 'add'} onClick={add}>
            {busy === 'add' ? <Spinner /> : <CirclePlus size={14} />}
            Add
          </Button>
          <CardHeaderButton icon={X} label="Cancel" className={CLEAR} onClick={() => setAdding(null)} />
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding({ name: '', extra: '', years: '' })}
          className={cn(TILE, ROW, RAISED, 'col-span-2 cursor-pointer py-3.5 text-left transition-colors hover:border-input-hover')}
        >
          <CirclePlus size={16} strokeWidth={1.5} className="shrink-0 text-primary" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-body text-foreground">{`Add ${nameLabel}`}</span>
            <span className="text-helper text-muted-foreground">Offered across the app as soon as it is added.</span>
          </span>
        </button>
      )}

      {rows.map((row) => {
        const mine = editing?.id === row.id ? editing : null
        if (mine) {
          const caution = warning?.(mine.links)
          return (
            // The same room on all four sides, with or without pickers.
            <div key={row.id} className={cn(TILE, RAISED, 'col-span-2 flex flex-col gap-3 p-3.5')}>
              <div className={FIELD_ROW}>
                {inputs(mine, setEditing, () => saveEdit(row))}
                <div className={ACTIONS}>
                {(() => {
                  // A save that can't run keeps the button's own dimmed look.
                  const blocked = busy === row.id || !mine.name.trim() || !validYears(mine.years)
                  return <CardHeaderButton icon={Check} label="Save" className={blocked ? undefined : SAVE} onClick={() => saveEdit(row)} disabled={blocked} />
                })()}
                <CardHeaderButton icon={X} label="Cancel" className={CLEAR} onClick={() => setEditing(null)} />
                <CardHeaderButton icon={Trash2} label={`Delete ${row.name}`} className={CLEAR} danger onClick={() => setToDelete(row)} />
                </div>
              </div>
              {pickers.length > 0 && (
                <div className="grid grid-cols-2 gap-3">
                  {pickers.map((p) => {
                    const picked = mine.links[p.key] ?? []
                    const pick = (v: string[]) => setEditing({ ...mine, links: { ...mine.links, [p.key]: v } })
                    return (
                      // The picks show as pills under the picker, each with its own cross.
                      <div key={p.key} className="flex min-w-0 flex-col gap-3">
                        <FilterMultiSelect label={p.label} values={picked} onChange={pick} options={p.options} allLabel={p.allLabel} keepPlaceholder />
                        {picked.length > 0 && (
                          <div className="flex flex-wrap items-center gap-3">
                            <RoleChips values={picked} options={p.names} onChange={pick} chipClassName={PILL} />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
              {caution && <p className="text-helper text-warning">{caution}</p>}
            </div>
          )
        }
        const kept = row.years && `Kept ${row.years} ${row.years === '1' ? 'year' : 'years'}`
        const detail = [row.extra, `${row.count} ${row.count === 1 ? noun.replace(/s$/, '') : noun}`, kept, ...limits(row)].filter(Boolean).join(', ')
        return (
          <div key={row.id} className={cn(TILE, ROW, 'group py-3 transition-colors hover:border-input-hover hover:bg-row-hover', !row.isActive && SWITCHED_OFF)}>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-body text-foreground" title={row.name}>
                {row.name}
              </span>
              <span className="truncate text-helper text-muted-foreground" title={detail}>
                {detail}
              </span>
            </span>
            <CardHeaderButton
              icon={TextCursorInput}
              className="size-5"
              iconClassName="size-5"
              label={`Edit ${row.name}`}
              onClick={() => setEditing({ id: row.id, name: row.name, extra: row.extra, years: row.years, links: row.links })}
            />
            <Switch
              checked={row.isActive}
              disabled={busy === row.id}
              aria-label={`${row.name} in use`}
              onCheckedChange={(next) => void run(row.id, () => onUpdate(row.id, { name: row.name, extra: row.extra, years: row.years, isActive: next, links: row.links }), () => {})}
            />
          </div>
        )
      })}
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(next) => !next && setToDelete(null)}
        title={`Delete ${nameLabel}`}
        message={toDelete ? `Delete "${toDelete.name}"? This cannot be undone.` : ''}
        confirmLabel="Delete"
        pending={!!toDelete && busy === toDelete.id}
        onConfirm={() => {
          if (!toDelete) return
          const row = toDelete
          // Closed either way: a refusal shows in the drawer, behind the dialog.
          void run(row.id, () => onDelete(row.id), () => setEditing(null)).then(() => setToDelete(null))
        }}
      />
    </div>
  )
}
