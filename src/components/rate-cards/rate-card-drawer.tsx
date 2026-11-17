import { useEffect, useMemo, useRef, useState } from 'react'
import { notifyError } from '@/lib/notify'
import {
  ChevronRight,
  CirclePlus,
  Plus,
  CircleMinus,
  FileSliders,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { SheetFooter } from '@/components/ui/sheet'
import { AppSheet, SheetHeaderAction } from '@/components/shared/app-sheet'
import { GRID_TH, GRID_THEAD, TABLE_EMPTY } from '@/components/shared/table-chrome'
import { Spinner } from '@/components/ui/spinner'
import {
  BUTTON_CANCEL,
  BUTTON_SAVE,
  FormSection,
  SelectField,
} from '@/components/shared/dialog-form'
import { DateRangeField } from '@/components/shared/date-fields'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { CAL_END, CAL_START, GradeSelect, RateInput } from '@/components/shared/pricing-grid'
import { CURRENCIES, CURRENCY_SYMBOLS, MAX_RATE, RESOURCE_ROLES, LEVELS } from '@/lib/constants'
import { useOrgLocale, useOrgModules } from '@/hooks/use-org-locale'
import { rateCardOn } from '@/lib/org-modules'
import { useEngagementTypes } from '@/hooks/use-teams'
import { PANEL_BUTTON_PRIMARY } from '@/lib/ui-classes'
import { EmptyState } from '@/components/shared/empty-state'
import { FilterField } from '@/components/shared/filter-drawer'
import { formatCurrency, formatDate, formatMoneyInput, parseMoneyInput } from '@/lib/format'
import { useRateCards, useSaveRateCard, useDeleteRateCard } from '@/hooks/use-rate-cards'
import {
  ANY_ENGAGEMENT_TYPE_LABEL,
  deriveRateCardVersions,
  STANDARD_RATE_CARD_LABEL,
} from '@/lib/rate-cards'
import { useClients } from '@/hooks/use-clients'
import type { RateCard, RateCardStatus } from '@/types/entities'
import { tr } from '@/lib/terms'

const RATE_CARD_STATUSES: RateCardStatus[] = ['Draft', 'Active', 'Inactive']

// Select needs a string value; the standard card is client_id null, so a
// sentinel stands in for it in the dropdown only.
const STANDARD_VALUE = '__standard__'
// And in the Engagement Type dropdown, the card that prices any of them.
const ANY_TYPE_VALUE = '__any__'

interface Row {
  key: number
  role: string
  level: string
  cost: string
  sell: string
}

// rateCardId null means not saved yet. effectiveTo '' means open-ended.
interface Draft {
  rateCardId: string | null
  effectiveFrom: string
  effectiveTo: string
  /** null is the standard card, offered as an option on the Client field. */
  clientId: string | null
  /** null means this card prices any engagement type. */
  engagementTypeId: string | null
  currency: string
  status: RateCardStatus
  rows: Row[]
}

// Today as yyyy-mm-dd in local time, the default effective-from for a new card.
function todayISO() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Each card runs over a date range and applies either to one client or, as the
// standard card, to everyone else.
export function RateCardDrawer({
  open,
  onOpenChange,
  startWith,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The card to open on, or 'new' for a blank one. Absent opens the standard card. */
  startWith?: string
}) {
  const modules = useOrgModules()
  const cards = useRateCards()
  const clients = useClients(modules.clients)
  // The second half of a card's scope, named by id.
  const engagementTypes = useEngagementTypes(open)
  // A new card starts on the organisation's currency; locked, it can have no other.
  const locale = useOrgLocale()
  const typeName = (id: string | null) =>
    id === null ? tr(ANY_ENGAGEMENT_TYPE_LABEL) : (engagementTypes.data?.find((t) => t.id === id)?.name ?? 'Unknown Type')
  const save = useSaveRateCard()
  const del = useDeleteRateCard()

  const loading = open && (cards.isPending || (modules.clients && clients.isPending))

  // The Rate Card field at the top is how you move between cards. `draft`
  // null is the landing state, All Cards with nothing picked.
  const [viewing, setViewing] = useState(false)
  // The card the header's Delete asked to remove; drives the confirm dialog.
  const [deleteTarget, setDeleteTarget] = useState<RateCard | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)

  const rowKey = useRef(0)

  // A card for one client or one engagement type goes with its switch.
  const list = useMemo(
    () => (cards.data ?? []).filter((c) => rateCardOn(c, modules)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards.data, modules.clients, modules.engagements],
  )

  const clientOptions = useMemo(
    () =>
      [...(clients.data ?? [])]
        .sort((a, b) => a.clientName.localeCompare(b.clientName))
        .map((c) => ({ value: c.id, label: c.clientName })),
    [clients.data],
  )
  const clientName = (id: string | null) =>
    id === null
      ? STANDARD_RATE_CARD_LABEL
      : clientOptions.find((c) => c.value === id)?.label ?? tr('Unknown client')

  // A client card takes its cost rates from the latest Active standard card
  // covering today. A grade priced there is filled in and locked; others stay
  // editable.
  const standardCosts = useMemo(() => {
    const today = todayISO()
    const current = list
      .filter(
        (c) =>
          c.clientId === null &&
          c.status === 'Active' &&
          c.effectiveFrom <= today &&
          (!c.effectiveTo || c.effectiveTo >= today),
      )
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0]
    const map = new Map<string, number>()
    for (const e of current?.entries ?? []) map.set(`${e.resourceRole}|${e.resourceLevel}`, e.costRate)
    return map
  }, [list])

  // Null when the user prices the row themselves. Only client cards inherit.
  const lockedCostOf = (r: Row): number | null =>
    draft?.clientId && r.role && r.level ? (standardCosts.get(`${r.role}|${r.level}`) ?? null) : null

  /**
   * The standard card opens first, since it prices most work. Active first,
   * then any engagement type, then newest. It falls back to a Draft when there
   * is no Active one, because this drawer is where a Draft gets finished.
   */
  const openingCard = useMemo(() => {
    const standard = list.filter((c) => c.clientId === null)
    if (standard.length === 0) return null
    return [...standard].sort(
      (a, b) =>
        Number(b.status === 'Active') - Number(a.status === 'Active') ||
        Number(a.engagementTypeId !== null) - Number(b.engagementTypeId !== null) ||
        b.effectiveFrom.localeCompare(a.effectiveFrom) ||
        a.id.localeCompare(b.id),
    )[0]
  }, [list])

  // With no standard card it lands on All Cards. With no cards at all the only
  // useful thing is to make one.
  useEffect(() => {
    if (!open || cards.isPending) return
    const asked = startWith && startWith !== 'new' ? list.find((c) => c.id === startWith) : undefined
    if (startWith === 'new' || list.length === 0) {
      setDraft(blankDraft())
      setViewing(false)
    } else if (asked) {
      setDraft(draftOf(asked))
      setViewing(true)
    } else if (openingCard) {
      setDraft(draftOf(openingCard))
      setViewing(true)
    } else {
      setDraft(null)
    }
    setDeleteTarget(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cards.isPending, startWith])

  const makeRow = (init?: Partial<Row>): Row => ({
    key: rowKey.current++,
    role: init?.role ?? '',
    level: init?.level ?? '',
    cost: init?.cost ?? '',
    sell: init?.sell ?? '',
  })

  const rowsOf = (card: RateCard): Row[] =>
    card.entries.map((e) =>
      makeRow({
        role: e.resourceRole,
        level: e.resourceLevel,
        cost: formatMoneyInput(String(e.costRate)),
        sell: formatMoneyInput(String(e.sellRate)),
      }),
    )

  // `editing` means a draft is loaded. `viewing` means it is not to be changed.
  const editing = draft !== null
  const readOnly = viewing

  // The saved card on show, or null on a new one. Edit and Delete act on this,
  // not the draft, so a half-typed change is never what gets deleted.
  const openCard = draft?.rateCardId ? (list.find((c) => c.id === draft.rateCardId) ?? null) : null

  // A card is named by its version and both halves of its scope, because a
  // client can hold several cards at once.
  const versionOf = useMemo(() => deriveRateCardVersions(list), [list])
  const cardCurrency = draft?.currency ?? locale.defaultCurrency
  const cardSymbol = CURRENCY_SYMBOLS[cardCurrency] ?? cardCurrency
  const cardLabel = (card: RateCard) =>
    [versionOf.get(card.id) ?? 'V1.0', clientName(card.clientId), modules.engagements ? typeName(card.engagementTypeId) : null]
      .filter(Boolean)
      .join(' · ')

  // The last standard card prices everyone without a client card, so it can't
  // be deleted. The server refuses it too.
  const standardCount = list.filter((c) => c.clientId === null).length
  const lastStandard = (card: RateCard) => card.clientId === null && standardCount <= 1

  // Newest first: the card wanted is usually the one just written.
  const cardOptions = useMemo(
    () =>
      [...list]
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || a.id.localeCompare(b.id))
        .map((c) => ({ value: c.id, label: cardLabel(c) })),
    // cardLabel closes over versionOf and clientName, both derived from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, versionOf, clientOptions],
  )

  function startNew() {
    setDraft(blankDraft())
    setViewing(false)
  }

  // A new card starts as a standard card for any engagement type, the commonest kind.
  function blankDraft(): Draft {
    return {
      rateCardId: null,
      effectiveFrom: todayISO(),
      effectiveTo: '',
      clientId: null,
      engagementTypeId: null,
      currency: locale.defaultCurrency,
      status: 'Draft',
      rows: [makeRow()],
    }
  }

  function draftOf(card: RateCard): Draft {
    return {
      rateCardId: card.id,
      effectiveFrom: card.effectiveFrom,
      effectiveTo: card.effectiveTo ?? '',
      clientId: card.clientId,
      engagementTypeId: card.engagementTypeId,
      currency: locale.lockCurrency ? locale.defaultCurrency : card.currency,
      status: card.status,
      rows: rowsOf(card),
    }
  }

  // No reload, so the card on screen doesn't blink as it unlocks.
  function startEdit() {
    setViewing(false)
  }

  // Always read-only, so a stray keystroke can't change a card you were only
  // browsing.
  function openForView(card: RateCard) {
    setDraft(draftOf(card))
    setViewing(true)
  }

  async function doDelete(card: RateCard) {
    try {
      await del.mutateAsync(card.id)
      setDeleteTarget(null)
      if (draft?.rateCardId === card.id) clearSelection()
    } catch {
      // The hook reports it. The confirm stays open for a retry.
    }
  }

  // Cancelling an edit goes back to reading the card. A new card has nothing to
  // go back to, so it lands on All Cards, or closes with no cards at all.
  function cancelEdit() {
    const savedCard = draft?.rateCardId ? list.find((c) => c.id === draft.rateCardId) : null
    if (savedCard) {
      setDraft(draftOf(savedCard))
      setViewing(true)
      return
    }
    if (list.length === 0) {
      onOpenChange(false)
      return
    }
    clearSelection()
  }

  function clearSelection() {
    setDraft(null)
    setViewing(false)
  }

  function patchRow(key: number, patch: Partial<Row>) {
    setDraft((d) => (d ? { ...d, rows: d.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) } : d))
  }
  function addRow() {
    setDraft((d) => (d ? { ...d, rows: [...d.rows, makeRow()] } : d))
  }
  function removeRow(key: number) {
    setDraft((d) => (d ? { ...d, rows: d.rows.filter((r) => r.key !== key) } : d))
  }

  async function onSave() {
    if (!draft) return
    if (!draft.effectiveFrom || !draft.effectiveTo) {
      notifyError('Pick an effective from and to date.')
      return
    }
    const seen = new Set<string>()
    const entries = []
    for (const r of draft.rows) {
      // A blank row is skipped, so the trailing empty row can be left alone.
      // A row with any value needs all four.
      const locked = lockedCostOf(r)
      const filled = r.role || r.level || r.cost.trim() || r.sell.trim()
      if (!filled) continue
      if (!r.role || !r.level || (locked === null && !r.cost.trim()) || !r.sell.trim()) {
        notifyError('Every row needs a role, level, cost, and sell.')
        return
      }
      const key = `${r.role} ${r.level}`
      if (seen.has(key)) {
        notifyError(`Duplicate grade: ${r.role} / ${r.level}.`)
        return
      }
      seen.add(key)
      // The boxes hold a grouped string ("1 300"), which Number reads as NaN.
      const cost = locked ?? (parseMoneyInput(r.cost) ?? Number.NaN)
      const sell = parseMoneyInput(r.sell) ?? Number.NaN
      if (!Number.isFinite(cost) || cost < 0 || !Number.isFinite(sell) || sell < 0) {
        notifyError('Cost and sell must be valid non-negative numbers.')
        return
      }
      // The server's ceiling, checked here so a slipped digit is caught before
      // the save. A text box can't carry a max of its own.
      if (cost > MAX_RATE || sell > MAX_RATE) {
        notifyError(`Rates must be ${formatCurrency(MAX_RATE, cardCurrency)} or less.`)
        return
      }
      entries.push({ resourceRole: r.role, resourceLevel: r.level, costRate: cost, sellRate: sell })
    }
    if (entries.length === 0) {
      notifyError('Add at least one grade with every field filled.')
      return
    }

    try {
      await save.mutateAsync({
        rateCardId: draft.rateCardId ?? undefined,
        effectiveFrom: draft.effectiveFrom,
        effectiveTo: draft.effectiveTo,
        clientId: draft.clientId ?? undefined,
        engagementTypeId: draft.engagementTypeId ?? undefined,
        currency: draft.currency,
        status: draft.status,
        entries,
      })
      // Back to reading the card just written.
      setViewing(true)
    } catch {
      // The hook reports it. Stay on the editor with the draft intact.
    }
  }

  const detailRows = draft?.rows ?? []

  return (
    <>
      <AppSheet
        // Escape or a backdrop click asks before dropping unsaved edits.
        unsavedValue={draft ?? undefined}
        open={open}
        loading={loading}
        onOpenChange={onOpenChange}
        title="Rate Cards"
        subtitle={
          !editing
            ? tr('Cost and sell rates per grade, by client and effective date.')
            : readOnly
              ? 'Read only. Use Edit above to change this card.'
              : 'Set the scope and dates, then price each grade.'
        }
        actions={
          // These act on whatever card is open. Edit and Delete grey out rather
          // than disappear, since a header that changes shape is harder to aim at.
          <>
            {/* Greyed while there are no cards, since the centred prompt
                carries the same button. */}
            <SheetHeaderAction
              icon={CirclePlus}
              label="New rate card"
              disabled={list.length === 0 || (editing && !readOnly)}
              onClick={startNew}
            />
            <SheetHeaderAction
              icon={FileSliders}
              label={readOnly ? 'Edit this rate card' : 'Already editing'}
              disabled={!openCard || !readOnly}
              onClick={startEdit}
            />
            {/* Live while only reading a card, so deleting doesn't mean
                opening it for editing first. The confirm guards it. */}
            <SheetHeaderAction
              icon={CircleMinus}
              label={
                openCard && lastStandard(openCard)
                  ? 'The last Standard Rate Card cannot be deleted'
                  : 'Delete this rate card'
              }
              danger
              disabled={!openCard || lastStandard(openCard)}
              onClick={() => openCard && setDeleteTarget(openCard)}
            />
          </>
        }
        width={820}
        footer={
          <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
            {!editing || readOnly ? (
              <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
                Done
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={cancelEdit}>
                  Cancel
                </Button>
                <Button type="button" className={BUTTON_SAVE} disabled={save.isPending} onClick={onSave}>
                  {save.isPending ? <Spinner /> : 'Save Rate Card'}
                </Button>
              </>
            )}
          </SheetFooter>
        }
      >
        <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 py-4">
          {/* A fixed h-4 either way, so the table below doesn't jump when a
              card opens. */}
          <nav aria-label="Breadcrumb" className="flex h-4 shrink-0 items-center gap-1.5 text-helper">
            {draft ? (
              <>
                <button
                  type="button"
                  onClick={clearSelection}
                  className="cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
                >
                  All Cards
                </button>
                <ChevronRight size={12} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
                <span aria-current="page" className="truncate text-foreground">
                  {openCard ? cardLabel(openCard) : 'New Rate Card'}
                </span>
              </>
            ) : (
              <span aria-current="page" className="text-foreground">
                All Cards
              </span>
            )}
          </nav>
          {/* The fields always show, because the Rate Card select is how a card
              gets opened. With nothing picked the rest are empty and disabled. */}
          {
            <>
            {/* The caption names the two fields that say which card this is. */}
            <FormSection label={tr(modules.engagements ? 'Client and Engagement Type' : modules.clients ? 'Rate Card and Client' : 'Rate Card')} />
            <div className="grid shrink-0 grid-cols-3 items-start gap-4">
              {/* Picks which card the drawer shows. Frozen while editing or
                  creating, because switching away would lose unsaved work. */}
              <div className="min-w-0">
                <SelectField
                  label="Rate Card"
                  required
                  placeholder={editing && !readOnly ? 'New Rate Card' : 'Select Rate Card'}
                  value={draft?.rateCardId ?? ''}
                  disabled={editing && !readOnly}
                  searchable={cardOptions.length > 8}
                  searchPlaceholder="Search rate cards"
                  options={cardOptions}
                  onChange={(v) => {
                    const card = list.find((c) => c.id === v)
                    if (card) openForView(card)
                  }}
                  contentClassName="max-h-48"
                />
              </div>
              {/* The standard card is one more option here, since a card belongs
                  to one client or to nobody. Searchable, as the roster runs to
                  hundreds. */}
              {modules.clients && <div className="min-w-0">
                <SelectField
                  label={tr('Client')}
                  required
                  placeholder={tr('Select Client')}
                  value={draft ? (draft.clientId ?? STANDARD_VALUE) : ''}
                  disabled={!editing || readOnly}
                  searchable
                  searchPlaceholder={tr('Search clients')}
                  options={[{ value: STANDARD_VALUE, label: STANDARD_RATE_CARD_LABEL }, ...clientOptions]}
                  onChange={(v) =>
                    setDraft((d) => (d ? { ...d, clientId: v === STANDARD_VALUE ? null : v } : d))
                  }
                  contentClassName="max-h-48"
                />
              </div>}
              {/* Managed-service and professional-services rates are negotiated
                  separately, so a card can be for one engagement type. */}
              {modules.engagements && <div className="min-w-0">
                <SelectField
                  label={tr('Engagement Type')}
                  required
                  value={draft ? (draft.engagementTypeId ?? ANY_TYPE_VALUE) : ''}
                  placeholder={tr('Select Engagement Type')}
                  disabled={!editing || readOnly}
                  options={[
                    { value: ANY_TYPE_VALUE, label: tr(ANY_ENGAGEMENT_TYPE_LABEL) },
                    // Active types, plus the card's own if it has since been
                    // switched off, so opening it does not blank the field.
                    ...(engagementTypes.data ?? [])
                      .filter((t) => t.isActive || t.id === draft?.engagementTypeId)
                      .map((t) => ({ value: t.id, label: t.name })),
                  ]}
                  onChange={(v) =>
                    setDraft((d) => (d ? { ...d, engagementTypeId: v === ANY_TYPE_VALUE ? null : v } : d))
                  }
                />
              </div>}
            </div>
            {/* Same three-column grid as the row above, so fields line up. */}
            <div className="grid shrink-0 grid-cols-3 items-start gap-4">
              {/* Scope and status start on a default and can't be empty, but
                  all are marked required so none reads as optional. */}
              <FilterField label="Effective Date" required className="min-w-0">
                <div
                  inert={!editing || readOnly || undefined}
                  className={cn((!editing || readOnly) && 'opacity-50')}
                >
                  <DateRangeField
                    id="rate-card-dates"
                    from={draft?.effectiveFrom ?? ''}
                    to={draft?.effectiveTo ?? ''}
                    onChange={(from, to) => setDraft((d) => (d ? { ...d, effectiveFrom: from, effectiveTo: to } : d))}
                    disabled={!editing || readOnly}
                    placeholder="Select dates"
                    startMonth={CAL_START}
                    endMonth={CAL_END}
                  />
                </div>
              </FilterField>
              <div className="min-w-0">
                <SelectField
                  label="Status"
                  required
                  value={draft?.status ?? ''}
                  placeholder="Select Status"
                  disabled={!editing || readOnly}
                  options={RATE_CARD_STATUSES.map((st) => ({ value: st, label: st }))}
                  onChange={(v) => setDraft((d) => (d ? { ...d, status: v as RateCardStatus } : d))}
                />
              </div>
              {/* Starts on the organisation's currency, and is fixed to it while locked. */}
              <div className="min-w-0">
                <SelectField
                  label="Currency"
                  required
                  value={draft?.currency ?? ''}
                  placeholder="Select Currency"
                  disabled={!editing || readOnly || locale.lockCurrency}
                  options={CURRENCIES.map((c) => ({ value: c, label: c }))}
                  onChange={(v) => setDraft((d) => (d ? { ...d, currency: v } : d))}
                />
              </div>
            </div>
            <FormSection label="Grades" />
            </>
          }

          {/* No flex-1, so the frame hugs its rows rather than reaching the footer. */}
          <div className="scrollbar-slim min-h-0 overflow-y-auto rounded-card border border-border bg-background text-label text-foreground [&_tbody_tr:last-child]:border-b-0">
            {!editing ? (
              <GradesPlaceholder hasCards={list.length > 0} onNew={startNew} />
            ) : (
              // A table, not a div grid, so collapsed borders meet cleanly.
              <table className="w-full table-fixed border-collapse text-label text-foreground">
                <thead className={GRID_THEAD}>
                  <tr>
                    {/* table-fixed, so these header widths set the whole table's. */}
                    <th className={cn(GRID_TH, 'w-[220px]')}>Role</th>
                    {/* Takes the add column's 52px while reading, so the other
                        columns stay put. */}
                    <th className={cn(GRID_TH, readOnly ? 'w-[237px]' : 'w-[185px]')}>
                      Level
                    </th>
                    <th className={cn(GRID_TH, 'w-[120px] text-right')}>Cost ({cardCurrency})</th>
                    <th className={cn(GRID_TH, 'w-[120px] text-right')}>Sell ({cardCurrency})</th>
                    {!readOnly && (
                      <th className={cn(GRID_TH, 'w-[52px] px-1 text-center')}>Add</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {detailRows.length === 0 ? (
                    <tr>
                      <td colSpan={readOnly ? 4 : 5} className={TABLE_EMPTY}>
                        This rate card has no grades.
                      </td>
                    </tr>
                  ) : (
                    draft?.rows.map((r, i) => (
                      <tr key={r.key} className="border-b border-border">
                        <td className="h-row p-0">
                          <GradeSelect value={r.role} placeholder="Role" options={RESOURCE_ROLES} disabled={readOnly} onChange={(v) => patchRow(r.key, { role: v })} />
                        </td>
                        <td className="h-row border-l border-border p-0">
                          <GradeSelect value={r.level} placeholder="Level" options={LEVELS} disabled={readOnly} onChange={(v) => patchRow(r.key, { level: v })} />
                        </td>
                        <td className="h-row border-l border-border p-0">
                          {lockedCostOf(r) !== null ? (
                            // Priced by the standard card, so shown, not editable.
                            <div
                              title="Cost comes from the Standard Rate Card"
                              className="flex h-full w-full cursor-default items-center gap-1.5 px-3"
                            >
                              <span className="shrink-0 text-body text-muted-foreground">{cardSymbol}</span>
                              <span className="flex-1 text-right text-body tabular-nums text-muted-foreground">
                                {lockedCostOf(r)}
                              </span>
                            </div>
                          ) : (
                            <RateInput value={r.cost} disabled={readOnly} symbol={cardSymbol} onChange={(v) => patchRow(r.key, { cost: v })} />
                          )}
                        </td>
                        <td className="h-row border-l border-border p-0">
                          <RateInput value={r.sell} disabled={readOnly} symbol={cardSymbol} onChange={(v) => patchRow(r.key, { sell: v })} />
                        </td>
                        {/* The last row adds. Every row above removes. */}
                        {!readOnly && (
                          <td className="h-row border-l border-border text-center align-middle">
                            {i === draft.rows.length - 1 ? (
                              // Filled, so it doesn't read as decoration beside
                              // the row's own controls.
                              <button
                                type="button"
                                onClick={addRow}
                                aria-label="Add grade"
                                title="Add grade"
                                className="mx-auto flex size-6 cursor-pointer items-center justify-center rounded-badge bg-primary text-primary-foreground transition-colors hover:bg-primary-hover"
                              >
                                <Plus size={14} strokeWidth={2} />
                              </button>
                            ) : (
                              <button type="button" onClick={() => removeRow(r.key)} aria-label="Remove grade" className="cursor-pointer text-muted-foreground transition-colors hover:text-error">
                                <CircleMinus size={16} strokeWidth={1.5} />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </AppSheet>

      {/* Names the card in full, because Delete is live while only reading. */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete"
        message={
          deleteTarget
            ? `Delete ${cardLabel(deleteTarget)}, effective ${formatDate(deleteTarget.effectiveFrom)}? This cannot be undone.`
            : 'Delete this rate card? This cannot be undone.'
        }
        confirmLabel="Delete"
        pending={del.isPending}
        onConfirm={() => deleteTarget && doDelete(deleteTarget)}
      />
    </>
  )
}

/**
 * The grades table with no card open, in ghosts, so it still shows what a rate
 * card holds. With no cards at all it offers to make the first.
 */
function GradesPlaceholder({
  hasCards,
  onNew,
}: {
  hasCards: boolean
  onNew: () => void
}) {
  return (
    <div className="relative">
      <GradesGhostTable />
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        {/* Stops the ghost rows showing through. */}
        <div className="pointer-events-auto rounded-card bg-background/85">
          {hasCards ? (
            <EmptyState
              title="No rate card selected."
              hint="Pick one from the Rate Card field above to see its grades."
            />
          ) : (
            <EmptyState
              title="No rate cards yet."
              hint="A rate card holds the cost and sell rates for each role and level."
              action={
                <Button size="sm" className={PANEL_BUTTON_PRIMARY} onClick={onNew}>
                  <CirclePlus size={14} />
                  New Rate Card
                </Button>
              }
            />
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * Widths are repeated from the real header rather than shared, because the
 * real one branches on readOnly.
 */
function GradesGhostTable() {
  const columns: [string, string, string][] = [
    ['w-[220px]', 'w-16', 'w-24'],
    ['w-[185px]', 'w-16', 'w-20'],
    ['w-[120px]', 'w-12', 'w-14'],
    ['w-[120px]', 'w-12', 'w-14'],
    ['w-[52px]', 'w-6', 'w-5'],
  ]
  return (
    <table className="w-full table-fixed border-collapse text-label text-foreground">
      <thead>
        <tr>
          {columns.map(([col, bar], i) => (
            <th
              key={i}
              className={cn(
                GRID_TH,
                col,
                i > 0 && 'border-l',
              )}
            >
              <div className={cn('h-2.5 bg-chart-ghost', bar)} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody aria-hidden>
        {Array.from({ length: 4 }, (_, row) => (
          <tr key={row} className="h-row border-b border-border last:border-b-0">
            {columns.map(([, , cell], col) => (
              <td key={col} className={cn('px-3', col > 0 && 'border-l border-border')}>
                <div className={cn('h-2.5 bg-chart-ghost', cell, col > 1 && 'ml-auto')} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

