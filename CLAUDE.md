# CLAUDE.md: Docket server

Docket's backend: the Supabase database (`supabase/migrations/`), Edge Functions and their tests, and `directory/`. Docket stores documents against clients and engagements, with approval and retention, and has boards of cards. The only client is the Windows app (`C:\Code\Docket-Windows`, WinUI 3); there is no web app (it is in git history). No templates, generated documents, AI calls or rate cards: ask before adding any back. If an instruction here conflicts with a request, ask the user whether to override the guardrail, and say why, before going on.

## Guardrails

- **Never touch the old Vantage project**: not its GitHub repo, not its Supabase project (`ocesnkhpmoczwrodgwqe`). Deploy and migration scripts need `SUPABASE_PROJECT_REF` set explicitly; never point them at the old ref.
- **Security lessons.** Read `docs/security-lessons.md` before working in an area it covers. Every fix (security above all) adds a lesson there in the same change: the rule, the mistake and where it bit.
- **RLS on every table.** A migration creating a table enables RLS (`ensure_rls` event trigger is the backstop). Read policies are a second guard behind the functions, enforce the same rules and always require the access role (`private.my_access_level`).
- **aal2 and `caller_gate`**: every public table has a restrictive `require aal2` policy (the backstop adds it) that also asks `caller_gate` (`private.session_live`), so a password-only token, or one from a switched-off organisation, a signed-out or 14-day-old session or a disabled person, reads nothing.
- **Policy helpers live in `private`** (`is_global_admin`, `my_team_ids`, `is_team_admin`, `my_access_level`), never `public`, which the API exposes. A new `public` function is PUBLIC-executable by default: revoke it in the same migration.
- **Migrations**: `supabase/migrations/<14-digit version>_<name>.sql` (`YYYYMMDD0000NN`, unique). Anything applied live is mirrored there in the same change. Apply live through the Management API's database query, in one transaction with its `schema_migrations` row (`supabase_migrations.schema_migrations`), so the link doesn't run it twice. Dropping anything live needs the owner's say-so.
- **Deploy**: `npm run check:fn` first (esbuild bundles dangling references silently). Then `SUPABASE_PROJECT_REF=<ref> node scripts/deploy-fn.mjs <slug>` (`scripts/deploy-fn.mjs`) (needs `SUPABASE_ACCESS_TOKEN`); it byte-verifies the live bundle, and `DRIFT` means stop and investigate. Functions aren't in `config.toml`, so they deploy only this way. Pin `supabase-js` imports at `@2.111.0`.
- **One Supabase project per client organisation, never multi-tenant** (see Directory).
- **Edge Functions only**: the app never reads a table. Validate input and handle errors on every call; ask before any shortcut that weakens auth, error handling or validation.
- **User-facing copy** (server messages too): no em dashes (full stops, commas, colons, parentheses; code comments exempt). A typed name (category, field, team, client, engagement, folder, file, template) sits in double quotation marks, so the app's term swap leaves it alone. Use the standard words (client, engagement, folder); a board column is a stage.

## Area docs

Each area's detailed rules are in its own file. Read the one for an area before working on it.

- `docs/alerts.md`: alerts.
- `docs/insights.md`: the Insights dashboard.
- `docs/boards.md`: boards.
- `docs/assistants.md`: assistants and `mcp`.
- `docs/form-fields.md`: form fields.

## Working here

- Senior engineer pairing: cautious, precise, willing to push back.
- **Don't assume, ask**: state assumptions, offer the interpretations, name what's unclear.
- **Confirm before impactful changes**, explaining the impact on existing behaviour or what the app sees.
- **Short replies (owner rule)**: what changed, what to check, what's next.
- **Keep moving** without waiting for "continue", unless blocked, a decision is needed or new information changes the outcome.
- **Maintain this file**: a new pattern or guardrail goes in as a rule of a line or two. A rulebook, not a history.

## Code style

- Minimum code, nothing speculative: no unasked features, single-use abstractions or handling of impossible cases. In doubt about scope, ask.
- Simplest version (owner rule): what a new developer would write and follow at a glance.
- Comments sound like a person (owner rule): short, plain, say why. No dates, tickets, "owner request" tags, history, essays or grand wording.
- Only what is needed (owner rule): suggest or do nothing that isn't necessary, and never make up a problem or a fix because one was asked for. If nothing is needed, say so and do nothing. What is put forward is honest, accurate, feasible and useful.
- Findings checked by two (owner rule): every bug, performance or simplification finding is checked by two other agents, working apart, before it is reported; only what both confirm is put forward.
- No file past 1,000 lines (owner rule): a change that takes one over splits it by area into modules beside it in the same change, and names the new files in the docs that name the old.
- Touch only what you must; match the style. Remove what your change left unused; mention older dead code instead of removing it.
- Lint: `oxlint` (`.oxlintrc.json`).

## Function spine

- Every function starts with `withAuthorizedCaller` (`_shared/serve.ts`), which also refuses a caller whose profile isn't active.
- Mutations are a POST naming an `action`, through ONE `MUTATIONS` table binding action to handler and permission. Never key on the HTTP method.
- A large function is split into files beside `index.ts`, which keeps auth, caller context and routing (`deploy-fn.mjs` ships siblings). `document_administration`: `reading.ts`, `lists.ts`, `reads.ts` (changes, download link, history, disposals, jobs), `approvals.ts`, `access.ts`, `folders.ts`, `file-changes.ts` (details, holds, check-out, batch). `team_administration`: `index.ts` (`READS`, `MUTATIONS`), `context.ts` (`TeamContext`), `teams.ts`, `organisation.ts`, `lists.ts`, `categories.ts`, `form-fields.ts`, `approvals.ts`, `templates.ts`. `mcp`: `tools.ts` (`RUNS`, `runTool`), `context.ts`, `files.ts`, `places.ts`, `boards.ts`, `people-and-audit.ts`. `board_administration`: see Boards.
- Anything list-shaped filters, pages and counts at the query; whole-table reads page through `_shared/paging.ts`.
- Fixed vocabularies: `_shared/vocabularies.ts`; the app keeps its copies in step.
- **Rate limits**: one token per mutating request (`takeRateLimitToken`, fails open). Download links and reads walking the whole register take from the caller's read buckets (`takeDownloadToken`, `takeHeavyReadToken`), generous enough for anyone working by hand.
- **One RPC per save**: replacing a set (`replace_*`) deletes and inserts in one transaction; a save writing several things is one RPC, all or nothing (`save_access_role`, `save_person`, `save_organisation`: the row, upload rules, the country; `change_person_teams`).
- Every free-text field is capped by the server (`MAX_NAME`, `MAX_TEXT` in `_shared/validation.ts`). Phone numbers are E.164.
- Secrets are listed in `supabase/README.md`.
- `--no-verify-jwt`: `bin_sweep`, `job_worker` and `alert_sender` (each lets in only a call with `CRON_SECRET`, `cronAuthorized`), `oauth_consent` and `mcp`. Everything else verifies.

## Who is calling

- `assertAuthorizedCaller` (`_shared/jwt.ts`): signature, expiry, aal2, then one `caller_gate` trip: profile active, the token's `session_id` still there and no more than 14 days old (the server's rule, as Supabase's session limit needs Pro). A token copied before sign-out stops at once.
- `private.access_context` answers only for the signed-in caller, whatever id is given; only functions ask for someone else's.
- Disabling, by hand or end date, ends sessions and assistants for good (`end_person_access`); enabling wakes nothing.
- `caller_context` (`callerContext`, `permissions.ts`) gives levels, teams and reach, kept 5 seconds per instance and only while the rights version from `caller_gate` holds (moved on by changes to status, roles, grants, teams, access rows naming them or their team, or organisation settings: `noteRights`, `20270105000035_rights_version.sql`). Every change reads it fresh (`fresh`, `forgetCallerContexts`): nothing that grants access is decided on a kept copy.
- Organisation settings are kept 30 seconds per function (`loadOrgLocale`; `forgetOrgLocale` on save).

## Teams, roles and people

- **Roles decide what a person may DO; teams what they SEE** (every client is a team's, with its engagements, folders and files).
- Global admin: Users & Access Roles write at All (no flag). Team admin: `team_members.role`.
- A team's profile (name, country, status) is a global admin's (`update_team`; status only when sent); its settings (email, default approvers) its team admins' (`save_team_settings`). Inactive teams leave new-item choices. A team with boards isn't deleted.
- **RBAC**: None/Own/All per entity (`ACCESS_ENTITIES`); `requirePermission` returns `{ ok, level }`. Own: Clients I created; Users, myself; Engagements a team of mine owns; Documents I uploaded plus what I'm added to or shared (`applyOwnScope`, the one place Own is built). Own is refused on Users & Access Roles. Team rules (`engagement-rules.ts`, `callerTeams`) run AFTER the role check.
- Delete on Clients, Engagements and Users & Access Roles is the built-in Administrator's alone; other roles' is saved as None (`ACCESS_NO_DELETE_ENTITIES`).
- A person and login are ONE `profiles` row (`auth.users.id`, `on_auth_user_created`). Sign-up is off: invites (`people_administration`) always carry an access role.
- Disabling bans the login and zeroes permissions; resetting MFA removes factors and ends sessions (`end_sessions`).
- Roles: read needs Users & Access Roles read (roles, Access Expires and last sign-in go only to such a reader); change needs write. The people list gives each person's `teams` (`[{ teamId, name, role }]`, `teamsByPerson`, `person-teams.ts`) as `person` would.
- **Last-administrator guard** covers people AND roles; someone with an Access Expires date doesn't count (so the last can't get one); the hourly expiry never disables the last.
- Someone in a file's history (`person_has_file_work`) is disabled, never deleted.
- Phone, country and approval delegate ride any Users write. Signing authority (can sign, a plain-number limit, null none) and someone else's delegate (`changesOthersDelegate`) need Users & Access Roles write. `person-rules.ts`; absent keys are unchanged.

## Organisation settings

- `engagement_types`, `document_categories`: rows global admins keep, every active one offered to every team. A list entry or legal entity is deleted only when unused (a category or folder template naming a type counts, `on delete restrict`); else switched off. A category lists its engagement types (`_shared/list-links.ts`; none means all; others refused; existing records keep theirs).
- `legal_entities` (default per client, engagement `client_entity_id`) stay on the server; the app neither shows nor sends them. The organisation's company details: `organisations.company` JSON via `update_organisation`, checked by `_shared/company.ts`.
- **Country lock** (`_shared/organisation-locale.ts`): unlocked, the default only starts a field (an engagement starts on its team's country); locked, every function saves the default. Locking moves differing records (`save_organisation_locale`) after the count is confirmed (`resource=locale_drift`). No currency.
- The organisation's time zone decides "today" (`app_today()`); its date format prints dates. Except list filter days (`createdOn`, `createdFrom`, `createdTo`, find's `created`), counted in the reader's zone when `list` or `column_values` gets `timeZone` (`readerZoneOf`).
- **Words and icons**: `client_term`, `clients_term` and the same for engagements and folders (`organisations.*_term`, `TERM_KEYS`, `cleanTerm`, `_shared/terms.ts`); `client_icon`, `engagement_icon`, `folder_icon` (Segoe Fluent codes in `LEVEL_ICONS`; defaults person, briefcase, folder). Sent as `terms`, `icons` on `update_organisation` (kept unless sent), read as `organisation.terms`, `organisation.icons`. Messages, tables, code, permissions and placeholder keys keep standard words; the app swaps.
- **Optional parts** hide, never delete; records keep what they have:
  - `organisations.clients_enabled`, `engagements_enabled` (no engagements without clients): off, `caller_permission_levels` grants nobody the entity, closing functions and policies at once; a record naming one is refused (`switchedOffError`).
  - `organisations.folders_enabled` (not an entity): off, folder actions and filing into folders are refused (`switchedOffError`), folder lists are empty, file lists ignore folder filters, new records get no template folders.
  - `organisations.boards_enabled` (`boardsEnabled`): off, every board read and change is refused.

## Clients and engagements

- **Archive, never hard-delete** (`archived_at`): out of every list; files, holds and retention untouched. `set_archived` on `client_administration` and `engagement_administration` (Can edit; an engagement also its team admins; only while its client isn't archived), logged; `action=archived` lists with `canRestore`. Messages say to restore from Archived in the tree's menu.
- Deleting a client outright: global admins only. Deleting a client or engagement for good archives its boards and empties their access lists.
- Engagement statuses: `prospective`, `active`, `closed`.
- Clients are made in a team (`clients.team_id`, `teamId`, by a member or global admin); an engagement has its client's team (trigger).
- **Unique names, ignoring case**: clients in a team, engagements in a client (409, `duplicateNameError`), one live file per name in a place (`fileNameTaken`, on register, move, restore).
- Changing one needs Can edit.
- `engagement_owners` (set by team admins or a global admin, `set_project_owners`) give only that engagement's audit log.
- Client short name, contact name and email, and engagement description are gone; columns stay.
- **Folder templates** (`folder_templates`, global admins, in `team_administration`): clients have one; an engagement takes the closest of team and type, team, type, any (`pickTemplate`, `_shared/folder-templates.ts`; applied by `_shared/folder-template-apply.ts`, never failing the create). `apply_folder_template` adds missing folders; `apply_template_everywhere` (global admins) does every client or every engagement it is closest for, 200 a call (`after`, `next`, `dryRun`; `_shared/folder-template-everywhere.ts`), skipping archived.

## Visibility and access

- **One rule, in SQL**: `private.sees`, `private.can_edit` (`20261129000031_visibility_by_place.sql`, design `docs/teams-and-locks.md`). Folders and files keep their path and nearest lock.
- You see an item as a global admin, its team's admin, its uploader (a file is its first version's uploader's, seen whole), someone added to it, or someone who sees the item above while it isn't locked. Team members see its top level. A share is view-only adding, never past a lock. Can view beats team membership (admins aside). Disabled people see nothing.
- **EVERY read for a caller starts from `register_for`, `clients_for`, `engagements_for`, `folders_for` or `places_for`** (via `_shared/document-access-load.ts`). A read that skips them is a leak; internal reads after a check (storage paths, `bin_sweep`) may stay direct. `register_for` and the `*_for` functions are plain SQL with no `search_path` so Postgres inlines them: keep it so, and filter to a few rows (whole lists use `list_documents`).
- Own and Shared with Me are applied in SQL from the caller's context, never as id lists in a URL.
- `placeFor` gives `seen`, `can_edit`, `locked`; `placeRefusal` makes it 404 or 403. A place above the caller can't see is never named.
- Every file change goes through `file_can_edit` (`fileCanEdit`), for record functions and Documents alike. A new version has its file's folder and lock (`files`).
- **Who has access**: one list an item (`document_access`; `action=access`; saved whole by `set_access` via `replace_document_access`). Rows: person or team, Can view or Can edit, optional end (`expires_at`, a day's last moment UTC), on a client, engagement, folder or file, reaching inside. `parseAccessPeople` lower-cases ids (as `idList`) so capitals can't dodge "is this the caller?".
- An item is open to its team or `restricted` (General Access); a row at or below a restriction opens it.
- `private.access_context`: own row beats team rows; expired rows count for nothing; a team row the caller added opens nothing more to them; a team's Can view never lowers members' access on an unrestricted item of their team.
- **Who may change it** (`accessChangeRefusal`): global admins, team admins and a file's uploader (until an admin has; only while they can edit and nothing above restricts) manage restriction and the whole list. Others with Can edit and Documents write may give Can view rows and change or remove their own, where nothing is restricted, never to themselves, never to someone it would take editing from (`who_can_edit`), never outlasting their own (`endNoLaterThan`). Documents write Own: only files they uploaded (`ownWriteRefusal`).
- Only those who may change the item read the whole list; others get their own way in. The read gives access from above (`document_access_above`) and a `stamp`; a stale stamp on `set_access` is a 409.
- `document_shares` (old shares; `add_share`, `remove_share` gone) is unread and waits for the owner's say-so to drop.
- Leaving a restriction for an open place is refused (`code: leaves_restriction`) until sent with `leaveRestricted: true`; assistants and File Explorer never send it.
- Rules: `_shared/document-access.ts`.

## Documents

- `files`: one row a file (place, lock, first uploader, a copy of the latest live version incl. `files.custom`, kept by `private.refresh_files`). `file_versions`: one a version (name, details, approval, hold, retention, bin). A file's id is the old `family_id`, a version's the old document id. `document_register` is every version with its place. A file moves with every version.
- **Upload**: `document_upload_url` → upload → `register_document` (takes a same-record `folderId`); never base64-in-JSON. Through the record's functions (`_shared/document-uploads.ts`, gates in `_shared/record-documents.ts`), for whoever may change the record; Delete too (`_shared/document-handlers.ts`).
- `upload_grants` (`grant_uploads`): only the person given an address files from it, once (taken just before filing, so a fixable refusal can retry); at most 300 unfiled (409).
- Download links: burst bucket plus hourly (`DOWNLOADS_AN_HOUR`, 1,000); first hourly refusal writes `download_ceiling_reached` to admin history.
- Status Draft, Final, Signed. Remove ARCHIVES.
- **Category by id** (`category_id`, copied to `files`); name by join (`document_type`), so renames are one row and a used category can't be deleted. Writes name it (`insert_document` finds the id). `allowedDocumentTypes` (`_shared/document-categories.ts`, `resource=document_types`) gives a record's categories with merged fields; a binding one also takes a reference and dates.
- Names with `\ / : * ? " < > |` or control characters are refused. Anything a document fetches from another computer (`\\server\share`) is refused, links aside; web is fine.
- **Folders** (`document_folders`): one record each, nest within it, at most 50 deep including a moved one's contents (`folder_depth`), names unique among siblings; `folder_id` null means on the record. `create_folder`, `rename_folder`, `move_folder`, `delete_folder` (Documents write at All); rules `_shared/document-folders.ts`.
- `move_folder` within its record, never into itself (`folderMoveRefusal`); with `to`, to another client or engagement the caller may add to, in its team unless global admin, all or nothing: each file checked as `move_document` (`check: true`), versions change bucket, `move_folder_to_record` moves rows in one transaction; bin files stay. At most 200 versions between client and engagement (`MAX_FOLDER_MOVE_VERSIONS`).
- **Deleting a folder** takes its subfolders, only if the caller sees and edits all (`folderTreeRefusal`) and no live file is under it, unless `folders_deleted_with_files` (`foldersDeletedWithFiles`): then live files go to the bin too, all or nothing, each checked as its own delete (`handleRemovalCheck`), none checked out by someone else. Bin files move up a level; one a deleted folder's lock hid stays locked for the same people (`delete_folder_with_files`).
- `move_document` (Documents write at All, or the uploader; `mayFileOnClient`, `mayFileOnEngagement`, `leaveRefusal`, `_shared/document-move.ts`; `action=move_targets`): approval restarts, held or retained stays put, an unoffered category is refused, one transaction (`move_document_family`) after versions change bucket.
- `rename_document`: same ending; refused while someone else has it checked out or the name is taken (`renameRefusal`, `_shared/document-rename.ts`). The Windows drive uses it.
- `copy_document`: new file from the latest version, the caller's upload, unapproved, unheld, unlocked; a taken name is refused.
- `batch`: remove, restore, purge, submit, dispose, extend_retention, move or copy over up to 200 files on one token, each through the single action's handler (`BATCH_RUNS`, `_shared/document-actions.ts`), so single-action rules hold; copies return `newId`. 201 to 5,000 is a job (`{ jobId }`), three waiting or running a person (`queueRefusal`).
- **Removed files** go only to whoever may see them in the Recycle Bin (`removedReadable`), with versions, history, facts, approval, access and audit history (`familyReadable`). Older versions of a live file are always there.

### Lists

- **All list reads are SQL** (`list_documents`, `document_column_values`, `document_facets`, `document_bin_tree`, `document_folder_counts`, `document_state_counts`), filtered in one place, `private.document_where`, from `listArgs`: new filters go there.
- Filters compare stored columns directly (`private.day_start`, `private.day_end`, `private.size_ranges`; a search's clients and engagements looked up first, by id), so they run before the access rule on indexes. Never wrap a column in a function.
- Parsed in `_shared/document-list.ts`: `sort`, `dir` (fixed columns, `id` last tiebreak); `folderId` with `under=true`; `paths=true` (`folder_paths_for`); `direct=true`; `createdFrom`, `createdTo`; `sizes` (`private.size_band`: under 1 MB, to 10 MB, over); `teamId`; `shared=true` (added or shared, unexpired, across teams). Sorts by another table's name (category, work type, filed under, uploaded by) join once in `list_documents`.
- `action=column_values` (`document_value_counts`; `document_column_values` stays for older apps), including `custom:<key>`; field filters are `custom` in `document_where`. `action=folders` (`recordIds=` for several) and `action=facets` count through the same Own and access filters, so counts never reveal hidden files.
- Paging by offset or `nextCursor` (`cursor`). `total` is exact from `file_counts` (trigger-kept) or when 1,000 or fewer follow, else `totalCapped`.
- **Advanced Find**: `find` JSON (field, operator, values; all or any; groups one deep), `parseFind` (`_shared/document-find.ts`) → `private.find_where`; days `created`, `submitted`, `modified`, `retainUntil`. Narrows the list, `column_values` and `total` (a `limit=1` list is the count).
- Marks `shared`, `checkedOutBy`, `checkedOutByMe` in one call per page (`document_marks_for`); `shared` only for those who may see shares (as `action=access`). Folders likewise (`folder_marks_for`).
- A record's own file list and links need Documents read and follow Own.

### Other reads

- `action=changes&since=` (`sync_changes`, by transaction number so a late save isn't skipped): which parents changed, naming only places the caller sees (`p_user`), or `full` (a move, lock, share, membership, too many lines, or into a hidden place; `summariseChanges`, `_shared/sync-changes.ts`). The drive reads only those folders.
- `action=facts` (`record`, `familyId`): `createdAtUtc`, `modifiedAtUtc`, `lastAccessedAtUtc` (latest `opened` or `viewed` audit line), each with who.
- `action=dashboard` (Home) and `action=waiting_count` (count and newest five, polled) look through at most 500 waiting files and say so (`awaitingMeCapped`, `capped`). Documents carry `submittedAtUtc`, `submittedByDisplayName`.

### Recycle bin and nightly sweep

- `action=list&removed=true`, scoped by `binScope` (`_shared/document-rules.ts`); `action=bin_tree`; `restore_document`, `purge_document` on the record's function.
- `organisations.bin_retention_days` (null: until deleted by hand). Nightly `recycle-bin-sweep` (pg_cron, pg_net) calls `bin_sweep`: batches of 500 for about 40 seconds (`sweepBin`, `_shared/bin-sweep.ts`, SQL `sweep_bin` by `app_today()`, history lines and deletes together), never a held or retained file.
- Same run: `sweepOrphans` (objects in the three upload buckets over a day old that no row names, `unregistered_uploads`, rechecked first); `settleUnchecked`; old check-outs; `trim_history`: `opened` lines past `organisations.opened_events_keep_months` (`openedEventsKeepMonths`; null keeps; no other kind is ever trimmed), sync log over 90 days, rate-limit buckets idle a day; crash reports kept 90 days; last, the night's storage count (Storage). Setup in `supabase/README.md`.

## Approval, hold and retention

- `submit` (uploader, or Documents write at All), `decide` (send-back needs a comment), `set_hold` (Documents delete at All), each a guarded update.
- **Who decides**: `approvalRight` (`_shared/file-approval.ts`) over `loadRouting` (`_shared/approval-routing.ts`). The most specific rule sends a category to an approver group (`ruleFor`: engagement, client, team); no rule: team default approvers, else team admins; nobody who can't see the file (`approver_sight`); empty pool: global admins; delegates stand in; never the uploader unless `allow_self_approval`.
- `approver_groups` (`approver_group_members`): the organisation's (global admins) or a team's (its admins). A non-global-admin who keeps the organisation's groups can't add themselves. `approval_rules`: one category at a time on a team, client or engagement, by whoever may change it; a client's or engagement's name the organisation's or its team's groups. `save_approver_group`, `delete_approver_group`, `set_approval_rule`.
- `requires_all`: each approval a `document_approvals` row, settling on the last or when a member approves for the group with a reason (`forGroup`, `decided_for_group`).
- `action=approval` before submission gives `sendsTo` (group, everyone or one, and names); empty means global admins.
- Waiting: details fixed. Approved: type fixed. New version: unapproved.
- Approval stamps `retain_until` from `retention_years` (`save_document_category`; unsent keys unchanged).
- **Held or retained files are never removed or erased** (`retentionRefusal`, `retained_document_guard` trigger). `set_hold` and `extend_retention` change every version; a new version of a held file is held; the file's row is held if any version is and retained to the latest day (`refresh_files`).
- **Place hold** (`set_place_hold`: Documents delete at All and Can edit; `clients.on_hold`, `engagements.on_hold`; a client's covers its engagements): nothing under it, now or later, is removed, erased, swept, disposed of or moved away, and the client isn't deleted (`placeHoldRefusal`, `placeHold`, `held_place_guard`).
- **Retention's end is reviewed, never automatic**: `due=true` (Documents delete at All) lists unheld files past `retain_until`, ending in `dispose` (reason required) or `extend_retention` (later day only).
- `dispose_document_family`: destroys every version and writes `document_disposals` in one RPC. Permanent (trigger refuses update and delete), names as text, with team and place. Read by team, each line only by someone who could have seen the file (`disposals_for`, `private.sees`, Documents Own); lines before 2027-01-05 have no place and only team admins read them; global admins read all (`disposalTeams`). `_shared/document-disposal.ts`.

## Check out

- `check_out`, `check_in` (`document_checkouts`, one per family, `_shared/document-checkout.ts`): for whoever can add a version (Can edit, capped by write on the record: `checkOutRightRefusal`); refused while someone else has it; lapses after 8 hours.
- Others' new versions are refused; the holder's checks it in. The holder, team admins and global admins check in.
- Each is a `sync_log` line, so synced folders know.

## Uploads and inspection

- **Allowed kinds**: `organisations.upload_types`, `upload_max_mb` (global admins), within `_shared/upload-rules.ts` (no executables or archives, 50MB ceiling). Kind from the name's ending (`uploadKindOf`), never the sent content type; each ending has one stored content type. `save_upload_rules` sets the three document buckets to match, so storage is the hard wall.
- **Every upload is opened before filing** (`inspectFile`, `_shared/file-inspection.ts`; `register_document` removes a refused object). Content inspection, not antivirus; nothing leaves our systems. Refused:
  - bytes not the kind the name says (with `contents` off a disguised file still gets its real kind's checks);
  - macros, including Office `.xml` with macros and Excel 4.0 macro sheets (in `.xlsx` too);
  - PDFs that run scripts or launch programs, are password-protected, or carry files or an XFA form (`pdf_files`, its own switch);
  - a program in an Office file (by name, as a packaged object, or attached to an email);
  - templates, linked objects, frames or sub-documents fetched from elsewhere (rich text `\template` too); objects embedded in rich text; rich text INCLUDEPICTURE, INCLUDETEXT, LINK, IMPORT and DDE fields, read as Word reads them;
  - old Office files (.doc, .xls, .ppt, .msg), read as compound files (`compound`): macro storage, macro sheet, packaged program, password; unopenable ones are unreadable.
- altChunks get the same checks. Attached messages (`.eml`, `.msg`) follow the same rules three deep; deeper is refused. uuencoded, yEnc and winmail.dat attachments are read for programs; BinHex is unreadable.
- **Never passed half read**: over 32 MB of relationship or 64 MB of embedded-object data unpacked is unreadable. Loops, overlapping zip parts and nesting share one read budget per upload. PDF streams end at `/Length`; object streams only with Flate alone (others, or a predictor, unreadable).
- Checks can be switched off (`organisations.upload_checks_off`, `save_upload_checks`, global admins; keys `UPLOAD_CHECKS`); refused for the first finding still on; new checks start on. A new upload kind needs its check. Run rule changes over real files first: ordinary documents trip naive checks (local template paths, a PNG named .jpg).
- **Bulk**: `document_upload_urls`, `register_documents` (client and engagement functions), 100 files a request on their own bucket (`takeBulkToken`). Filed with `file_versions.inspection` `pending`, checked by an `inspect_uploads` job: `passed`, or `refused` with `inspection_note`, object removed, a `refused` history line. Single `register_document` checks before filing.
- Pending or refused versions aren't opened, copied, shared, submitted or approved (`inspectionRefusal`, `document-rules.ts`); they can be removed.
- **Nothing stays pending**: a given-up job refuses files it didn't reach (`settleGivenUp`); `settleUnchecked` (each `job_worker` run and nightly, SQL `refuse_unchecked_uploads`) refuses pending files no live job names, at once if an ended job names them, else after fifteen minutes. Checks can't be cancelled (`cancelRefusal`); a file they stop at twice is refused.

## Storage

- **The allowance** is `storage_per_person_gb` (100 on Docket-hosted, null on a client's own Supabase: nothing is counted against it) times the people: the most active profiles on any of the last 30 nights, or now if more (`storage_facts`, `private.active_people`), plus Docket's `storage_adjust_gb`. Every version and the Recycle Bin count. Rules in `_shared/storage-rules.ts` (`storageState`, `mayAdd`), read by `_shared/storage-use.ts`.
- **Full**: uploads go on for 14 days (`storage_full_since`, `start_storage_grace`), then stop. Extra storage is off until a global admin turns it on with a most (`save_extra_storage`, `storage_extra_*`, logged); nothing past it is stored. Saving it never ends a grace period; only the night's count does, once under. A day is billed for the most extra switched on during it (`storage_extra_peak_gb`, `note_extra_peak`, `take_extra_peak`). Opening, downloading, moving, restoring and deleting are never stopped.
- **Every way bytes get in is gated** by `storageRefusal` (409 `storage_full`): `document_upload_url` (declared size), `document_upload_urls`, `register_document` (stored size; a refusal drops the object) and `copy_document`. A new way in needs it. It fails open on a database error.
- **Counting**: `storage_total`, kept by the `count_storage` trigger on `file_versions` (refused versions left out). Nightly `record_usage_day` recounts it and the buckets' objects into `usage_days`; `bin_sweep` runs it last (`recordStorage`, `_shared/storage-night.ts`) and emails global admins once a level rises (`storage_noticed`, `storage_admins`, Resend).
- **Downloads** are counted as each link is given out, at the file's full size, by purpose (`count_download`, `download_days`; open, download, zip, drive, preview, assistant, check). Never charged or stopped.
- `team_administration` `resource=storage` (global admins): level, allowance, breakdown (`storage_breakdown`: current, older, bin), 90 nights and downloads (`usage_report`). The organisation read carries `storage {level, graceEnds}` for everyone's status bar. By client, team and uploader is Insights' (`dashboard_summary`'s `storage`).
- The old `document_url` routes on the client and engagement functions are gone; links come from `document_administration`.

## Background jobs

- `jobs` (RLS on, no policies), worked by `job_worker`, called by pg_cron every minute while work waits. `claim_job` takes the longest-unworked (`updated_at`, `for update skip locked`; silent 3 minutes is abandoned); 10-second turns before the next waiting job (`workQueue`, `JOB_SLICE_MS`; alone, a job carries on), about 40 seconds in all, saving after each chunk.
- A throwing chunk is retried; the third failure in a row fails the job with the error (taking an abandoned job counts a failure). Cancelled jobs stop at the next chunk.
- Kinds: `delete_client` (over 500 versions; a smaller client is deleted in the request), `batch` (over 200 files), `inspect_uploads`.
- **Each chunk runs as the creator as they stand NOW**, through the request handlers.
- `_shared/jobs.ts`, `_shared/job-store.ts`, `_shared/job-runs.ts`; `action=jobs`, `action=job&id=`, `cancel_job`. A new kind needs the table's check, `JOB_KINDS` and `CHUNKS`.

## Cross-user freshness

- Shared tables broadcast on `app:invalidate` (`notify_invalidate`); a new shared table needs a trigger.
- Board tables say their name and boards (`{ "table": "board_cards", "boards": ["<board id>"] }`, statement triggers `notify_board_itself`, `notify_board_part`, `notify_board_card_part`; over 20 boards, none listed). Board ids go on `board:<id>` (`send_board_change`), whose `realtime.messages` policy admits only who sees the board (`private.sees_board_topic`, matching `withLevels`: keep in step). `board_card_reads`, `board_card_numbers` tell nobody.

## Alerts

- Email alerts on a client, engagement or folder (`alerts`, `_shared/alerts.ts`), sent by `alert_sender`. Read `docs/alerts.md` before working on alerts.

## History and the audit log

- **File history**: `document_events` via `logDocumentEvent` (`_shared/document-events-log.ts`, never fails the action; `DOCUMENT_EVENTS` in `_shared/document-events.ts`); every handler that changes or serves a file logs. No actor means the nightly job. Places are by id (`placeRef`); readers see only names of places they see (`placeSight`, `shownDetail`, `_shared/place-refs.ts`; auditors all).
- **Admin history**: access on places, roles, people, teams, groups, rules or organisation settings write `admin_events` via `logAdminEvent` (`_shared/admin-events.ts`, `ADMIN_EVENTS`, never fails the action); `detail` holds ids, names, old and new values, never a secret. Permanent (trigger); unread by the app.
- **`audit_log` is the permanent record**: who (name as it was), what, which item, and its team, client, engagement and board then.
- **Append-only**: triggers refuse update, delete and truncate (always, any session); nobody holds those rights; nothing cascades into or trims it. Lines go in only through `write_audit` (`writeAudit`, `_shared/audit.ts`).
- `logDocumentEvent` and `logAdminEvent` write there too; other changes write their own, and new actions go in `AUDIT_ONLY_ACTIONS` (cards and boards; previews are `viewed`, `purpose=preview` on `document_url`). Looking (`viewed`, `opened`, `card_viewed`) is once per five minutes per person and item.
- **Logged BEFORE it happens** (`audit-guard.ts`): changes to who may see or do something (access, shares, board access, roles, auditors, owners), deletes and exports go through `audited` (`_shared/audit-guard.ts`): line first, a 500 if it can't, `<action>_failed` if the action fails. One-SQL-function changes write inside it (`replace_auditors`, `replace_engagement_owners`, `sweep_bin`). People, teams and groups go through `auditedChange` (`recorded` in team_administration): line, then admin history.
- **Readers** (`audit_administration`, `_shared/audit-rules.ts`): anyone, lines of a file or card they see (`action=item`), and a client's or engagement's own lines whoever reads its team's or engagement's log; team admins their team's; engagement owners theirs; auditors (`auditors`, `set_auditors` by global admins, giving nothing else) everything. A global admin is no auditor unless made one, and a team's admin here only where they are.
- First search pages and exports are logged (`audit_viewed`, `audit_exported`). Export: CSV, 20,000 lines, formula-like cells made text, and every part after a semicolon, comma, tab or line break too (`csvCell`).
- `action=log` gives each line's current `item` (`withItems`, `itemNow`, or `gone`), ids only; place names read at read time. `nextCursor` is signed per reader and search (`signedCursor`); a forged one is logged as a first page.

## Insights dashboard

- `audit_administration` `action=dashboard`; it names people, so it uses the log's scope rule, never an engagement's. Read `docs/insights.md` before working on the Insights dashboard.

## Boards

- `board_administration`: boards of cards in stages. `boardLevel` (`_shared/boards.ts`) is the one rule; a board whose home the caller doesn't see is level none. Read `docs/boards.md` before working on boards.

## Assistants (`mcp`)

- Assistants act as the signed-in person through `mcp`. OAuth tokens are aal1, so every other function refuses them, and `mcp` takes one only when Docket recorded its approval. Its tools run the app's own handlers in-process, so a change to those handlers reaches them. Read `docs/assistants.md` before working on assistants and `mcp`.
- A new feature or new data goes into `mcp` in the same change (a tool, or fields on one already there), within its limits: nothing that deletes, approves or changes access.

## Form fields

- Extra fields on the client, engagement, folder and category forms, the forms' own fields, and list columns. Read `docs/form-fields.md` before working on form fields.

## Directory and organisations

- A client's server is this repo's `supabase/` on its own project: Docket's (hosted) or the client's own, via Docket's Supabase OAuth app.
- `directory/` holds only which server each organisation has, hashed sign-in addresses and setup progress; never documents or people. Addresses join on invite (`DIRECTORY_SECRET`, `_shared/directory.ts`) and leave on delete; one in several organisations picks. No domain proof.
- The app asks it first (`directory` function, `lookup`).
- **Counting**: by Cloudflare's address (`callerAddress`, never the first X-Forwarded-For; IPv6 by /64, `countedAs`), one step (`take_attempt`). Lookups stop for the hour after 20 uninvited addresses from an address or 60 from an IPv6 /48; past 200 at a domain, every lookup there is answered with `{emailCode: true}` and only an invited address is emailed a code (3 an hour), which `lookup_confirm` takes (10 tries a day an address) for the server, so guesses neither lock a company's staff out nor learn who works there (`missCounts`, `lookupStep`, `EMAIL_CODES`). A lookup takes its domain's place before the answer is known, a hit giving it back (`give_back_attempt`), so a burst can't slip under the count. They fail closed.
- **Setup**: codes issued via Docket Admin (`C:\Code\Docket-Admin`, the `owner` function: logins in `owners` with authenticator, changes in `owner_events`) or `scripts/directory-admin.mjs code`. Emailed codes: ten tries a day per setup, address and code; a code starts five setups a day; same code and address resume. One setup, one organisation (`organisations.setup_id` unique).
- Own-Supabase setups finish in the starting app (`supabase_connect` → `docket://setup?finish=` → `setup_finish` with the setup token). Only Docket-hosted servers get Docket's mail login.
- `provisioner` (scheduled every minute while working) builds step by step; each Supabase call has a time limit; switch-off pushes run in parallel before the 40-second work, each held to 5 seconds in the database.
- **Releases**: `scripts/server-release.mjs` from what's committed; automatic-upgrade organisations update within minutes; the live server stays `upgrades = manual`.
- An upgrade runs migrations, then functions, so a server runs the new database under the last release's functions meanwhile. A release's migrations keep those working: add, don't drop, rename or tighten what they use. The script refuses a new migration that does (`breakingStatements`) unless `--breaking` is given after checking.
- A failing upgrade keeps its `error` and the release it had, tries every minute five times, then hourly (`upgradeDue`); Docket Admin shows it, Retry tries it at once (`owner` `retry`), and Upgrades switches automatic and by hand (`owner` `upgrades`).
- A connection whose refresh Supabase refuses is lost (`connections.lost_at`, `ConnectionLost`), asked hourly, back once a refresh works. An organisation on its own Supabase gets a reconnect link from Docket Admin (`owner` `reconnect_link`, 7 days, shown once): `supabase_connect?reconnect=` opens the consent screen, and the grant replaces the old one only if it reaches that organisation's project. Docket's own is connected again with `connect-hosting`, its connection's tokens replaced in place.
- Directory deploys with `FUNCTIONS_ROOT=directory/supabase/functions`; see `directory/README.md`.
- **Usage**: `provisioner` reads each hosted, connected organisation's `usage_report` once a UTC day after 03:00 (`usageDue`, `readUsage`; `provisioning_due` wakes it for that too), pushing the 100 GB a person and Docket's adjustments (`storage_adjustments`, `owner` `storage_adjust`), into the directory's `usage_days`. `owner` `statement` bills extra storage at $10 a 100 GB block on the month's daily average over the allowance, capped at the admin's most (`statement`, `_shared/rules.ts`). New hosted organisations start with a 30-day Recycle Bin.
- **Suspension** (`directory-admin.mjs suspend`, `resume`, `until <day>`): sign-ins refused, a signed licence (ECDSA P-256, `LICENCE_KEY`, 14 days max), `organisations.suspended_at` set on every reachable server, so `caller_gate` reports `suspended` and functions and `mcp` refuse with `organisation_suspended`. Nothing deleted.

## Crashes

- `crash_reports` via `record_crash` (`bug_administration`, any signed-in caller); `action=crashes`: latest 200, global admins. No bug reports from the app.

## Verification

- Turn tasks into checkable success criteria and loop until met.
- `npm install`, `npm run typecheck` (`tsc -b`), `npm run lint`, `npm test`, `npm run check:fn`.
- Unit tests in `tests/functions/` test import-free `_shared` modules directly; move a handler's pure logic into one. New features land with their tests.
- **Test project only** (not in `npm test`; need `SUPABASE_ACCESS_TOKEN`, `DOCKET_TEST_REF`; refuse the live or old ref):
  - `npm run test:access` (`tests/access/`): a fixed world checked against `expectations.ts`; SQL only via `adapter.ts`, so a change to how visibility is computed changes that file alone. Disagreements stay as `it.fails` in `DISAGREEMENTS`. `fileParallelism: false`.
  - `boards.test.ts` (with `board-adapter.ts`, `boardLevel`, `homeSeen`); `board-actions.test.ts` runs real handlers via `board-runner.ts` with a service client (`@supabase/supabase-js`, dev only; `DOCKET_TEST_SERVICE_KEY` or the Management API), as `index.ts` builds it (`callerOf`, `READS`, `MUTATIONS`), all but the entry (sign-in check, Boards switch, rate limits). Its audit lines stay.
  - Scale: `node --use-system-ca tests/scale/seed.mjs <file rows>` (`wipe`), `node --use-system-ca tests/scale/measure.mjs`; baseline `docs/scale-baseline.md`; each wipes only its own ids.

## Repositories and deploy

- `Cloud-Frugality/Docket` is the source of truth; `Cloud-Frugality/Docket-Supabase` is a linked copy of `supabase/`, published by `node scripts/publish-supabase.mjs` after committing, never edited directly. No branches, so pushing applies no migrations.
- Type-only imports between `_shared` modules are erased and read as DRIFT: shared types go in a file every function bundles (`CallerTeams` in `permissions.ts`).
- `docs/reference-schema.sql`: old project schema, reference only.
- The installer and updates live in the public `releases` bucket (`20261202000001_releases_bucket.sql`), written only with the service key by the Windows repo's `scripts/Release.ps1`.
- Don't commit `.env`, `node_modules` or logs.
