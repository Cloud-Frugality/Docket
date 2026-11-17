import { useEffect, useRef, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { ChevronRight, Heart } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SheetFooter } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet } from '@/components/shared/app-sheet'
import { EmptyState } from '@/components/shared/empty-state'
import { StatusDot, type StatusTone } from '@/components/shared/status-dot'
import { FilterField, FilterSelect, type FilterOption } from '@/components/shared/filter-drawer'
import { TABLE_TD, TABLE_TH, TABLE_TR } from '@/components/shared/table-chrome'
import { BUTTON_CANCEL, BUTTON_SAVE, FIELD_INPUT } from '@/components/shared/dialog-form'
import { formatInstantDate } from '@/lib/format'
import { FEATURE_IMPACTS, FEATURE_STATUSES, FEATURE_TYPES } from '@/lib/constants'
import { useFeatureRequests, useVoteFeatureRequest } from '@/hooks/use-feature-requests'
import type { FeatureRequest } from '@/lib/api/feature-requests'
import { FeatureRequestDocuments } from '@/components/features/feature-request-documents'

const STATUS_TONE: Record<string, StatusTone> = {
  Open: 'neutral',
  'Under Review': 'info',
  Planned: 'info',
  'In Progress': 'warning',
  Shipped: 'success',
  Declined: 'error',
}

// Looks like a form field, so the detail reads like the request form, locked.
const FIELD_BOX = 'rounded-input border border-input bg-input-bg px-3 text-body text-foreground'

const TH = TABLE_TH
// One line per record, the same row height as every other table.
const TD = `${TABLE_TD} py-1.5`
const TR = TABLE_TR

type RoadmapSort = 'votes' | 'newest'

const SORT_OPTIONS: FilterOption[] = [
  { value: 'votes', label: 'Most Voted' },
  { value: 'newest', label: 'Newest First' },
]

const toOptions = (values: readonly string[]): FilterOption[] => values.map((v) => ({ value: v, label: v }))

/** What has been asked for, what is being built, what has shipped. */
export function RoadmapDrawer({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  // Fetched only while open, since the drawer stays mounted in the shell.
  const requests = useFeatureRequests(undefined, open)
  const vote = useVoteFeatureRequest()
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const [view, setView] = useState<'list' | 'detail'>('list')
  const [exiting, setExiting] = useState(false)
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [impact, setImpact] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState<RoadmapSort>('votes')

  // Reopen on the list. The component stays mounted while closed, so this
  // can't wait for an unmount.
  useEffect(() => {
    if (open) return
    if (exitTimer.current) clearTimeout(exitTimer.current)
    setView('list')
    setExiting(false)
  }, [open])
  useEffect(() => () => { if (exitTimer.current) clearTimeout(exitTimer.current) }, [])

  const items = requests.data ?? []
  const q = search.trim().toLowerCase()
  const visibleItems = items
    .filter(
      (i) =>
        (!type || i.featureType === type) &&
        (!impact || i.impact === impact) &&
        (!status || i.status === status) &&
        (q === '' ||
          i.title.toLowerCase().includes(q) ||
          i.reference.toLowerCase().includes(q) ||
          (i.requestedByName ?? '').toLowerCase().includes(q)),
    )
    // A copy, so the cached list isn't sorted in place.
    .slice()
    .sort((a, b) =>
      sort === 'newest' ? b.createdAt.localeCompare(a.createdAt) : b.voteCount - a.voteCount,
    )
  const selected = items.find((i) => i.id === selectedId) ?? null

  function openDetail(id: string) {
    setSelectedId(id)
    setExiting(true)
    // Wait out the row exit (CARD_EXIT is 200ms) before showing the detail.
    exitTimer.current = setTimeout(() => {
      setView('detail')
      setExiting(false)
    }, 220)
  }

  function toggleVote(item: FeatureRequest) {
    vote.mutate(
      { id: item.id, voted: item.hasVoted },
      { onError: (error) => notifyError(error instanceof Error ? error.message : 'Unable to record your vote.') },
    )
  }

  function clearFilters() {
    setSearch('')
    setType('')
    setImpact('')
    setStatus('')
  }

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Roadmap"
      subtitle="What has been requested, what is being built, and what has shipped."
      // The detail is a two-column form and doesn't need the table's width.
      width={view === 'detail' ? 820 : 1120}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          {/* Back sits in the footer as well as the trail, since that's where
              you are after reading to the bottom. */}
          {view === 'detail' && (
            <Button
              type="button"
              variant="outline"
              className={BUTTON_CANCEL}
              onClick={() => setView('list')}
            >
              Back
            </Button>
          )}
          <Button type="button" className={BUTTON_SAVE} onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </SheetFooter>
      }
    >
        {view === 'detail' && selected ? (
          <>
            {/* The reference rather than the title, since the title is the
                heading right below. */}
            <nav aria-label="Breadcrumb" className="flex h-4 shrink-0 items-center gap-1.5 px-5 pt-4 text-helper">
              <button
                type="button"
                onClick={() => setView('list')}
                className="cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
              >
                Roadmap
              </button>
              <ChevronRight size={12} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
              <span aria-current="page" className="truncate tabular-nums text-foreground">
                {selected.reference}
              </span>
            </nav>

            <div className="scrollbar-slim animate-in fade-in-0 flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 pt-4 pb-5 duration-200">
              <div>
              <p className="text-dialog-heading font-normal text-foreground" title={selected.title}>{selected.title}</p>
                <p className="mt-1 text-helper text-muted-foreground">
                  <span className="tabular-nums text-foreground">{selected.voteCount}</span>
                  {' VOTES · '}
                  <span className="tabular-nums">{selected.reference}</span>
                  {selected.requestedByName && (
                    <>
                      {' · Suggested by '}
                      <span className="text-foreground">{selected.requestedByName}</span>
                    </>
                  )}
                  {` · ${formatInstantDate(selected.createdAt)}`}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                <FilterField label="Area">
                  <div className={cn(FIELD_BOX, 'flex h-row items-center')}>
                    <span className="truncate">{selected.area}</span>
                  </div>
                </FilterField>
                <FilterField label="Feature Type">
                  <div className={cn(FIELD_BOX, 'flex h-row items-center')}>
                    <span className="truncate">{selected.featureType}</span>
                  </div>
                </FilterField>
                <FilterField label="Impact">
                  <div className={cn(FIELD_BOX, 'flex h-row items-center')}>
                    <span className="truncate">{selected.impact ?? '-'}</span>
                  </div>
                </FilterField>
                <FilterField label="Status">
                  <div className={cn(FIELD_BOX, 'flex h-row items-center')}>
                    <StatusDot tone={STATUS_TONE[selected.status] ?? 'neutral'} label={selected.status} />
                  </div>
                </FilterField>
              </div>
              <FilterField label="Description">
                <div className={cn(FIELD_BOX, 'min-h-[92px] py-2 leading-relaxed whitespace-pre-wrap')}>
                  {selected.description}
                </div>
              </FilterField>
              <FeatureRequestDocuments featureRequestId={selected.id} />
            </div>
          </>
        ) : (
          <div className="scrollbar-slim flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 py-4">
            {!requests.isLoading && items.length > 0 && (
              // Every drawer field is 38px, and these both default taller.
              <div className="grid shrink-0 grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))] items-start gap-x-4 [&_button]:h-row! [&_input]:h-row!">
                <FilterField label="Search">
                  <Input
                    value={search}
                    placeholder="Search Requests"
                    className={FIELD_INPUT}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </FilterField>
                <FilterSelect
                  label="Feature Type"
                  value={type}
                  onValueChange={setType}
                  options={toOptions(FEATURE_TYPES)}
                  allLabel="Any Type"
                />
                <FilterSelect
                  label="Impact"
                  value={impact}
                  onValueChange={setImpact}
                  options={toOptions(FEATURE_IMPACTS)}
                  allLabel="Any Impact"
                />
                <FilterSelect
                  label="Status"
                  value={status}
                  onValueChange={setStatus}
                  options={toOptions(FEATURE_STATUSES)}
                  allLabel="Any Status"
                />
                <FilterSelect
                  label="Sort"
                  value={sort}
                  onValueChange={(next) => setSort((next || 'votes') as RoadmapSort)}
                  options={SORT_OPTIONS}
                  allLabel="Most Voted"
                />
              </div>
            )}

            {requests.isLoading ? (
              <div className="flex h-full min-h-32 items-center justify-center">
                <Spinner className="size-6" />
              </div>
            ) : items.length === 0 ? (
              <EmptyState title="No feature requests yet" hint="Use Request a Feature to add the first one." />
            ) : visibleItems.length === 0 ? (
              <EmptyState
                title="No requests match these filters."
                action={
                  <Button variant="outline" className="text-body font-normal" onClick={clearFilters}>
                    Clear Filter
                  </Button>
                }
              />
            ) : (
              <div
                className={cn(
                  'rounded-card border border-border transition-opacity duration-200',
                  exiting && 'opacity-0',
                )}
              >
                <table className="w-full table-fixed border-separate border-spacing-0 text-left">
                  <thead>
                    <tr>
                      <th className={cn(TH, 'w-[88px]')}>Ref</th>
                      <th className={cn(TH, 'w-[76px] text-center')}>Votes</th>
                      <th className={TH}>Request</th>
                      <th className={cn(TH, 'w-[180px]')}>Requested</th>
                      <th className={cn(TH, 'w-[140px]')}>Type</th>
                      <th className={cn(TH, 'w-[130px]')}>Impact</th>
                      <th className={cn(TH, 'w-[140px]')}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleItems.map((item) => (
                      <tr
                        key={item.id}
                        onClick={() => openDetail(item.id)}
                        className={cn(TR, 'h-row cursor-pointer')}
                      >
                        <td className={cn(TD, 'tabular-nums text-muted-foreground')}>{item.reference}</td>
                        <td className={cn(TD, 'text-center')}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleVote(item)
                            }}
                            disabled={vote.isPending && vote.variables?.id === item.id}
                            aria-pressed={item.hasVoted}
                            aria-label={item.hasVoted ? 'Remove your vote' : 'Vote'}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-badge disabled:opacity-50"
                          >
                            <Heart
                              size={14}
                              strokeWidth={1.75}
                              className={cn(
                                'shrink-0 transition-colors',
                                item.hasVoted ? 'fill-error text-error' : 'text-muted-foreground hover:text-foreground',
                              )}
                            />
                            <span className="tabular-nums text-foreground">{item.voteCount}</span>
                          </button>
                        </td>
                        <td className={TD}>
                          <span className="block truncate text-foreground" title={item.title}>
                            {item.title}
                          </span>
                        </td>
                        {/* Requests are often chased by name, so who asked shows on the list. */}
                        <td className={cn(TD, 'text-muted-foreground')}>
                          <span
                            className="block truncate"
                            title={`${item.requestedByName ?? 'Unknown'} · ${formatInstantDate(item.createdAt)}`}
                          >
                            {item.requestedByName ? `${item.requestedByName} · ` : ''}
                            <span className="tabular-nums">{formatInstantDate(item.createdAt)}</span>
                          </span>
                        </td>
                        <td className={cn(TD, 'text-muted-foreground')}>
                          <span className="block truncate">{item.featureType}</span>
                        </td>
                        {/* Plain text, so Status is the only column with colour. */}
                        <td className={cn(TD, 'text-muted-foreground')}>
                          <span className="block truncate">{item.impact ?? '-'}</span>
                        </td>
                        <td className={TD}>
                          <StatusDot tone={STATUS_TONE[item.status] ?? 'neutral'} label={item.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
    </AppSheet>
  )
}
