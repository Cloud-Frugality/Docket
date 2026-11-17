# Step 1 inventory: KEEP / REMOVE / UNSURE

Spec step 1.1. **Resolved and carried out 2026-10-31.** The owner's answers to Q1 to Q9:

1. People merged into one `profiles` row per login (invite-only, no person without a login).
2. AI text polish kept in full (button, Text Assistance drawer, `ai_administration`, `ai_settings`).
3. Chart look kept as props-driven templates in `src/components/charts/templates/`, shown on `/dev/showcase`.
4. Line manager and country dropped from people.
5. Engagement administrators kept (now `profile_id`), edited in the engagement drawer.
6. Audit log removed (table, writes, history drawers).
7. People's files dropped.
8. RLS on, Edge Functions only, for step 1; per-team policies in Step 2.
9. Old docs, audits, plans and decision files deleted.

Changes beyond the table below: the RBAC entity `Resources` is now `People`; the Clients and Engagements drill stops at the engagement (a card opens its drawer, the seats level is gone); engagement cards lost their metrics band; Default Layouts left Settings until a dashboard exists; `exceljs` and `react-resizable-panels` uninstalled.

The original inventory follows for reference.

Sources: the files in this folder, plus READ-ONLY catalog queries against the old Supabase project (`ocesnkhpmoczwrodgwqe`). Live has 46 tables and 135 applied migrations; the repo has 153 migration files. Names do not line up one-to-one (e.g. `holidays` exists live with no migration of that name), so the reference schema will be generated from the LIVE catalog for the kept tables, not replayed from the files.

Ownership decisions already made (2026-10-31): Opportunities, Timesheets + Approvals, AI administration, feature flags, Holidays / Working Calendar and bulk import go. Documents, bug reports, feature requests, RBAC, MFA, invite-only sign-in and password reset stay.

---

## 1. Routes / pages

| Route | File | What it does | Verdict |
|---|---|---|---|
| `/sign-in` | routes/sign-in.tsx | Email + password sign in | KEEP |
| `/forgot-password` | routes/forgot-password.tsx | 6-digit reset code flow | KEEP |
| `/auth/confirm` | routes/auth-confirm.tsx | Invite / link landing (spends token on press) | KEEP |
| `/set-password` | routes/set-password.tsx | Set password after invite/reset | KEEP |
| (gate) | routes/mfa-gate.tsx | Mandatory MFA enrol/challenge | KEEP |
| (gate) | routes/protected-route.tsx | RequireAuth, RequirePermission, RequireFeature | KEEP (drop RequireFeature) |
| `/` | routes/landing-redirect.tsx | Role's landing page | KEEP, plus a new placeholder home page |
| `/clients/...` | routes/clients.tsx | Clients > engagements > seats drill | KEEP (drill stops at engagements) |
| `/engagements/...` | routes/engagements.tsx | All Engagements | KEEP (no seats level) |
| `/documents` | routes/documents.tsx | Documents register | KEEP (drop deal files) |
| `/workforce` | routes/workforce.tsx | People + their logins | KEEP (strip resourcing, see Q1) |
| `/reports` | routes/reports.tsx | Resource Overview dashboard | REMOVE |
| `/opportunities`, `/opportunities/archive`, `/opportunity-overview` | routes/opportunit*.tsx | Pipeline board, archive, sales charts | REMOVE |
| `/timesheets`, `/timesheet-overview`, `/approvals` | routes/timesheet*.tsx, approvals.tsx | Time logging, time charts, approvals | REMOVE |
| `/access-roles` | (redirect) | Old link redirect | KEEP |
| `/dev/showcase` | new | Dev-only page rendering every kept field, card and chart (spec 1.4) | NEW |

## 2. Components

### Layout / shell
| File | Verdict | Note |
|---|---|---|
| layout/app-shell.tsx | KEEP, trim | Rail entries for removed pages, AI/Features/Working Calendar/Bulk Actions rows and their drawers go |
| layout/settings-drawer.tsx | KEEP | |
| layout/notifications-drawer.tsx | KEEP | Only "Expiring Rate Cards" survives (timesheet + opportunity approval rows go) |
| shared/app-sheet.tsx, alert-banner, error-boundary, page-loading, empty-state, panel-breadcrumb, privacy-drawer | KEEP | |
| context/auth-context.tsx, theme-context.tsx | KEEP | |

### Auth / MFA
| File | Verdict |
|---|---|
| auth/auth-shell.tsx, auth-field.tsx, login2.webp | KEEP |
| mfa/mfa-card.tsx, mfa-challenge.tsx, mfa-enroll.tsx | KEEP |

### Form / field components
| File | Verdict | Note |
|---|---|---|
| shared/dialog-form.tsx, filter-drawer.tsx, date-fields.tsx, phone-field.tsx, required-mark.tsx, toggle-row.tsx, tick-select.tsx, field-row.tsx | KEEP | |
| shared/documents-field.tsx, document-details-drawer.tsx, document-status-chip.tsx, record-documents.tsx | KEEP | Documents |
| shared/pricing-grid.tsx | KEEP | Used by the rate-card editor |
| shared/table-chrome.ts, pager.tsx | KEEP | Generic table |
| shared/confirm-dialog.tsx | KEEP | |
| shared/ai-polish.tsx, ai-settings-drawer.tsx | REMOVE (see Q2) | Used in bug, feature, client and engagement dialogs |
| shared/skillset-drawer.tsx, skillset-matrix.tsx | REMOVE | Skills are resourcing |
| shared/feature-flags-drawer.tsx, feature-gate.tsx | REMOVE | Gated content is removed or ungated |
| shared/holidays-drawer.tsx | REMOVE | |
| shared/bulk-actions-drawer.tsx, import-review-drawer.tsx | REMOVE | |
| shared/audit-history-drawer.tsx | KEEP | Generic history (see Q6) |

### Cards / lists
| File | Verdict | Note |
|---|---|---|
| shared/entity-card.tsx, metrics-band.tsx, stat-bar.tsx, status-dot.tsx, card-skeletons.tsx, fold-all-button.tsx, hide-inactive-button.tsx | KEEP | card-skeletons loses the seat/deal/resource skeletons |
| clients/client-card.tsx, clients-panel.tsx, create-client-dialog.tsx, client-documents.tsx, panel-shared.ts | KEEP | |
| clients/engagements-panel.tsx | KEEP, trim | Cost-structure entry and money metrics go |
| engagements/engagement-card.tsx, create-engagement-dialog.tsx, engagement-documents.tsx | KEEP, trim | Rate card / budget / timesheet toggle / seat money go |
| documents/document-card.tsx | KEEP | |
| features/request-feature-dialog.tsx, roadmap-drawer.tsx, feature-request-documents.tsx | KEEP | |
| bugs/log-bug-dialog.tsx | KEEP | |
| access-roles/* (4 files) | KEEP | |
| resources/resource-card.tsx, resource-drawer.tsx, resource-documents.tsx | KEEP, trim | Becomes the person card/drawer (Q1). Allocation cell, rate-card picker and skills go |
| resources/rate-card-drawer.tsx | KEEP | Rate card admin (strip skills-per-grade) |
| resources/rate-card-picker.tsx | REMOVE | Picks a card for a person |
| resources/allocation-detail-cell.tsx, talent-dashboard.tsx | REMOVE | |
| clients/allocation-panel.tsx, engagements/allocation-card.tsx, edit-allocation-dialog.tsx, cost-structure-drawer.tsx, find-resource-dialog.tsx | REMOVE | Seats / allocation |
| engagements/engagement-insights-dialog.tsx, clients/client-dashboard.tsx | REMOVE | Resourcing charts |
| opportunities/** (31 files) | REMOVE | |
| timesheets/** (20 files) | REMOVE | |

### Charts
| File | Verdict | Note |
|---|---|---|
| ui/chart.tsx, reports/chart-scaffolding.tsx, shared/chart-panels.tsx, shared/dashboard-grid.tsx, shared/insights-drawer.tsx | KEEP | Scaffolding loses its seat/assignment filters (Q3) |
| reports/charts/clients-by-industry-chart.tsx | KEEP | Its data (clients) survives |
| reports/charts/* other 5, reports/gantt-chart.tsx, delivery-timeline-chart.tsx | REMOVE (see Q3) | Wired to seats/assignments |
| clients/charts/* (8), client-level-charts.tsx | REMOVE (see Q3) | Engagement money / staffing |
| resources/charts/* (5) | REMOVE (see Q3) | Capacity / mix |
| reports/charts.tsx barrel | KEEP, trim | |

### `src/components/ui/*` (shadcn, vendored)
All KEEP. Unused ones stay because they're vendored.

## 3. Hooks, API and lib

| KEEP | REMOVE |
|---|---|
| hooks: use-access-roles, use-bugs, use-card-density, use-card-removal, use-clients, use-dashboard-layout, use-documents, use-draft-filters, use-engagements (trim), use-feature-requests, use-grid-capacity, use-infinite-list, use-invalidating-mutation, use-mobile, use-paginated-list, use-permissions, use-preference-state, use-rate-cards (trim), use-realtime-invalidation (trim map), use-resources (trim, Q1) | hooks: use-ai, use-assignments, use-feature-flags, use-opportunities, use-running-timer, use-timesheets |
| api: access-roles, bugs, clients, documents, engagements (trim), feature-requests, invoke, preferences, rate-cards, resources (trim) | api: ai, feature-flags, opportunities, timesheets |
| lib: activity-math, auth-link, chart-filters, chart-palette, chunk-load, constants (trim), diagnostics, document-types, email, format, mutation-error, notify, phone, preference-keys, preference-sync, query-client, query-keys (trim), rate-cards (trim), saved-filters, storage-consent, supabase, ui-classes, utils, view-transition | lib: allocation, candidate-ranking, gantt, import-spec, opportunity-math, spreadsheet, csv, timesheet-export |
| lib: chart-math (only what kept charts use, Q3) | |
| types/entities.ts (trim) | |

## 4. Database (live project, read-only view)

### Tables
| Table | Rows | Verdict | Note |
|---|---|---|---|
| auth_profiles | 1 | KEEP (Q1) | Login status, expiry |
| resources | 28 | KEEP as people (Q1) | Drop: resource_type, availability_percentage, resource_level, resource_team, resource_role, rate_card_* (5), ai_polish_on_save. Line manager and country: Q4 |
| access_roles, access_role_permissions, user_access_roles | | KEEP | Permission entities trimmed (see below) |
| clients | 16 | KEEP | Owner columns point at people |
| engagements | 18 | KEEP, trim | Drop: rate_card_id, cost_structure_saved_at, allow_timesheets |
| engagement_administrators | 17 | UNSURE (Q5) | Drives "Own" scope on engagements |
| rate_cards, rate_card_entries | 4 / 191 | KEEP | |
| client_documents, engagement_documents, feature_request_documents | | KEEP | |
| resource_documents | 0 | UNSURE (Q7) | People's personal files |
| bug_reports, feature_requests, feature_request_votes | | KEEP | |
| audit_log | 482 | KEEP (Q6) | |
| user_preferences, preference_defaults | | KEEP | Synced layouts/folds |
| rate_limit_buckets | | KEEP | |
| engagement_resource_assignments, assignment_segments, engagement_assignment_mapping, engagement_extras, resource_skills, rate_card_entry_skills, amazon_connect_skills | | REMOVE | Seats, ledger, skills |
| engagement_tasks | 38 | REMOVE | Timesheet tasks |
| opportunities, opportunity_* (9 tables), opportunity_documents | | REMOVE | |
| timesheets, time_entries, time_entry_decisions, timesheet_hidden_engagements | | REMOVE | |
| holidays, work_schedule | | REMOVE | |
| ai_settings | | REMOVE | |
| feature_flags | | REMOVE | |

### Views, functions, triggers
| Object | Verdict |
|---|---|
| view document_register | KEEP (drop deal branch) |
| handle_new_auth_user (auth.users trigger), notify_invalidate (+ its triggers on kept tables), audit_log_immutable, rls_auto_enable, rate_limit_take, caller_permission_levels, other_active_administrators, replace_role_permissions, replace_user_roles, verified_mfa_users, purge_unverified_mfa_factors, disable_expired_users, activity_summary, save_rate_card, sync_feature_request_vote_count, archive_engagement | KEEP (archive_engagement loses its seat closing) |
| replace_engagement_administrators | per Q5 |
| app_today | KEEP only if something kept needs it (rate-card "in force" uses it) |
| assign_seat, close_open_segments, delete_seat, disable_seats, save_assignments, save_cost_structure, vacate_resource_seats, replace_resource_skills, seed_engagement_tasks, set_engagement_resource_assignments_updated_at, timesheet_engagement_hours, replace_time_entry, opportunity_note_thread_guard, opportunity_stage_entered, replace_note_tags, replace_opportunity_tags | REMOVE |
| set_resources_updated_at | KEEP (renamed with the people table) |

### RLS
Live RLS is "deny all to clients" (RLS on everywhere, only 4 policies). The browser never touches tables; Edge Functions use the service key and check RBAC. The spec asks for "RLS on every table" with real policies (Step 2+). For step 1 I'll keep the current pattern (RLS on, no client policies), since the app has no direct table access. See Q8.

### Storage buckets
KEEP: bug-screenshots, client-documents, engagement-documents, feature-request-documents. REMOVE: opportunity-documents. resource-documents per Q7.

### RBAC permission entities
KEEP: Clients, Engagements, Documents, Rate Cards, Bug Reports, Feature Requests, Users & Access Roles, Resources (renamed per Q1).
REMOVE: Assign Resource, Cost Structure, Features, Holidays, Opportunities, Opportunity Approvals, Reports, Resource Templates, Skillsets, Timesheets, Timesheet Approvals.

## 5. Edge Functions

| Function | Verdict | Note |
|---|---|---|
| access_role_administration | KEEP | |
| bug_administration, feature_request_administration | KEEP | |
| client_administration | KEEP | |
| document_administration | KEEP, trim | Drop deal files |
| preference_administration | KEEP | |
| rate_card_administration | KEEP, trim | `assign` (card to a person) goes |
| resource_administration | KEEP, trim | `save_skill_mappings`, `bulk_create` go; rate-card follow goes |
| engagement_administration | KEEP, trim | Seats, cost structure, find_resources, assignment report go (3 of 4 sibling modules) |
| opportunity_administration | REMOVE | |
| timesheet_administration | REMOVE | |
| ai_administration | REMOVE (Q2) | |

`_shared`: KEEP aal, audit, audit-vocabulary, cors, display-names, document-handlers, document-rules, documents, engagement-rules (trim), env, http, jwt, paging, permissions, rate-limit, serve, service-client, validation, vocabularies (trim), app-date (if Q: rate cards need it). REMOVE ai-client, ai-prompts, booking, candidate-matching, holiday-observance, opportunities, opportunity-analytics, rate-resolution, segments, skill-scoring, timesheet-analytics, timesheet-rules, working-days.

## 6. Dependencies

| Package | Used by | Verdict |
|---|---|---|
| react, react-dom, react-router, @tanstack/react-query, @supabase/supabase-js, react-hook-form, @hookform/resolvers, zod, radix-ui, lucide-react, sonner, clsx, tailwind-merge, class-variance-authority, tailwindcss, @tailwindcss/vite, tw-animate-css, date-fns, react-day-picker | Everywhere | KEEP |
| recharts | Charts | KEEP |
| react-grid-layout | dashboard-grid | KEEP (Step 10 dashboard) |
| react-resizable-panels | insights-drawer (ui/resizable) | KEEP if insights-drawer stays (Q3) |
| exceljs | Bulk import + timesheet export | REMOVE |
| dev: vite, vitest, typescript, oxlint, shadcn, @vitejs/plugin-react, @types/* | Tooling | KEEP |

## 7. Tests, scripts, docs, other

| Item | Verdict |
|---|---|
| tests for removed modules (allocation, booking, candidate-*, gantt, holiday-*, import-spec, opportunit*, rate-resolution, segments, skill-scoring, spreadsheet, timesheet-*, approval-status, qualification-gate, ai-prompts, csv) | REMOVE |
| all other tests, tests/fixtures.ts (trim) | KEEP |
| scripts/deploy-fn.mjs, check-fn.mjs, check-migrations.mjs | KEEP (now need SUPABASE_PROJECT_REF) |
| supabase/migrations/* (153) | REMOVE, replaced by fresh migrations |
| supabase/config.toml header (TimeCamp notes) | KEEP, rewrite header |
| docs: audit-4.0, audit-5.0, consistency-audit, visual-audit, go-live-checklist, historical-reporting-plan, ideas, mathematics-decisions, timesheets-plan, timesheets-review, opportunities-roadmap.md (root) | REMOVE (Q9) |
| docs/decisions: opportunities.md, timesheets.md, data-and-ledger.md | REMOVE |
| docs/decisions: build, edge-functions, identity-and-access, rate-cards, reporting, settings-and-admin, ui-conventions; rbac-plan.md; browser-debugging.md | KEEP, trim |
| README.md, CLAUDE.md | REWRITE at end of step 1 |
| `.env` | Still points at the OLD project. Change it once the new project exists. Until then I will NOT run the app or tests against it, because the app writes |

---

## Questions to resolve UNSURE rows

**Q1. The person record.** Today a person is a `resources` row (name, email, optional `user_id`) plus an `auth_profiles` row (login status/expiry). Since sign-up stays invite-only, every person will have a login. Pick one:
- (a) Recommended: merge both into one `profiles` table keyed by `auth.users.id` (full_name, email, status, expires_at, created_at, created_by, country_code). The Workforce screen keeps its look, the "Platform Access" switch becomes disable/enable, and there's no person-without-login state.
- (b) Keep two tables, renamed `people` (stripped of resourcing) and `profiles`, so a person can still exist without a login.

**Q2. Text polish.** "AI admin remove": does that mean only the Text Assistance settings drawer, or also the polish button in the bug, feature, client and engagement dialogs (and the `ai_administration` function)? Step 6 will add its own AI function later.

**Q3. Charts.** Almost every chart file is wired to seats. For the showcase and Step 10, should I:
- (a) Recommended: keep the scaffolding plus clients-by-industry, delete the resourcing charts, and have the showcase render one bar, line, area, pie and timeline example on sample data?
- (b) Convert a few existing charts (e.g. the gantt, demand line, budget burn) into data-agnostic components so their look is preserved exactly?

**Q4. People columns.** Line manager and country: keep or drop? Neither is resourcing as such.

**Q5. Engagement administrators.** These name the people who administer an engagement, and they drive "Own" scope in RBAC. Keep them (Step 2's team roles may replace them), or drop them now?

**Q6. Audit log.** Keep (history drawer on clients, engagements, users)? I assume yes.

**Q7. People's files** (`resource_documents`). Keep or drop?

**Q8. RLS.** OK to keep the current "RLS on, Edge Functions only" pattern for step 1, with spec-style per-team policies added in Step 2?

**Q9. Old docs.** OK to delete the audits, plans and opportunity/timesheet decision files listed in section 7?
