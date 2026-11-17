// The shared data-table look. Tables use border-separate so the sticky
// header keeps its rules while scrolling. TABLE_TD has no vertical padding
// because row density differs by surface, so each call site adds its own.
// The last body row drops its bottom rule so it doesn't double up with the
// wrapper's border.
export const TABLE_TH =
  'sticky top-0 z-10 h-row border-b border-l border-border bg-card px-3 text-left align-middle text-label font-normal text-foreground first:border-l-0'
// tabular-nums on every cell so numeric columns line up without each call
// site remembering which columns hold figures.
export const TABLE_TD =
  'border-b border-l border-border px-3 align-middle text-label tabular-nums first:border-l-0 [tbody_tr:last-child>&]:border-b-0'
export const TABLE_TR = 'bg-background transition-colors hover:bg-row-hover'

// Pricing grids are border-collapse tables of editable cells, which need
// crisp single lines where the cells meet. Read-only tables above use
// border-separate so a sticky header keeps its rules. Alignment, width and
// padding come from the call site through cn().
export const GRID_TH =
  'h-row border-b border-l border-border bg-card px-3 text-left align-middle font-normal first:border-l-0'

/** Sticky wrapper for a GRID_TH row. z-20 so popovers and select triggers
 *  in the grid don't paint over it. */
export const GRID_THEAD = 'sticky top-0 z-20'

/** An empty-table message as a row, since an EmptyState would put a box
 *  inside a box. Give it a colSpan covering every column. */
export const TABLE_EMPTY = 'px-4 py-10 text-center text-body text-muted-foreground'
