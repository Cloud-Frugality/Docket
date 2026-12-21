# Team-owned work and locks

The design for making everything a team's, letting team admins lock any part of it, and inviting people by code. Agreed with the owner on 2026-11-27; build from this, and update it if a decision changes.

## The model

- **Team → Client → Engagement → Folder → File.** Every client has an owning team (`clients.team_id`); everything under it is that team's. Two teams can each have a client of the same name: they are separate records and neither sees the other's.
- **Who sees a team's work**: its members and global admins, and anyone added to or shared a part of it.
- **Access roles still decide what you may do.** Inside your teams, All means every record of that kind; Own means clients you created, engagements of your teams, files you uploaded. Global admins see and may act on every team.
- **One team at a time.** The Windows app picks a team (global admins may pick any); every list is narrowed to it (`teamId`). Shared with Me spans every team.

## People added to an item, and locks (as OneDrive does it)

- **Adding a person.** Any client, engagement, folder or file can have people added to it: any Docket user, in the team or not. They see that item and everything inside it, and it shows under Shared with Me. It is permanent until they are taken off. Each person added is **Can view** or **Can edit**, and their access role still caps what they may do.
- **Locking.** Any client, engagement, folder or file can be **restricted**. Then only the people added to it, the team's admins, global admins and (for a file) its uploader see it. The rest of the team sees no sign of it.
- **One rule decides who sees an item.** You see it if any of these holds:
  - you are a global admin, or an admin of its team;
  - it is a file you uploaded: you uploaded its first version. Then it is yours whole, every version of it. Uploading a later version of someone else's file gives you nothing by itself;
  - you are added to it;
  - you see the item above it, and it is not locked against you.
  - The team's top level counts as seen by its members.
- **What the rule gives.** Being added to a folder inside a locked engagement shows that folder and what is in it, not the rest of the engagement. A lock deeper down still keeps out everyone not added there.
- **A file is seen whole.** Whoever sees a file sees every version of it, and a version count never counts versions someone can't see.
- **Can view wins.** Who may change an item (their access role still caps it): its team's admins and global admins always; otherwise the nearest item at or above it that the person is added to, at or below every lock above, decides: Can view there means view only, even for a team member who could otherwise change it; Can edit means they may. Added nowhere that counts, a team member may change what no lock covers, and a locked file's uploader may change it. A share never lets anyone change anything. This holds for clients, engagements and folders as for files.
- **A disabled person sees nothing**, in the database as well as at the door (`withAuthorizedCaller`).
- **Who decides.** The team's admins and global admins add people and set locks. An uploader may lock their own file and add people to it, while they can still edit it and nothing above it is restricted: inside a place an admin restricted, only the admins decide.
- **Where it is kept.** `document_access` is the list of people added. It gains `client_id`, `engagement_id` (one target per row: client, engagement, folder or file family) and `can_edit`. Rows name people; existing team rows are expanded to the team's members.

## Shares (until December 2026)

Shares and people added are now one list, `document_access`: a person or a team, Can view or Can edit, with an end or none. The table is gone; what follows is how it was.

- A share gives a Docket user **view-only** access to one item and what is inside it, **until an end date** (`document_shares.expires_at`; none means until taken back). The person who shared it, the team's admins and global admins can take it back.
- Nobody shares an item with themselves. A share someone gives a team they are in opens nothing more to them, and someone whose Documents write is Own shares only the files they uploaded (the item's team admins and global admins aside): a share must not be a way to widen what the sharer sees.
- A share never opens a lock: a locked item, or anything inside one, cannot be shared. To give someone a locked item, add them to it.
- Links for people with no Docket account (external clients) are later, separate work.

## How it is worked out

- Each folder and file keeps its **path** (client, engagement, the folders above, itself) and its **nearest lock** at or above it (`lock_root`); an engagement keeps its nearest lock too. Triggers keep them when a lock changes, a folder moves or a file moves (`private.refresh_marks`).
- Each query reads the caller's **access context** once (`private.access_context`): active or not, global admin or not, their teams and the ones they run, what they are added to (and Can edit or not) and the shares to them or their teams that have not run out.
- With those two, one row's answer needs no other row (`private.sees`, `private.can_edit`), so a list is filtered, ordered and paged at its indexes. Being added counts when the addition is at or below the nearest lock; a share or team membership only where nothing on the path is locked.
- The functions read through `register_for`, `clients_for`, `engagements_for`, `folders_for` and `places_for` (plain SQL that Postgres inlines into the query PostgREST makes) and the list functions (`list_documents`, `document_column_values`, `document_facets`, `document_bin_tree`, `document_folder_counts`, `document_state_counts`, `waiting_documents`, `document_category_counts`), which take the list's filters as one object (`listArgs` in `document-list.ts`). A file's category is its `category_id`; these read its name by join, so the filters and answers still speak in names.

## The visibility check

- One loader and one set of pure rules in `_shared`, tested, used by every function that reads or changes clients, engagements, folders or files. It replaces the separate Own, team and restriction filters each handler builds today.
- **Loaded once per request**:
  - the caller's teams and the ones they administer;
  - whether they are a global admin;
  - the locked clients, engagements and folders they may not pass;
  - the files and folders shared with them.
- A read that skips it is a leak.
- The database policies on `clients` and `engagements` get the same team rule as a second guard. File tables stay closed to the API, as now.
- **Fixed on the way:**
  - the category counts in `team_administration` (open to everyone, counting restricted files);
  - `all_folders` and `folders`, which list folders on records the caller cannot see;
  - `team_administration`'s own global-admin test, which still accepts Own.

## Names, for folder sync

- **Unique within their parent**, ignoring case:
  - clients within a team;
  - engagements within a client;
  - folders within a folder (already enforced);
  - files within a folder: one live family per name.
- Clients and engagements get unique indexes.
- Files: one live file of a name in a place is the `files_live_name` index; the functions check first for a friendly message (`fileNameTaken`) and turn the index's refusal into the same message.
- **The migration renames existing clashes** with " (2)", " (3)", before the extension for files.

## Change log, for folder sync

- `sync_log` (bigserial id, team_id, kind, item id, action, at, parent_id, name), written by triggers on clients, engagements, folders, files, `document_access`, `team_members` and check-outs (a file, changed). The team, parent and name come from the row itself, so a line written while a client is being deleted still has its team. A file moving between a client and an engagement is one row changing, so it logs one "moved". Working the markers out again is not logged; the lock or move that caused it is.
- **Kinds**: client, engagement, folder, file, access, share, member. **Actions**: created, renamed, moved, changed, removed, restored, deleted, locked.
- A sync client reads it from its last id. A lock change is logged because it can make things disappear from someone's view without anything being deleted.
- **Lines are kept 90 days** (the nightly `trim_history`). A sync client whose last id is older than the oldest line left, or that has not synced for 90 days, can't trust the log to be whole: it does a full resync (reads everything it sees again) and carries on from the newest id.

## The data migration

- **Clients are split per team.** For each client, the teams owning its engagements each get a copy holding their own engagements. Each copy also gets:
  - the client's legal entities, with the engagements' client entity pointing at the copy;
  - the client's approval rules.
- **The client's own files and folders stay on the original.** That original goes to the creator's team: the creator's team that owns most of its engagements, else the creator's first team. If the creator is in no team, it goes to the team owning most of its engagements.
- **A client the steps above leave without a team** is reported in the dry run, for the owner to place.
- **Existing restrictions become locks.** The people named stay added, Can edit, whatever team they are in, so nobody loses access. Team rows become that team's members at the time.
- **Existing shares stay**, with no end date.
- **Dry run first**: run on the live database inside a transaction that ends by raising the before and after counts, so nothing is kept. Then the owner says go.

## Approval routing

A client's file now has a team. It routes like an engagement's file: the client's rule, then the team's rule, then the team's default approvers, then its team admins, then global admins.

## Invitations by code

- The invite email carries `{{ .Token }}`, a 6-digit code, instead of a link to a web page.
- The Windows sign-in card has "Have an invitation code?": email and code, `verify` with `type: invite`, then the password and authenticator steps.
- Users and Teams gets **Resend Invitation** for someone who has not signed in yet (`people_administration`, `resend_invite`).
- Email codes last 24 hours (`mailer_otp_exp` 86400, the most Supabase allows); reset codes last as long. The Windows copy that says a reset code expires in 15 minutes changes with it.
