# Retained components (step 1, 2026-10-31)

What the cleaned shell keeps, and where it lives, so later steps reuse rather than rebuild.

## App shell and layout
| Piece | File |
|---|---|
| Left rail, settings and notifications doors, page frame, error boundary mount | [src/components/layout/app-shell.tsx](../src/components/layout/app-shell.tsx) |
| Settings index (one row per admin surface) | [src/components/layout/settings-drawer.tsx](../src/components/layout/settings-drawer.tsx) |
| Team switcher (top of the rail) and the current-team context | [team-switcher.tsx](../src/components/layout/team-switcher.tsx), [src/context/team-context.tsx](../src/context/team-context.tsx) |
| Teams, New Team, Organisation, Our Legal Entities, Engagement Types and Document Categories settings | [src/components/teams/](../src/components/teams/) |
| Legal entity list and drawer (ours and a client's) | [src/components/legal-entities/](../src/components/legal-entities/) |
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
| File drop, attachments list, document details, status chip | [documents-field.tsx](../src/components/shared/documents-field.tsx), [record-documents.tsx](../src/components/shared/record-documents.tsx), [document-details-drawer.tsx](../src/components/shared/document-details-drawer.tsx), [document-status-chip.tsx](../src/components/shared/document-status-chip.tsx) |
| Validation | `react-hook-form` + `zod` (sign-in, bug and feature forms); inline invalid states via `FIELD_INVALID_*` |

## Cards and lists
| Piece | File |
|---|---|
| Card header buttons (`CardHeaderButton`) | [src/components/shared/entity-card.tsx](../src/components/shared/entity-card.tsx) |
| Status dot | [status-dot.tsx](../src/components/shared/status-dot.tsx) |
| Table recipe (read-only and editable grids) | [table-chrome.ts](../src/components/shared/table-chrome.ts) |
| Empty state, alert banner, confirm dialog | [empty-state.tsx](../src/components/shared/empty-state.tsx), [alert-banner.tsx](../src/components/shared/alert-banner.tsx), [confirm-dialog.tsx](../src/components/shared/confirm-dialog.tsx) |
| Domain cards and panels kept for later steps | `components/clients/*`, `components/engagements/*`, `components/people/*`, `components/documents/document-card.tsx` |

## Charts
| Piece | File |
|---|---|
| Chart card, expand, empty chart | [src/components/reports/chart-scaffolding.tsx](../src/components/reports/chart-scaffolding.tsx) |
| Tooltip panel | [src/components/shared/chart-panels.tsx](../src/components/shared/chart-panels.tsx) |
| Donut template (Home) | [src/components/charts/templates/donut-chart.tsx](../src/components/charts/templates/donut-chart.tsx) |
| Palette (identity series) | [src/lib/chart-palette.ts](../src/lib/chart-palette.ts) |
| Chart math | [chart-math.ts](../src/lib/chart-math.ts) |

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
