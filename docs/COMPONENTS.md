# Retained components (step 1, 2026-10-31)

What the cleaned shell keeps, and where it lives, so later steps reuse rather than rebuild. Every field, card and chart below renders with sample data on the dev-only `/dev/showcase` page ([src/routes/dev-showcase.tsx](../src/routes/dev-showcase.tsx)).

## App shell and layout
| Piece | File |
|---|---|
| Left rail, settings and notifications doors, page frame, error boundary mount | [src/components/layout/app-shell.tsx](../src/components/layout/app-shell.tsx) |
| Settings index (one row per admin surface) | [src/components/layout/settings-drawer.tsx](../src/components/layout/settings-drawer.tsx) |
| Notifications index | [src/components/layout/notifications-drawer.tsx](../src/components/layout/notifications-drawer.tsx) |
| Team switcher (top of the rail) and the current-team context | [team-switcher.tsx](../src/components/layout/team-switcher.tsx), [src/context/team-context.tsx](../src/context/team-context.tsx) |
| Teams, New Team, Organisation, Our Legal Entities, Engagement Types and Document Categories settings | [src/components/teams/](../src/components/teams/) |
| Legal entity list and drawer (ours and a client's) | [src/components/legal-entities/](../src/components/legal-entities/) |
| Template list, card, editor pieces (sections, fields, table columns, preview, publish, versions) | [src/components/templates/](../src/components/templates/), [src/routes/template-editor.tsx](../src/routes/template-editor.tsx) |
| Right-hand drawer anatomy (every create/edit surface) | [src/components/shared/app-sheet.tsx](../src/components/shared/app-sheet.tsx) |
| Drill-down trail | [src/components/shared/panel-breadcrumb.tsx](../src/components/shared/panel-breadcrumb.tsx) |
| Page/screen loading, error boundary | [page-loading.tsx](../src/components/shared/page-loading.tsx), [error-boundary.tsx](../src/components/shared/error-boundary.tsx) |
| Theme tokens, type scale, dark/light | [src/index.css](../src/index.css), [src/context/theme-context.tsx](../src/context/theme-context.tsx) |
| Shared Tailwind recipes (buttons, chips, panels, card gap) | [src/lib/ui-classes.ts](../src/lib/ui-classes.ts) |

## Auth
| Piece | File |
|---|---|
| Session, sign-in/out | [src/context/auth-context.tsx](../src/context/auth-context.tsx) |
| Sign-in card frame, fields | [src/components/auth/auth-shell.tsx](../src/components/auth/auth-shell.tsx), [auth-field.tsx](../src/components/auth/auth-field.tsx) |
| Routes: sign in, reset code, invite link, set password, MFA gate, guards | [src/routes/](../src/routes/) (`sign-in`, `forgot-password`, `auth-confirm`, `set-password`, `mfa-gate`, `protected-route`, `landing-redirect`) |
| MFA enrol and challenge | [src/components/mfa/](../src/components/mfa/) |

## Forms and fields
| Piece | File |
|---|---|
| Form chrome: `SelectField`, `FormSection`, `ReadOnlyValue`, `useResetOnOpen`, field classes, footer buttons | [src/components/shared/dialog-form.tsx](../src/components/shared/dialog-form.tsx) |
| Paged form breadcrumb: `PageTrail` | [src/components/shared/page-trail.tsx](../src/components/shared/page-trail.tsx) |
| Left-hand section menu of a drawer: `SectionMenu` | [src/components/shared/section-menu.tsx](../src/components/shared/section-menu.tsx) |
| `FilterField`, filter drawer, `FilterSections`, `CardFilterDrawer` | [src/components/shared/filter-drawer.tsx](../src/components/shared/filter-drawer.tsx) |
| `FilterMultiSelect` (multi-select picker) | [src/components/reports/chart-scaffolding.tsx](../src/components/reports/chart-scaffolding.tsx) |
| Date field, date range field, range calendar | [src/components/shared/date-fields.tsx](../src/components/shared/date-fields.tsx) |
| Phone (E.164) | [src/components/shared/phone-field.tsx](../src/components/shared/phone-field.tsx) |
| Toggle row, tick select, required mark | [toggle-row.tsx](../src/components/shared/toggle-row.tsx), [tick-select.tsx](../src/components/shared/tick-select.tsx), [required-mark.tsx](../src/components/shared/required-mark.tsx) |
| Seamless grid inputs (editable table cells) | [src/components/shared/pricing-grid.tsx](../src/components/shared/pricing-grid.tsx) |
| File drop, attachments list, document details, status chip | [documents-field.tsx](../src/components/shared/documents-field.tsx), [record-documents.tsx](../src/components/shared/record-documents.tsx), [document-details-drawer.tsx](../src/components/shared/document-details-drawer.tsx), [document-status-chip.tsx](../src/components/shared/document-status-chip.tsx) |
| AI text polish button | [ai-polish.tsx](../src/components/shared/ai-polish.tsx) |
| Validation | `react-hook-form` + `zod` (sign-in, bug and feature forms); inline invalid states via `FIELD_INVALID_*` |

## Cards and lists
| Piece | File |
|---|---|
| Card frame, header buttons, confirm helper | [src/components/shared/entity-card.tsx](../src/components/shared/entity-card.tsx) |
| Metrics band, stat bar (status bands), status dot, field row | [metrics-band.tsx](../src/components/shared/metrics-band.tsx), [stat-bar.tsx](../src/components/shared/stat-bar.tsx), [status-dot.tsx](../src/components/shared/status-dot.tsx), [field-row.tsx](../src/components/shared/field-row.tsx) |
| Skeletons and the add-card slot | [src/components/shared/card-skeletons.tsx](../src/components/shared/card-skeletons.tsx) |
| Fold all, hide inactive | [fold-all-button.tsx](../src/components/shared/fold-all-button.tsx), [hide-inactive-button.tsx](../src/components/shared/hide-inactive-button.tsx) |
| Infinite card grid, grid capacity, card folds, card removal | [use-infinite-list.ts](../src/hooks/use-infinite-list.ts), [use-grid-capacity.ts](../src/hooks/use-grid-capacity.ts), [use-card-density.ts](../src/hooks/use-card-density.ts), [use-card-removal.ts](../src/hooks/use-card-removal.ts) |
| Table recipe (read-only and editable grids), pager | [table-chrome.ts](../src/components/shared/table-chrome.ts), [pager.tsx](../src/components/shared/pager.tsx) |
| Empty state, alert banner, confirm dialog | [empty-state.tsx](../src/components/shared/empty-state.tsx), [alert-banner.tsx](../src/components/shared/alert-banner.tsx), [confirm-dialog.tsx](../src/components/shared/confirm-dialog.tsx) |
| Domain cards and panels kept for later steps | `components/clients/*`, `components/engagements/*`, `components/people/*`, `components/documents/document-card.tsx` |

## Charts
| Piece | File |
|---|---|
| Chart card, frame, expand, card filter popover | [src/components/reports/chart-scaffolding.tsx](../src/components/reports/chart-scaffolding.tsx) |
| Click-to-pin plumbing | [src/components/shared/chart-panels.tsx](../src/components/shared/chart-panels.tsx) |
| Templates (props-driven, the original look): line, line with reference lines, area, stacked area, horizontal bar, stacked bar, funnel, donut, timeline | [src/components/charts/templates/](../src/components/charts/templates/) |
| Real-data example (clients by industry) | [src/components/reports/charts/clients-by-industry-chart.tsx](../src/components/reports/charts/clients-by-industry-chart.tsx) |
| Palette (identity series and status hues) | [src/lib/chart-palette.ts](../src/lib/chart-palette.ts) |
| Chart math and filters | [chart-math.ts](../src/lib/chart-math.ts), [chart-filters.ts](../src/lib/chart-filters.ts), [saved-filters.ts](../src/lib/saved-filters.ts) |
| Dashboard grid and its layout persistence (for the Step 10 dashboard) | [dashboard-grid.tsx](../src/components/shared/dashboard-grid.tsx), [use-dashboard-layout.ts](../src/hooks/use-dashboard-layout.ts) |

## Data and utilities
| Piece | File |
|---|---|
| Edge Function calls (`invokeQuery`, `invokeMutation`, signed uploads) | [src/lib/api/invoke.ts](../src/lib/api/invoke.ts) |
| Query keys, query client, realtime invalidation | [query-keys.ts](../src/lib/query-keys.ts), [query-client.ts](../src/lib/query-client.ts), [use-realtime-invalidation.ts](../src/hooks/use-realtime-invalidation.ts) |
| Permissions (`can`) | [src/hooks/use-permissions.ts](../src/hooks/use-permissions.ts) |
| Errors in place, toasts | [notify.ts](../src/lib/notify.ts), [mutation-error.ts](../src/lib/mutation-error.ts) |
| Formatting (dates, currency, money inputs) | [src/lib/format.ts](../src/lib/format.ts) |
| Preferences (consent-gated storage, sync to the account) | [storage-consent.ts](../src/lib/storage-consent.ts), [preference-sync.ts](../src/lib/preference-sync.ts), [use-preference-state.ts](../src/hooks/use-preference-state.ts) |
| shadcn primitives (vendored) | [src/components/ui/](../src/components/ui/) |
