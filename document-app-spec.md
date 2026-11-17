# Document Generation App — Build Specification

This document is the working brief for building a standardised document generation app with approvals and retrieval. It is written for Claude Code. Read it in full before starting any step. Work through the steps in order; do not start a later step until the earlier one is confirmed working.

The app is derived from an existing React + Supabase internal resource management app. Step 0 sets up an isolated copy with its own Supabase project. Step 1 strips that copy down to a reusable shell. Everything from Step 2 onward builds the new product on that shell.

The original repository and the original Supabase project must never be modified. All work happens in the copy and in the new Supabase project.

Working rules for the whole build:

- Before deleting or restructuring anything, list what will be removed and what depends on it, and confirm before proceeding. Never silently drop code or tables.
- Keep the existing visual design system intact: layout, left nav, cards, form controls, field styling, chart components and theming are to be preserved exactly as they are. New screens must use the same components and conventions.
- Keep authentication, session handling and the Supabase client setup as they are.
- Every table gets Row Level Security. The database is the control; the UI only reflects it.
- Use plain, readable code. Prefer a small number of well-named tables over clever abstractions.
- Commit after each step with a clear message.

---

## Step 0 — Isolated copy and new Supabase project

Goal: a working copy of the code base with no git history, pointed at a brand-new, empty Supabase project, so nothing done here can affect the resource management app.

Some of this is done by the user; Claude Code should confirm each item is in place before starting Step 1.

0.1 The user copies the existing project folder to a new folder and deletes the `.git` directory inside the copy. Claude Code works only in this copy. Verify there is no `.git` directory before proceeding.

0.2 The user creates a new Supabase project. Claude Code updates the copy's environment files with the new project URL and anon key, and removes any reference to the old project (hard-coded URLs, project refs in `supabase/config.toml`, CI secrets, seed scripts).

0.3 Reference schema. The user exports from the old Supabase project the SQL for `profiles` (and any related user tables), the trigger that creates a profile on sign-up, the client, engagement/opportunity and rate table schemas with their RLS policies, and any auth configuration (providers, redirect URLs, email templates). Save it as `docs/reference-schema.sql`. This is reference material only; it is never run against the old project and is used to write fresh migrations in Step 1. If the file is missing, ask for it rather than guessing the schema.

0.4 The new Supabase project starts empty. The schema history begins again with fresh migrations in `supabase/migrations/`. No migration in this repo may reference or drop objects from the old project.

0.5 Users do not carry across. Everyone registers again on the new project; this is expected.

0.6 Once Step 1 is complete and verified, initialise git (`git init`), commit everything as "Initial commit — cleaned shell", and push to a new, blank GitHub repository the user creates. Do not push before Step 1 is verified.

---

## Step 1 — Clean the code base

Goal: reduce the copied app to a clean shell containing only the pieces the new app needs, with nothing resourcing-related left behind.

### 1.1 Inventory first

Before changing anything, produce an inventory of the current code base:

- Every route/page and what it does
- Every component, grouped as: layout (nav, shell, header), form/field components, card components, chart components, data-fetching hooks, domain components (opportunities, resources, allocation, pipeline, etc.)
- Every Supabase table, view, function, trigger and RLS policy
- Every Edge Function
- Every third-party dependency and which part of the app uses it

Present this inventory as a table marked KEEP / REMOVE / UNSURE and wait for confirmation before deleting. Anything marked UNSURE must be resolved before proceeding.

### 1.2 Keep

- Authentication, in full: sign-in, registration/sign-up, email verification, password reset and change-password, session persistence, protected routes, the auth context/hook, and any invite flow
- User management inside the app: the users/workforce screens that list users, show their details, let an admin edit them, activate/deactivate or invite them, and assign roles. Keep the screens, components and the `profiles` schema behind them. Only the parts of these screens that relate to resourcing (skills, rates, capacity, availability, allocations, cost centres and similar) are removed; the user record and its administration remain. These screens become the basis for team membership and role management in Step 2.
- Clients: the client tables, screens, forms and list/detail pages. Keep as-is; Step 3 adapts them.
- Engagements (or the equivalent concept in the old app, e.g. projects or won opportunities): the tables, screens and forms for the engagement itself. Remove only the resourcing attached to them (assignments, allocations, capacity, pipeline stages tied to sales). If engagements in the old app are only reachable through the opportunity pipeline, keep the engagement record and give it a direct route; the pipeline itself goes.
- Rate tables / rate cards: the tables, admin screens and forms for roles, grades and rates. Keep as-is; Step 9 adapts them. Remove any linkage from rates to people allocation.
- Supabase client configuration and environment variable handling (re-pointed to the new project in Step 0)
- App shell: left navigation component, header, page container, responsive layout
- Theming: colours, typography, spacing tokens, dark/light handling if present
- Form system: all field components (text, number, date, select, multi-select, textarea, toggle, file input, etc.), form layout, validation approach, error display, the way forms are composed. The look and behaviour of forms and fields must remain exactly as they are now.
- Card components and any list/grid patterns built on them
- Chart components and their styling (these will be reused for the dashboard)
- Generic utilities: date formatting, currency formatting, API error handling, toast/notification system, modal/dialog, confirmation dialog, loading and empty states
- Any generic table/data-grid component
- Build tooling, linting, testing setup

### 1.3 Remove

- Pipeline and sales-stage functionality: stage boards, probability, forecasting, win/loss tracking. The engagement/opportunity record itself is kept (see 1.2); the sales process around it goes.
- All resource, people-allocation, capacity, availability and utilisation functionality
- Any dashboards, charts or widgets whose data comes from the removed domains (keep the chart components themselves, remove the data wiring)
- Domain-specific filters and filter panes tied to the removed domains
- Database objects belonging to the removed domains are simply not recreated. Because the new Supabase project is empty, there is nothing to drop: write fresh migrations that create only the kept schema (`profiles`, the sign-up trigger, user management tables, clients, engagements, rate tables) based on `docs/reference-schema.sql`, with RLS. The reference schema export in Step 0.3 must therefore also include the client, engagement and rate table SQL. Remove the old migration files from the copy so the migration history starts clean. Never write a migration that drops anything in the old project.
- Edge Functions belonging to the removed domains
- Seed data for the removed domains
- Dependencies used only by removed code
- Navigation entries, routes and any remaining imports pointing at removed code

### 1.4 Result

After cleaning, the app must:

- Build and run with no errors or warnings about missing modules
- Allow a new user to register on the new Supabase project, verify, sign in, reset a password, and see an empty shell with the left nav and a placeholder home page
- Show the users/workforce admin screens working against the new project, with resourcing fields gone and the retained styling unchanged
- Have a storybook-style or simple internal page (dev-only) that renders every retained form field, card and chart component with sample data, so the preserved design can be verified visually
- Have a `profiles` table (or equivalent) linked to `auth.users` with at minimum: id, full name, email, created at

Record the final list of retained components and their file locations at the top of `docs/COMPONENTS.md` so later steps know what to reuse.

---

## Step 2 — Organisation, teams, roles

### 2.1 Concepts

- One **organisation** (single-tenant for now; keep an `organisation_id` column on major tables so multi-tenant is possible later without a rewrite).
- **Teams** within the organisation (e.g. CX & Design, Marketing, HR). A user can belong to several teams.
- **Roles** are per team: `member` or `team_admin`.
- **Global admin** is an organisation-level flag on the profile, not a team role. A global admin sees everything, can create organisation-wide templates, can edit any team's templates, and can assign templates to teams.
- The current team is a context the user selects from a switcher at the top of the left nav. It controls which team new items are created in and the default filter on lists. It does not restrict visibility; visibility is governed by RLS.
- Global admins and users with multiple teams get an "All teams" option in the switcher.

### 2.2 Tables

```
organisations        id, name, created_at
teams                id, organisation_id, name, description, created_at
team_members         id, team_id, user_id, role ('member' | 'team_admin'), created_at
                     unique (team_id, user_id)
profiles             + is_global_admin boolean default false
```

### 2.3 RLS and helpers

Create SQL helper functions:

- `is_global_admin()` — returns true if the current user's profile has the flag
- `my_team_ids()` — returns the set of team ids the current user belongs to
- `is_team_admin(team_id)` — true if the user is team_admin of that team or a global admin

General policy pattern for team-owned tables:

- SELECT: `is_global_admin() OR team_id IN (my_team_ids())`
- INSERT/UPDATE/DELETE: as appropriate per table, using `is_team_admin(team_id)` for admin-only operations

### 2.4 UI

- Team switcher at the top of the left nav, persisted in app state and local storage
- Admin screens: manage teams (global admin), manage members and roles within a team (team admin). Build these onto the retained users/workforce screens rather than creating a parallel set: a user's detail page shows their teams and role per team, and a team page lists its members.
- Global admin settings page: organisation name, list of teams, list of global admins

---

## Step 3 — Clients, engagements, engagement types

### 3.1 Concepts

- **Clients** are organisation-level, not team-level. The same client will have documents from more than one team (an MSA from one, SOWs from another). Teams own documents, not clients.
- **Engagements** belong to a client and have an owning team and an engagement type.
- **Engagement types** are an organisation-level reference list maintained by global admins: Professional Services, Managed Services, Time and Materials, and so on.
- Some documents belong to neither a client nor an engagement (job profiles, marketing material). This is handled in Step 4 by making those links optional on the document.

### 3.2 Tables

The client and engagement tables and screens were retained in Step 1. Adapt them to the shape below rather than rebuilding: add the missing columns (`team_id`, `engagement_type_id`, `organisation_id`), rename where the old names differ, and drop columns that only served resourcing or the sales pipeline. Before dropping any column, list it and confirm. Keep the existing forms and pages and extend them.

```
clients              id, organisation_id, name, short_name, registration_number,
                     industry, primary_contact_name, primary_contact_email,
                     notes, created_by, created_at, updated_at
engagement_types     id, organisation_id, name, description, sort_order, is_active
engagements          id, client_id, team_id, engagement_type_id, name, reference,
                     status ('prospective' | 'active' | 'closed'),
                     start_date, end_date, description,
                     created_by, created_at, updated_at
```

### 3.3 RLS

- clients: readable by all authenticated users in the organisation; insert/update by any team member; delete by global admin only
- engagement_types: readable by all; write by global admin only
- engagements: readable by all authenticated users (so the client page shows engagements across teams); insert/update by members of the owning team; delete by team admin of owning team

### 3.4 UI

- Clients list (cards or table using the retained components) with search
- Client detail page: client info, engagements list, documents list (across teams the viewer can see), "New engagement" and "New document" actions
- Engagement detail page: engagement info, documents list, "New document" action
- Engagement types managed in global admin settings

Creating an engagement and creating its first document are separate steps in the UI, even if offered back to back. Engagements often exist before a document is drafted, and more documents get added later.

---

## Step 4 — Templates

This is the core of the system. A template is a document body containing placeholders and sections. The input form that users fill in is derived from the placeholders; it is not designed separately.

### 4.1 Template structure

A template body is stored as structured JSON, not as a Word file. The body is an ordered list of **sections**. Each section has:

- `key` — stable identifier (slug), unique within the template
- `title` — heading shown in the document
- `body` — Markdown text, which may contain `{field_key}` placeholders
- `edit_mode` — one of:
  - `open` — user may edit directly and may send AI instructions
  - `ai_only` — no direct manual edit, AI instructions allowed
  - `locked` — no manual edit, no AI instructions; only placeholder values change
  - `removable` — may be toggled on or off when generating the document, but not altered
- `default_included` — boolean, used with `removable`
- `include_if` — optional simple condition on a field value, e.g. `{ "field": "contract_type", "equals": "managed_services" }`

Tables (such as rate tables) are placed in a section body as a placeholder `{rate_table}` whose field type is `table`. Tables are never editable by AI instruction; they are edited through the form.

### 4.2 Fields

Fields are extracted from the body on every save by scanning for `{...}` placeholders. The extracted set is reconciled with existing `template_fields` rows:

- New placeholder → create a field row with sensible defaults (type `text`, label derived from the key)
- Placeholder removed from the body → do not delete silently; flag the field as orphaned and show a warning in the editor. The template cannot be published with orphaned fields; the author either restores the placeholder or confirms deletion.
- Users can edit a field's metadata (label, type, required, default, help text, options) but cannot create a field the body does not reference.

Field types: `text`, `textarea` (multi-paragraph Markdown), `number`, `currency`, `date`, `select`, `multi_select`, `boolean`, `table`.

For `table` fields, the `config` JSON holds the column definition:

```json
{
  "columns": [
    { "key": "role", "label": "Role", "type": "select", "source": "rate_card_roles" },
    { "key": "grade", "label": "Grade", "type": "text" },
    { "key": "rate", "label": "Rate", "type": "currency" },
    { "key": "unit", "label": "Unit", "type": "select", "options": ["hour", "day", "month"] },
    { "key": "duration", "label": "Duration", "type": "number" },
    { "key": "allocation_pct", "label": "Allocation %", "type": "number" }
  ],
  "allow_add_rows": true,
  "min_rows": 1,
  "show_totals": ["rate"]
}
```

The template editor needs a dedicated panel for defining table columns. Do not try to do this inside the rich-text body editor.

### 4.3 Scope, assignment, forking

- `scope` is `organisation` or `team`. Organisation templates are created by global admins and are visible to every team. Team templates belong to one team.
- A template may be assigned to an engagement type (`engagement_type_id`, nullable). Null means it applies to any type (NDAs, change requests). It also has a `document_category` (free text managed as a reference list: SOW, MSA, Order Form, Change Request, Job Profile, etc.).
- A template declares what it attaches to: `requires_client` and `requires_engagement` booleans. A SOW requires both; a job profile requires neither.
- **Forking:** a team admin can fork an organisation template into a team-owned copy. The copy records `forked_from_template_id` and `forked_from_version`. Forked copies do not receive updates from the master; this is deliberate. The template list shows "forked from org template vX" on forks so drift is visible. Locked sections on a fork remain locked; only a global admin may change the edit mode of a section on a fork.
- Global admins can edit any template, team or organisation. Team admins can edit their own team's templates, including setting edit modes on sections, except as restricted on forks above.

### 4.4 Versioning

- Templates have `status`: `draft`, `published`, `archived`.
- Publishing creates an immutable `template_versions` row containing a full snapshot of the body and field definitions. Documents reference a template version, never the live template, so later template edits never change existing documents.
- Editing a published template creates a new draft version; the published version stays in use until the new one is published.

### 4.5 Tables

```
templates            id, organisation_id, team_id (null for org scope),
                     scope ('organisation' | 'team'), name, description,
                     document_category, engagement_type_id (nullable),
                     requires_client, requires_engagement,
                     status, current_version, forked_from_template_id,
                     forked_from_version, created_by, created_at, updated_at
template_versions    id, template_id, version, body jsonb (sections array),
                     fields jsonb (snapshot of field definitions),
                     published_by, published_at
template_fields      id, template_id, key, label, type, required, default_value,
                     help_text, options jsonb, config jsonb, sort_order,
                     is_orphaned
document_categories  id, organisation_id, name, sort_order
```

### 4.6 RLS

- templates SELECT: `scope = 'organisation' OR team_id IN (my_team_ids()) OR is_global_admin()`
- templates INSERT/UPDATE/DELETE: `is_global_admin() OR (scope = 'team' AND is_team_admin(team_id))`
- template_versions and template_fields: follow the parent template
- A trigger prevents changing `edit_mode` on a section of a forked template unless `is_global_admin()`

### 4.7 Template editor UI

Layout: body editor on the left, fields panel on the right, both using retained form components.

- Section list with add, reorder, delete, and per-section settings (title, edit mode, removable default, include-if condition)
- Markdown editor for section body with an "Insert placeholder" action that inserts `{key}` and creates the field
- Fields panel listing extracted fields with inline editing of metadata; orphaned fields highlighted
- Table field configuration panel
- Preview tab rendering the template with sample values
- Publish action with a confirmation that lists what changed since the last published version

Markdown is the body format for version one. A rich-text editor may be layered on later; do not introduce TipTap, Yjs or any collaborative editing library at this stage.

---

## Step 5 — Document generation

### 5.1 Flow

1. User picks "New document" from a client, an engagement, or the Documents page.
2. If started from an engagement, templates are filtered to that engagement type plus templates with no type, within the user's current team scope plus organisation templates. If started from the Documents page, the user picks client and engagement first if the template requires them.
3. The form is generated from the template version's field definitions, using the retained form components. Required fields are enforced. Table fields render as an editable grid with add/remove row.
4. Removable sections are shown as toggles with their default state. Conditional sections are evaluated from field values.
5. On submit, a document is created in `draft` status and its sections are materialised: each template section is copied into `document_sections` with placeholders replaced by values, carrying the `edit_mode` from the template version. Table placeholders are replaced with the table data reference (rendered at output time).
6. The user is taken to the draft review screen (Step 6).

### 5.2 Tables

```
documents            id, organisation_id, team_id, template_id, template_version_id,
                     client_id (nullable), engagement_id (nullable),
                     title, reference_number, document_category,
                     status ('draft' | 'in_review' | 'approved' | 'rejected' | 'final' | 'superseded'),
                     field_values jsonb, included_sections jsonb,
                     current_version int, created_by, created_at, updated_at,
                     submitted_at, finalised_at
document_sections    id, document_id, template_section_key, sort_order, title,
                     original_text (as generated), current_text,
                     edit_mode, is_included, unlocked_by, unlocked_at, unlock_reason
```

Reference numbers are generated per document category and team, e.g. `CXD-SOW-2026-0042`, using a sequence table. Make the pattern configurable per team.

### 5.3 RLS

- documents and document_sections SELECT: `is_global_admin() OR team_id IN (my_team_ids())`
- INSERT: members of the team
- UPDATE: creator or team admin while status is `draft`; approvers may update status during `in_review`; no content updates once `approved` or `final`
- A trigger rejects updates to `current_text` on sections where `edit_mode = 'locked'` and `unlocked_by` is null, and rejects any `current_text` update when the document status is not `draft`

---

## Step 6 — Draft review with AI revision instructions

This is the central feature. The user reads the generated draft in the browser, attaches instructions to sections in a right-hand panel (like Word comments), has the AI process them, reviews the proposed changes as red-highlighted diffs, and accepts, rejects or edits each one before submitting for approval.

### 6.1 Screen layout

- Left/centre: the document rendered section by section. Each section is a card-like block with its heading. Locked sections render muted with a padlock icon. Removable sections show an include/exclude toggle. Open sections allow click-to-edit inline (Markdown, using the retained textarea styling).
- Right: instructions panel. Clicking a section highlights it and lets the user add an instruction anchored to it. Instructions stack; several sections can have pending instructions before anything is processed. There is also a "Whole document" instruction option at the top of the panel.
- Top bar: document title, status, reference, "Process instructions" button, "Submit for approval" button (disabled until no pending or unresolved revisions remain), "Download draft" (PDF).

### 6.2 Granularity rule

All AI editing works at section level. The AI receives one section's text and returns the full replacement text for that section. Diffs are computed locally. Never ask the model to produce marked-up changes.

### 6.3 Tables

```
revision_requests    id, document_id, section_id (nullable for whole-document),
                     instruction text, created_by, created_at,
                     status ('pending' | 'processing' | 'processed' | 'failed'),
                     error text
revisions            id, revision_request_id, section_id, document_id,
                     original_text, proposed_text, final_text (nullable),
                     status ('proposed' | 'accepted' | 'rejected' | 'edited'),
                     resolved_by, resolved_at, model, prompt_tokens, completion_tokens
```

Store full text snapshots on `revisions` so any diff can be recomputed and there is a complete audit trail of what the AI proposed versus what a human accepted.

### 6.4 Processing

Edge Function `process-revisions`:

1. Accepts a `document_id`. Loads all `pending` requests for the document.
2. For whole-document requests, fans out to every section whose `edit_mode` is `open` or `ai_only` and is included; creates one revision per section. Locked and removable sections are skipped.
3. If more than one pending instruction targets the same section, merge the instructions into a single prompt (numbered list) rather than applying sequentially.
4. Verifies server-side that the target section's `edit_mode` permits AI editing and that the document is in `draft`. Refuses otherwise. The UI check is a convenience; this check is the control.
5. Calls the Anthropic API once per section, in parallel with a sensible concurrency limit. The API key lives in the Edge Function environment, never in the browser.
6. Writes a `revisions` row per section with `proposed_text`, and marks the request `processed` or `failed`.
7. Returns a summary; the client subscribes to changes on `revisions` via Supabase Realtime so proposals appear as they land.

Prompt construction per section:

- System: role as a document editor for a professional services firm; return only the replacement text for the section in Markdown, same structure and heading level; preserve every `{placeholder}` and any table reference verbatim; make no changes beyond what the instruction asks; do not add commentary, preamble or explanations; if the instruction cannot be applied, return the original text unchanged.
- User content: section heading; section current text; the instruction(s); the filled field values as a compact key/value list for context; the immediately preceding and following section texts labelled as context only, not to be edited; document category and engagement type.

Strip any code fences from the response before storing.

### 6.5 Diff rendering

- Compute a word-level diff between `original_text` (the section's current text at time of request) and `proposed_text` using the `diff` npm package (or `diff-match-patch`).
- Removed text: red, strikethrough. Added text: red, underlined. Unchanged text: normal. Provide a toggle to view "proposed only" (clean) and "original only".
- Each proposed revision has: Accept, Reject, Edit, and "Regenerate with note". Edit opens the proposed text in an inline editor; saving sets `final_text` and status `edited`. Regenerate creates a new revision request on the same section with the original instruction plus the follow-up note, and marks the current revision `rejected`.
- Accepting writes `proposed_text` (or `final_text`) into `document_sections.current_text`.
- If the section was manually edited after the request was created (so `original_text` no longer matches `current_text`), show a warning and require the user to regenerate rather than accept blindly.

### 6.6 Unlock request

- On a locked section, the only action available is "Request unlock". The requester gives a reason.
- Team admins and global admins see pending unlock requests. Unlocking sets `unlocked_by`, `unlocked_at`, `unlock_reason` on that document's section only; the template is unchanged.
- Once unlocked, the section behaves as `open` for that document and is flagged as an exception.

### 6.7 Submit

- "Submit for approval" is enabled only when: all required fields are filled, no revision requests are `pending` or `processing`, and no revisions are `proposed`.
- Submitting sets status `in_review`, records `submitted_at`, and freezes content. A document snapshot (`document_versions`: full sections and field values) is written at submission.

---

## Step 7 — Approvals

### 7.1 Approval configuration

- Each team configures approvers per document category: `approval_rules (team_id, document_category, approver_user_id, step_order)`. Version one supports a single step; keep `step_order` so multi-step can be added later.
- If no rule exists for a category, any team admin may approve.

### 7.2 Tables

```
approvals            id, document_id, document_version_id, step_order,
                     approver_user_id, decision ('pending' | 'approved' | 'rejected' | 'changes_requested'),
                     comment, decided_at
document_versions    id, document_id, version, sections jsonb, field_values jsonb,
                     created_by, created_at, reason ('submitted' | 'finalised')
```

### 7.3 Approver view

The approver opens the document and sees:

- The rendered document
- An **Exceptions** panel listing everything non-standard: sections whose text differs from the template version's text (with a diff), unlocked locked sections with reason and who unlocked them, removable sections that were excluded, and table values that override rate card values (once Step 9 exists)
- Revision history: every AI instruction and what was accepted
- Approve, Reject, or Request changes (returns the document to `draft` with a comment)

Rejection and change requests unfreeze the document back to `draft`.

### 7.4 Finalisation

On approval the document moves to `approved`. "Finalise" renders the output files (Step 8), stores them, sets status `final`, and records `finalised_at`. Finalised documents are read-only forever. A new version of a finalised document is created by "Create revision", which copies it into a new draft linked by `supersedes_document_id`, and marks the old one `superseded` once the new one is finalised.

---

## Step 8 — Rendering and storage

- Render documents from sections to HTML (Markdown → HTML), then to PDF in an Edge Function. Tables render from table field data with totals where configured.
- Store rendered PDFs in Supabase Storage under `documents/{document_id}/{version}.pdf` with the path recorded on `document_versions`.
- Word (.docx) export is a second phase; design the renderer so the HTML/PDF path and a future docx path share the same section-to-output mapping. Do not block version one on Word output.
- Draft downloads are watermarked "DRAFT" with the reference number; final downloads are not.

---

## Step 9 — Rate cards

- The rate tables retained in Step 1 are the starting point. Adapt them to at least: `rate_cards (organisation_id, role, grade, currency, unit, standard_rate, valid_from, valid_to, is_active)`, maintained by global admins. Keep the existing admin screens and forms and extend them; do not rebuild.
- Table fields whose column `source` is `rate_card_roles` offer a role/grade picker that defaults the rate, unit and currency from the active card.
- Store on each table row whether the rate was taken from the card or overridden, and the card rate at the time, so the approver exceptions panel can show "rate 15% below card".

---

## Step 10 — Retrieval and dashboard

### 10.1 Documents list

A single Documents page with facets: team, client, engagement, engagement type, category, status, author, date range. Default filter is the current team. Full-text search over `document_sections.current_text` and document title using a Postgres `tsvector` column with a GIN index, maintained by trigger. No external search service.

### 10.2 Uploaded legacy documents

Allow uploading an existing file (PDF or Word) against a client or engagement with the same metadata (category, team, date) so documents that pre-date the app are retrievable in the same place. These are `documents` rows with `template_id` null and an `uploaded_file_path`. They do not go through approvals.

### 10.3 Dashboard

Using the retained chart components: documents by status, documents awaiting my approval, documents created per month by category, average time from draft to final, and a list of recent documents for the current team.

---

## Step 11 — Claude-assisted authoring (after the core loop works)

In priority order:

1. **Template from an existing document.** Upload a past SOW or proposal; Claude proposes placeholders, field names and types, and which sections look optional or should be locked. Output is a draft template the admin reviews.
2. **Fill fields from pasted notes.** Paste an email or meeting notes; Claude proposes values for the form's fields. Values land in the form for confirmation and are visually marked as AI-suggested until touched.
3. **Draft long-text fields.** A "Draft with AI" action on `textarea` fields that takes the other field values plus a few bullet points.
4. **Section recommendation.** Suggest which removable sections to include given the field values.
5. **Approver summary.** A short summary of exceptions and anything unusual, advisory only.

All of these follow the same rule as Step 6: Claude proposes, a person confirms, and nothing is written to a document without a human action. All calls go through Edge Functions, request JSON where structured output is needed, and validate the JSON against the field schema before applying it.

---

## Out of scope for version one

- Real-time collaborative editing (co-authoring with live cursors). Field-level presence and comments can be added later; CRDT-based editing is not planned.
- Word export (phase two).
- Multi-step approval chains (schema allows it; UI supports one step).
- Multi-tenant organisations (schema carries `organisation_id`; UI assumes one).
- Client-facing portal or e-signature.

---

## Suggested build order and milestones

0. Step 0 — isolated copy, new Supabase project, reference schema saved
1. Step 1 — clean code base, verified by the component showcase page and a fresh registration on the new project; then first commit and push to the new repo
2. Step 2 — teams, roles, switcher
3. Step 3 — clients, engagements, types
4. Step 4 — templates with fields, sections, edit modes, versioning (table fields can be stubbed to a simple grid)
5. Step 5 — generate a draft from a template
6. Step 6 — draft review with AI instructions and diffs
7. Step 7 — single-step approval and exceptions panel
8. Step 8 — PDF rendering and storage
9. Step 9 — rate cards (small, since the tables and screens already exist)
10. Step 10 — documents list, search, dashboard
11. Step 4.3 forking, whole-document instructions, legacy uploads
12. Step 11 — AI authoring features

The first end-to-end milestone to aim for is: template with placeholders and a locked section → generate draft → one AI instruction on a section → accept the diff → submit → approve → PDF stored and visible in the documents list.
