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
- Touch only what you must; match the style. Remove what your change left unused; mention older dead code instead of removing it.
- Lint: `oxlint` (`.oxlintrc.json`).

## Function spine

- Every function starts with `withAuthorizedCaller` (`_shared/serve.ts`), which also refuses a caller whose profile isn't active.
- Mutations are a POST naming an `action`, through ONE `MUTATIONS` table binding action to handler and permission. Never key on the HTTP method.
- A large function is split into files beside `index.ts`, which keeps auth, caller context and routing (`deploy-fn.mjs` ships siblings). `document_administration`: `reading.ts`, `lists.ts`, `reads.ts` (changes, download link, history, disposals, jobs), `approvals.ts`, `access.ts`, `folders.ts`, `file-changes.ts` (details, holds, check-out, batch). `team_administration`: `index.ts` (`READS`, `MUTATIONS`), `context.ts` (`TeamContext`), `teams.ts`, `organisation.ts`, `lists.ts`, `categories.ts`, `form-fields.ts`, `approvals.ts`, `templates.ts`. `board_administration`: see Boards.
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
- **Upload**: `document_upload_url` → upload → `register_document` (takes a same-record `folderId`); never base64-in-JSON. Through the record's functions (`_shared/document-handlers.ts`, gates in `_shared/record-documents.ts`), for whoever may change the record; Delete too.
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
- Same run: `sweepOrphans` (objects in the three upload buckets over a day old that no row names, `unregistered_uploads`, rechecked first); `settleUnchecked`; old check-outs; `trim_history`: `opened` lines past `organisations.opened_events_keep_months` (`openedEventsKeepMonths`; null keeps; no other kind is ever trimmed), sync log over 90 days, rate-limit buckets idle a day; crash reports kept 90 days. Setup in `supabase/README.md`.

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

- `alerts`: a client, engagement or folder (and below, by `files.path`), a recipient (person, team, approver group), kinds (`added`, `changed`, `removed`, via `private.alert_change`), timing (`now`, or `daily` 07:00 organisation time). `_shared/alerts.ts`.
- `action=alerts`: a manager (`can_edit`, team admin, global admin) sees all, the groups offered (with `teamId`) and `members` of the caller's own active teams (all for a global admin, `rosterTeams`) and of groups; others see theirs. `save_alert` (anyone who sees the place, for themselves; others' by a manager), `remove_alert`, `action=my_alerts`, `opt_out_alert` (`alert_opt_outs`).
- `alert_sender` (pg_cron, five minutes, `CRON_SECRET`) reads `alert_digest`: active people only, files each sees at their Documents read level, not their own changes, under two days old, opt-outs honoured. One email per person per run through Resend (`RESEND_API_KEY`, `ALERT_FROM`), marked sent (`alert_cursors`) only once Resend takes it; without both secrets nothing sends.
- History lines keep the path as written (moves also send `moved_away`); timing switches note `timed_from`, `previous_timing`, so nothing sends twice. `drop_alerts` removes alerts whose place or recipient goes.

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

- `audit_administration` `action=dashboard`: `scope=all|team`, `days` 7, 30, 90, 365, or `start`/`end` up to 366 days (`parseDashboardSpan`, `_shared/dashboard-rules.ts`; SQL `dashboard_summary`, last in `20270102000301_insights_review.sql`; `p_start`, `p_end` only when sent). Holdings and the span against the one before.
- `attention` (by the reader's days): waiting over 7 days, sent back, no category, drafts unchanged 90 days, retention ending within 30; check-outs are never counted.
- `unusual`: up to five people opening or reading (downloads, previews, assistant reads; `20270105000033_unusual_counts_reads.sql`) at least five times their previous 90 days, scaled, and at least twenty (`isUnusual`).
- **It names people, so it uses the log's scope rule, never an engagement's**; each read writes `audit_viewed` with what it was narrowed by, not to whom.
- Picks (`parseDashboardFilter` → `p_filter`, `20261231000005_dashboard_filters.sql`): `person`, `did`, `from`, `endings`, `client`, `category` or `none`, `status`, `approval`. File picks narrow the log to those files; log picks narrow files to those touched; a breakdown ignores its own pick.
- `cards` (`dashboard_cards`): open means not archived and not in a Done stage; finished means entered the Done stage it is in. Gives blocked, overdue, due, added and finished against the span before, time to finish, and breakdowns by person, board, priority, status and age (`ages`, five groups, and `oldest`). Takes only `person` (cards given to them) and `client` (its boards and its engagements' boards) picks. `action=card_list&which=` (`dashboard_card_list`, `CARD_LISTS`, 200 with `total`), logged likewise.

## Boards

- People see stages (messages and audit details say stage: "Stages saved.", "That stage is not one of this board's."); tables, code, parameters and error codes keep `column`.
- Tables: `boards`, `board_columns`, `board_cards`, `board_labels` (a card's `label_ids`), `boards.fields`. A board may have a home: a client or engagement of its team.
- `board_administration`: `index.ts`, `actions.ts` (`READS`, `MUTATIONS`; apart so access tests run handlers), `context.ts` (`callerOf`, `loadBoard`, `loadCard`, where every handler starts), `setup.ts`, `cards.ts`, `news.ts`, `files.ts`.
- Not an access-role entity. No emails or alerts. Deleting a card or board is for good.

### Who may do what

- `boardLevel` (`_shared/boards.ts`) is the one rule. Global admins and the team's admins manage every board; others get only what `board_access` gives (people, teams, groups: Can view, Can comment (`can_comment`, `canComment`), Can edit; replaced by `save_board_access`, logged `access_set`). Team membership alone gives nothing.
- Levels (`reaches`, `levelRefusal`): view reads and marks comments read; comment adds and edits or deletes its own comments, reads `board_people`; edit changes cards, checklists, file links, resolves comments, archives, copies, moves cards; manage sets up, archives and deletes the board, and alone deletes cards (`delete_card`: "Only this board's managers can delete a card. Archive it instead.").
- **A board whose home the caller doesn't see (Documents rule, admins included) is level none and reads as not there**: `withLevels` reads `clients_for`, `engagements_for` once (`seenHomes`, `homeSeen`; an engagement's board by the engagement alone); card history in `audit_administration` too.
- Card people, checklist people and mentions must see the board when added (`boardPeople`, `board_home_seers`). `board_people` gives `lastSignInAt`.
- Copied access lists are checked for the copy's team (`entryFaults`); unnameable entries are dropped.

### Stages and cards

- One Done column at most. A limit is a rule only with `limit_holds` (`limitHolds`): then creates and moves are refused when full (`column_full`, `board_column_check`). A colour is kept but never asked for.
- `board_columns.min_hours`, `max_hours` (whole hours 1 to 8760, either empty; `minHours`, `maxHours`; `save_column_times`, `parseColumnTimes`; kept by `save_board_columns` unless sent); `board_cards.entered_at` (`enteredAt`) set by trigger when `column_id` changes. The server only keeps them.
- `save_board_columns` removes columns left out; one with cards needs `moveCardsTo` (`columnMoves`); cards move as they are, writing a `card_moved` line each (500 a column, then one counting line).
- `pos` with gaps of 1024 (`board_card_pos` renumbers only when needed). API `index` is the place in the column; `position` on a face is only order.
- `board_cards.status`: `CARD_STATUSES` (`not_started`, `in_progress`, `blocked`, `completed`) and `priority`: `CARD_PRIORITIES` (`low`, `medium`, `important`, `urgent`), always set (start `not_started`, `medium`), optional on `create_card`, `update_card` (`parseCard`).
- **Moves set status in the same call** (`card_status_after_move`, mirrored by `statusAfterMove`, `_shared/card-status.ts`, which `move_card`, `update_card` and `move_card_to_board` answer with): into Done, `completed`; out of Done, `in_progress`; first stage to a later one, `not_started` becomes `in_progress`; `blocked` never changes; a status sent with the move wins. Nothing else comes from the column.
- **IDs**: `code` (`C-`/`B-` plus eight, `record_code`, never changed; copies get their own, a moved card keeps its) on every card and board, beside the `id` `create_card`, `copy_card` and `create_board` answer with. `number` per board, never reused (`board_card_numbers`).
- **Revision**: every `update_card` and column move raises it; a sent stale `revision` is a 409 ("Someone changed this card. Read it again.").
- `update_card` with `columnId` (`index`) moves in the same save, checking leaving (`leaveRefusal`) and entering (`addRefusal`, `parseCardAnswers`). `create_card` takes `checklist` and `fileIds` (`filesToLink`), all or nothing.
- **Serialised writes**: reorders are one RPC locking the board's row (`move_board_card`, `create_board_card`, `update_board_card`, `delete_board_card`, `archive_board_card`, `save_board_columns`). Maximums are checked inside the writer: checklist 50 (`add_board_check`), comments 150 with replies (`add_board_comment`; a card over it keeps them), files 50 (`attach_board_files`), column limits, unique answers. `cardRefusal` reads the database's reason.
- **People**: `board_card_assignees.role` (`CARD_ROLES`: `responsible`, `accountable`, `consulted`, `informed`, `involved`), `added_at` (kept through a role change, fresh when re-added); sent as `assignees` (`[{ id, role }]`, default `responsible`; the older `assigneeIds` still works and leaves existing roles alone). Read as `id`, `displayName`, `role`, `addedAt`, `countryCode` (`profiles.country_code`), responsible first (`orderAssignees`). Any role puts it in My Cards; role changes are in `card_assigned`.
- Checklist items: `board_card_checks.assignee`, `due_date` (`assigneeId`, `dueDate` on `add_check_item`, `update_check_item`; `parseCheckDetails`).
- **Archive**: `archive_card` (`archived_at`, `archived_by`; `card_archived`, `card_restored`) leaves the board, My Cards, search and counts; `archived_cards` lists; readable and deletable, not changeable ("Restore this card first.", `loadCard`); restores go to the column's end (or the first column). `archive_done_days` (`archiveDoneDays` on `update_board`, 1 to 365 or null): hourly `board-archive-done` runs `archive_done_cards`, audit line, no actor.
- **Copy** (`copy_card`, `copy_board_card`): after the original as "Copy of ...", with description, due date, labels, priority, answers and people still seeing the board, no comments or files, checklist unticked if asked, never a unique answer (`copiedAnswers`), logged `card_created`. **Move to another board** of the team the caller can change (`move_card_to_board`, holding both boards): keeps checklist, comments, files; drops labels; keeps matching answers and people who see it; new number; `card_moved_board`. Both are checked as new cards.
- **Files** link by file (`board_card_files.file_id`), following versions, gone when the file is purged. Attaching needs sight (as `attach_files` checks); reads give only files the reader sees (`register_for`, Own on top) plus `hiddenFiles`, never binned ones.
- `search_cards` (`parseCardSearch`): a team's cards by title, description, number or ID, whole or in part. `board`, `my_cards`, `search_cards`, `archived_cards` take heavy-read tokens.

### Fields, comments, templates, news

- `parseBoardFields`; answers `custom` (`parseFormAnswers`); `unique` within the board (`uniqueAnswers`, `board_answers_check`, `answer_taken:<key>`).
- `boards.field_rules` (`{ field key: { columns, add, leave, leaveAll, hidden } }` of column ids; `rules` on `save_board_fields`, read `fieldRules`; `parseFieldRules`, `storedFieldRules`): shown in all columns unless `columns` or `hidden`; required where shown with `required` or `add` (`requiredIn`; `addRefusal` on every create; `parseCardAnswers` on an answers save, leaving other columns' answers alone); can't leave `leave` columns unanswered (`leaveRefusal`, `heldIn`); `leaveAll: true` is every column, later ones too. Moving in is checked as a new card (`moving`). `save_column_fields` sets fields' state in one column (`hidden`, `shown`, `add`, `leave`), leaving the rest (`setColumnStates`); a required field named stops being required and gets `add` where it showed. A removed column leaves the rules.
- Comments: authors edit while they may change cards (`update_comment`, `mayEditComment`, `edited_at`); editors resolve or reopen (`resolve_comment`, `resolved_at`, `resolved_by`); resolved ones reopen before edits. Replies (`parent_id`, `parentId` on `add_comment`) sit under the thread's first comment (`threadOf`), one level; only a first comment is resolved; a resolved thread takes no replies or reply edits; deleting a first comment deletes replies. `mentions` (`mentionIds` on `add_comment`, `update_comment`; 20 max, `parseMentionIds`) are of people who see the board, kept and read back; nobody is told. `board_card_reads`, `mark_comments_read`, `unreadComments`; 30 threads a read (`COMMENT_THREADS`, `threadPage`, `moreComments`, `card_comments`).
- `archive_board` (`board_archived`, `board_restored`): out of `boards` unless `archived=1`; reads with `archived: true`; only restore, delete, copy and save-as-template work ("Restore this board first.", `loadBoard`, by request method).
- `board_templates` (team admins): columns with times, labels, fields without ids and rules by column place from 0 (`templateOf`, `board_templates.field_rules`, `rulesFromTemplate`); copies take access, never cards.
- `card_news` (polled, every board the caller sees): since `since`, put on a card, mentioned, given a checklist item, never by themselves (`board_card_assignees.added_by`, `added_at`, `board_card_checks.assigned_by`, `assigned_at` by trigger), plus cards coming due; `board_card_news`, narrowed to visible boards; returns `nowUtc`. Not logged.
- Audit: card files counted, never named (`filesText`). Deleting comments, checklist items, file links, templates, cards and boards goes through `audited`. `cardCreatedText` names assignees; `commentEditedText` never quotes words.

## Assistants (`mcp`)

- Assistants act as the signed-in person through `mcp` (MCP over JSON POSTs, stateless, tools only), via Supabase Auth's OAuth 2.1 server (beta). `oauth_consent` only redirects to `docket://consent?authorization_id=`; the app uses `connection_administration` (`list`, `authorization`, `approve`, `deny`, `disconnect`, `save_mine`). Return addresses must be https (or http on localhost); app names are cleaned and cut to 100 characters (`appName`).
- **OAuth tokens are aal1**, so every other function refuses them. `mcp` takes one only when its session is bound to an aal2 approval in `assistant_approvals` (RLS on, no policies), tied to its one sign-in request (`bind_assistant_request` trigger on `auth.sessions`), read by `bind_assistant_session`; no other session takes it. Otherwise a stolen password could approve an app and skip MFA.
- Connections last 14 days (`caller_gate`); then `end_assistant_connection`, and hourly `end_expired_assistants`.
- **Three layers, an app getting only what all allow** (`allowedFor`, `_shared/assistant-services.ts`): the organisation's `assistants` (`off`/`on`) and `assistant_services` (service → `ASSISTANT_ABILITIES` keys: `files.find`, `files.read`, `files.upload`, `files.details`, `files.organise`, `places.see`, `places.folders`, `places.records`, `places.edit`, `boards.see`, `boards.comment`, `boards.cards`, `boards.create`, `boards.manage`, `people.see`, `audit.read`; unlisted services off; global admins via `assistantServices`, unknowns refused by name; `assistant_abilities` unused); the person's `assistant_preferences` (off until on, `assistant_settings_saved`); and the approved connection.
- Services `anthropic`, `openai`, `google`, `microsoft`, `other` (`SERVICE_NAMES`) from ALL the client's return addresses in `auth.oauth_clients`, read by `bind_assistant_session` and `assistant_authorization` (`serviceOf`: https on exact `HOSTS`, never whole domains, and subdomains; mixed, local http or anything else is `other`).
- A layer off: 403 naming it and where to fix it (`offMessage`). `authorization` gives `service`, `serviceName`, `serviceAllowed`, `mineOn`, `abilities`; `approve` is refused while any layer is off or empty.
- **No tool deletes, archives, approves, or changes access, settings or people**, whatever is ticked: no board access, no stage or label removal (sent whole), file status only Draft, Final or Signed. The only removal is a checklist item.
- Each tool has one ability (`mcp-tools.ts`); a field needing another is hidden and refused (`upload_file` details need `files.details`). Tools run the app's own handlers in-process (`actions.ts` of `document_administration`, `client_administration`, `engagement_administration`, `board_administration`; `team_administration`'s `teams.ts`; `audit_administration`'s `reads.ts`; shipped as `<function>/<file>.ts`), so never more than the person.
- Cards update with the revision `get_card` or `list_cards` gave; `create_cards` takes 50 and carries on past failures. `read_file`: text in parts (`offset`), images up to 100 KB, draw.io unpacked; logged `viewed`, `purpose=assistant`. `list_board_people` uses profiles, never Auth's users, and emails only of the caller's teams (all for a global admin). `list_people` (`readOrganisationAndTeams`, `readMembers`). `search_audit_log`, `get_item_history` run `readLog`, `readItem` with the same scopes; `audit_viewed` names the app (`AuditContext.via`); item history (`recordHistoryRefusal`) logs `assistant_searched`. A create refused for a required field names every required field.
- Searches, connecting and disconnecting are logged (kind `assistant`); every change adds `assistant_changed` naming the app.
- Text people wrote is marked as content (`asContent`, `CONTENT_NOTE`). Every read takes a token; a batch holds 20 messages.
- `_shared/assistants.ts`, `mcp-protocol.ts`, `mcp-tools.ts`, `file-text.ts`.

## Form fields

- Client, engagement, folder and category forms take extra fields (`parseCategoryFields`, `_shared/document-fields.ts`). The organisation's are global admins' (`document_categories.fields`, or `form_field_sets` with no team); team admins only add their own (`form_field_sets` with the team), never reusing an organisation key or name; the organisation can't take a team's key.
- Effective fields: organisation's then team's (`effectiveFields`, `parseFormAnswers`, `_shared/form-fields.ts`, `_shared/form-field-sets.ts`); answers are `custom`. Required fields block creates and any save sending `custom`; without `custom`, answers stay. Keys never change; removed fields' answers are kept but not shown or checked (a category change drops old answers). `resource=form_fields`; `save_form_fields` (whole, logged).
- Type settings (omitted when unset): text `lines`, `maxLength`, `format`; number `min`, `max`, `decimals`, `prefix`, `suffix`; text `format` is alphanumeric, digits, email or url; date `mode` (datetime, range), `earliest`, `latest` (a day or `today`, a day's slack); choice `multiple`, A to Z sorting, its search box, pills, one typed answer (`other`, `otherMaxLength`); `country` takes no `options`, a two-letter code in capitals (`isCountryCode`); `help`, `default` on any; `checkAnswer` enforces. Answers are text (`2026-12-10T14:30`, `2026-01-01/2026-03-31`, `A; B`).
- `showWhen` on another field or a form's own `built-in:<id>` (`builtInTokens`, not on categories; `builtInAnswers` from the record as saved, exact match): hidden fields aren't asked or kept; `showWhenRefusal`; a rule naming a removed field shows it and is refused at next save.
- `unique` text and numbers, capitals aside (`takenAnswer`, `custom_answer_taken`); a team's within the team, a file's within its category; asked only of someone who may save. Field `key`s never change.
- `layout` places own fields among extras (`parseLayout`, `BUILT_IN_FIELDS`).
- **Own fields**: mandatory (`MANDATORY_FIELDS`: name; engagement client, team, type), restored by `parseLayout`. Standard (`STANDARD_FIELDS`: industry, country, reference, dates, priority) on client, engagement or folder forms only while the layout names them; with no layout, `DEFAULT_BUILT_INS` (client industry, country; engagement reference, country, dates; folder none). Priority (`PRIORITIES`: Low, Medium, Important, Urgent) is kept as the word, on no form until added, never limited, unrelated to card `priority`. Required only per form (`required`, `form_field_sets.required`).
- Standard answers are `standard` by id (`parseStandardAnswers`): only on-form fields; omitted ones cleared; no `standard` leaves them; an answer to a field since removed is kept, not sent; stored in columns (`standardToRow`, `standardFromRow`) or `standard` jsonb.
- Limits (`organisations.standard_limits`, `limits`; empty list lifts): country and industry, one per field across forms (a field left out keeps its limit), read as `options`, `limitedTo`, the industry's `allOptions`; answers must be offered or already held; the country lock wins; no other country in Docket is limited.
- `standardSettings` (`form_field_sets.standard_settings`, `parseStandardSettings`): `help`, `default` (checked as an answer; dates have none), `placeholder` (the three text ones), `showWhen` (an extra, mandatory or other standard field on the form); sent, they replace the form's whole; a field off the form keeps none; read back on its `standard` entry.
- One pass over both kinds (`parseRecordAnswers`); hidden standard fields aren't required, checked or kept.
- New industries go in `INDUSTRIES` and a migration on `public.industry`; never removed or respelled.
- **System fields**: `code` (`L1-`, `L2-`, `L3-` plus eight, no 0, O, 1, I or L; `record_code`; never changed; searchable whole), created and changed by and when.
- **List columns**: `teams.list_columns` (`LIST_COLUMNS` or `custom:<key>`, `_shared/list-columns.ts`; null is the app's default), saved by team or global admins with `save_list_columns` (`team_settings_saved`), read as `listColumns`.

## Directory and organisations

- A client's server is this repo's `supabase/` on its own project: Docket's (hosted) or the client's own, via Docket's Supabase OAuth app.
- `directory/` holds only which server each organisation has, hashed sign-in addresses and setup progress; never documents or people. Addresses join on invite (`DIRECTORY_SECRET`, `_shared/directory.ts`) and leave on delete; one in several organisations picks. No domain proof.
- The app asks it first (`directory` function, `lookup`).
- **Counting**: by Cloudflare's address (`callerAddress`, never the first X-Forwarded-For; IPv6 by /64, `countedAs`), one step (`take_attempt`). Lookups stop for the hour after 20 uninvited addresses from an address, 60 from an IPv6 /48, or 200 at a domain (`missCounts`, `attempts_over`), and fail closed.
- **Setup**: codes issued via Docket Admin (`C:\Code\Docket-Admin`, the `owner` function: logins in `owners` with authenticator, changes in `owner_events`) or `scripts/directory-admin.mjs code`. Emailed codes: ten tries a day per setup, address and code; a code starts five setups a day; same code and address resume. One setup, one organisation (`organisations.setup_id` unique).
- Own-Supabase setups finish in the starting app (`supabase_connect` → `docket://setup?finish=` → `setup_finish` with the setup token). Only Docket-hosted servers get Docket's mail login.
- `provisioner` (scheduled every minute while working) builds step by step; each Supabase call has a time limit; switch-off pushes run in parallel before the 40-second work, each held to 5 seconds in the database.
- **Releases**: `scripts/server-release.mjs` from what's committed; automatic-upgrade organisations update within minutes; live NTT stays `upgrades = manual`.
- Directory deploys with `FUNCTIONS_ROOT=directory/supabase/functions`; see `directory/README.md`.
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
