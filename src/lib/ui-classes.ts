
// The shared Tailwind class recipes.

// Outer padding of every card-section panel, so every section changes together.
export const PANEL_PADDING = 'p-12'

// The separator between resizable panes. The vendored handle paints a solid
// fill, which can't be dashed, so this swaps it for a dashed border and
// recolours the grip without touching resizable.tsx.
export const PANEL_HANDLE =
  'w-0 border-l border-dashed border-separator bg-transparent ' +
  'aria-[orientation=horizontal]:h-0 aria-[orientation=horizontal]:border-l-0 aria-[orientation=horizontal]:border-t ' +
  '[&>div]:bg-separator-grip'

// Section heading: a step down from --text-panel-heading, at normal weight. No
// text-transform, because the strings are already written in title case.
export const PANEL_HEADING = 'text-dialog-heading font-normal'

/**
 * The rule between a panel's heading and its actions, so the title doesn't
 * read as the first control. Sized to the buttons beside it, and a step
 * brighter than --border, which disappears against the page.
 */
export const PANEL_DIVIDER = 'mx-1 h-8 w-px shrink-0 bg-muted-foreground/50'

// The footer action pair for dialogs, drawers and the auth cards, at the 38px
// action height.
export const BUTTON_CANCEL =
  'h-row w-[186px] text-button font-normal hover:border-input-hover dark:hover:border-input-hover'
export const BUTTON_SAVE = 'h-row w-[186px] text-button font-normal border-primary hover:border-primary-hover'

/** The gap between cards in every card grid. The one place to change it. */
export const CARD_GAP = 'gap-6'

// Header-row buttons (New, Filter, Refresh): outlined so a row of them reads
// as controls, not labels, at normal weight and a touch taller than size="sm".
// Button merges className through cn, so text-button wins over sm's own size.
// A page's primary action takes PANEL_BUTTON_PRIMARY instead.
//
// Pair with size="sm" at the call site, because `size` also sets the icon
// size and its CSS beats the size={14} the call sites pass. Without it the
// icon comes out larger than its neighbours'.
export const PANEL_BUTTON = 'h-8 rounded-badge border border-border px-5 text-button font-normal'

/**
 * A panel's one creating or committing action: PANEL_BUTTON filled rather than
 * outlined, so it stands out from the row. Use the Button's default variant
 * for the fill, and size="sm" as with PANEL_BUTTON.
 *
 * `border border-transparent` matters: without a border of its own it would
 * sit 2px smaller than the outlined buttons beside it.
 */
export const PANEL_BUTTON_PRIMARY =
  'h-8 rounded-badge border border-transparent px-5 text-button font-normal'

// ── Status chips ─────────────────────────────────────────────────────────────
// Two dim levels for knocking things back, picked by what is inside.
//
// DIM_BLOCK is for large blocks, where a lighter dim still pulls as much
// attention as the lit one just by being big.
//
// DIM_CONTENT is for anything holding text someone may still read, like a grid
// of cards. At 25% muted text would be unreadable; 45% keeps it legible.
export const DIM_BLOCK = 'opacity-25'
export const DIM_CONTENT = 'opacity-45'

// A faint tint of the tone, the tone as the border, and plain text. The border
// carries the colour so the label stays legible.
//
// text-foreground, not white: it has to invert with the theme.
export const CHIP = 'inline-flex items-center gap-1 rounded-badge border px-2 py-0.5 text-helper text-foreground'

export const CHIP_TONE = {
  error: 'border-error bg-error/15',
  warning: 'border-warning bg-warning/15',
  success: 'border-success bg-success/15',
  info: 'border-info bg-info/15',
  /** No meaning attached: a name, a count, a label. */
  neutral: 'border-border bg-surface-raised',
} as const

// A tag: one of a list of things someone holds (roles, teams, approvers).
// Roomier than a status chip, and the same size wherever it shows.
export const TAG = 'inline-flex items-center gap-1.5 rounded-badge border border-border bg-surface-raised px-3 py-1.5 text-helper text-foreground'

/**
 * A count beside a heading: a lane's card total, a result count.
 *
 * Not a chip: a chip says something about a record and a count says how many
 * there are, so this has no border and uses tabular figures.
 */
export const COUNT_PILL =
  'rounded-pill bg-surface-raised px-2 py-0.5 text-helper text-muted-foreground tabular-nums'
