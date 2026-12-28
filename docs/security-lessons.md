# Security Lessons: Docket Server, Directory and Scripts

What the security scans found in the server, the directory, the provisioner and the scripts, written as rules so the same mistake is not made twice. Read the sections for an area before working in it, and every security fix adds its lesson here in the same change.

Scans are named by their date: scan 1 is 2026-12-27 (server, fixed in 41be9ca), the directory scan is 2026-12-28 morning (fixed in e12699f, with the app's 503b18b), scan 3 is 2026-12-28 midday.

## Access and visibility

**Check the right the action needs, not the right to see the thing.**
Mistake: setting or lifting a legal hold on a client or engagement needed only read, and removing a file checked Can edit but not the Clients or Engagements write role.
Where: `document_administration/file-changes.ts` `handleSetPlaceHold`, `_shared/document-handlers.ts` `removable` (scan 1 F5, F23; 41be9ca).

**Every read about a file goes through the same gates as the file itself.**
Mistake: versions, history and facts of a file wholly in the recycle bin skipped the bin check that the download link applied. Put the gate in one helper every family-level read calls.
Where: `document_administration/lists.ts` `handleVersions`, `reads.ts` `handleHistory`, `handleFacts` (scan 1 F35, F36, F37; 41be9ca).

**Filter by what the caller sees, never by team alone.**
Mistake: the disposal record, the change feed and the alert email named restricted places to team members who were never let in. Anything that names a place, a file or its path applies the same `sees()` rule as the Documents list, emails and logs included.
Where: `reads.ts` `handleDisposals`, `sync_changes`, `alert_digest` (scan 1 F6, F45, F44; 41be9ca).

**A change that reaches below a place checks every thing below it.**
Mistake: deleting a folder also deleted locked subfolders, and their access lists, that the caller could not see.
Where: `document_administration/folders.ts` `handleDeleteFolder` (scan 1 F47; 41be9ca).

**Row-level security carries the same rules as the functions.**
Mistake: the engagements policy ignored the Own level, and a switched-off organisation's people could still read clients and engagements over REST. When a function's rule changes (Own, suspension, aal2), change the policy too.
Where: `20261129000031_visibility_by_place.sql` policies (scan 1 F24, F30; 41be9ca).

**Show a whole list only to those who may change it.**
Mistake: people whose role cannot write Documents still got an item's full access list with names, end dates and who added them.
Where: `document_administration/access.ts` `handleAccess` (scan 1 F38; 41be9ca).

**An answer must not tell a hidden thing's existence apart from a missing one.**
Mistake: the unique-answer check compared across teams and locked folders and worked as a yes or no oracle, and MCP `create_board` gave a different error for a client id that existed but was hidden. Scope checks to what the caller sees and give one "not found" for both.
Where: `custom_answer_taken` (`20261210000002_unique_answers.sql`), `mcp/tools.ts` `createBoard` (scan 1 F46, F49; 41be9ca).

**Assistants get no more than the app shows.**
Mistake: MCP `list_board_people` returned the email of everyone who could see a board, which the app and `list_people` withhold. A new MCP tool starts from the app's read for the same thing.
Where: `mcp/tools.ts` `listBoardPeople` (scan 1 F32; 41be9ca).

## Ids and input

**Make ids canonical (trimmed, lower case) once, when parsed, before any comparison.**
Mistake: an id sent in capitals did not equal the caller's own id, so a non-manager could add themselves to an approver group or an access list.
Where: `team_administration/approvals.ts` `saveApproverGroup`, `_shared/document-access.ts` `parseAccessPeople` (scan 1 F2, F7; 41be9ca).

**A permission check fails closed.**
Mistake: the Own-level engagement check returned "no objection" when the engagement could not be read, so a whitespace-padded id let an update reach engagements outside the caller's teams. A missing row or a read error is a refusal.
Where: `engagement_administration/actions.ts` `ownEngagementRefusal` (scan 1 F28; 41be9ca).

## Sessions, roles and approvals

**Never decide who may grant rights from a cached copy of the caller's rights.**
Mistake: people and access-role administration read the caller's roles from a 30-second per-instance cache, so a just-demoted admin could give the rights back to themselves. Read the rights fresh for anything that grants access.
Where: `_shared/permissions.ts` `callerContext` (scan 1 F29; 41be9ca).

**Tie an approval to the exact request it approved.**
Mistake: an assistant's approval was matched to any session of the same person, so a password-only OAuth session could use an approval made behind MFA.
Where: `bind_assistant_session` (`20261228000001_assistant_services.sql`) (scan 1 F20; 41be9ca).

**A flow that leaves the app through a browser is finished by the app that started it.**
Mistake: the Supabase consent callback linked whichever browser's grant arrived to the setup named by the state, so a setup-token holder could have Docket built in someone else's Supabase organisation. The callback now holds the grant and the app sends back a one-time value with its own token.
Where: `directory/.../supabase_connect`, `setup_finish` (directory F5; e12699f, app 503b18b).

## Rate limits and abuse

**Count a caller by an address they cannot choose, and an IPv6 caller by its prefix.**
Mistake: the directory counted the first X-Forwarded-For entry, which the caller writes, and later each full IPv6 address, so a new bucket was free for every request. Use the address Cloudflare gives (`callerAddress`) and count IPv6 by its /64.
Where: `directory/.../_shared/base.ts` `tooMany`, `_shared/rules.ts` `callerAddress` (scan 1 F17, directory F6; 41be9ca, e12699f).

**Count and record an attempt in one atomic step.**
Mistake: the limit counted first and inserted afterwards, so requests arriving together all passed. Use one database call that takes and counts (`take_attempt`).
Where: `directory/.../_shared/base.ts` `tooMany` (scan 1 F39; 41be9ca).

**Limit guesses by every key the guesser cannot renew.**
Mistake: email-code guesses were limited per setup, and one setup code could open any number of setups that all guessed the same address's code. Limit by the address and the code as well as the setup.
Where: `directory/.../directory/index.ts` `setupConfirm` (directory F7; e12699f).

**Claim a one-time thing atomically before creating what it pays for.**
Mistake: `setup_hosting` checked the setup's organisation and then inserted with no lock, so one setup code made many hosted organisations. A unique column (`organisations.setup_id`) makes the second insert fail.
Where: `directory/.../directory/index.ts` `setupHosting` (directory F3; e12699f).

**A shared queue is fair, and each person has a cap.**
Mistake: anyone who could read Documents could fill the one FIFO job queue with 5,000-item batches and stall everyone else.
Where: `document_administration/file-changes.ts` `handleBatch` (scan 1 F1; 41be9ca).

**Every call out has a time limit, and one tenant can't hold up the others.**
Mistake: the provisioner's Management API calls had no timeout, and the suspension push ran before its work budget, so one hostile server could stall every run.
Where: `directory/.../provisioner/index.ts` `pushSuspensions` (directory F4; e12699f).

## Files from outside

**One read budget per upload, shared through every nesting level, and charged even when a read is cut short.**
Mistake: each nested message or embedded object got a fresh 64 MB budget, overlapping zip entries re-inflated without limit, and a cut-short read was not charged. Text extraction for assistants needs the same total budget.
Where: `_shared/file-inspection.ts` `inspectOle`, `inspectZip`, `compound`; `_shared/file-text.ts` `officeText` (scan 1 F3, F4, F15, F34; 41be9ca).

**A chain read from a file can loop: track what was visited.**
Mistake: OLE sector and mini-stream chains had no cycle check, so a few KB expanded to 64 MB per read.
Where: `_shared/file-inspection.ts` `compound` (scan 1 F3; 41be9ca).

**Bound every search to its range.**
Mistake: `indexOf` from an offset scanned to the end of the file, so a PDF of many tiny strings made inspection quadratic.
Where: `_shared/file-inspection.ts` `find` (scan 1 F8; 41be9ca).

**Read a format the way the program that opens it reads it.**
Mistake: checks matched raw bytes or paths where Office and PDF readers do not: `.rels` matched case-sensitively, embedded objects found only under `embeddings/`, a hyperlink exemption matched anywhere in the tag, a PDF stream ended at the first `endstream` not its `/Length`, filter chains only inflated, RTF escapes and split groups not decoded, altChunk and Flat OPC `.xml` not opened, OpenDocument links not read, OLE inside OOXML not inspected, `EncryptedPackage` anywhere taken as "locked", uuencoded and TNEF email attachments not read. Before adding a check, find how the real reader locates the thing.
Where: `_shared/file-inspection.ts` (scan 1 F9 to F14, F18, F19, F21, F25, F26, F31, F48; 41be9ca).

**A part that can't be fully read is a refusal, never a pass.**
Mistake: a partly decoded stream or a filter the code didn't know was searched as it was and passed.
Where: `_shared/file-inspection.ts` `inspectPdf` (scan 1 F12, F19; 41be9ca).

**Switching one check off never switches off the others.**
Mistake: with `contents` off, a file disguised as another kind skipped every other check. Sniff the real kind by its bytes and run its checks.
Where: `_shared/file-inspection.ts` `inspectOle`, `findings` (scan 1 F27; 41be9ca).

## Audit log

**Cut text by characters, or let the database cut it.**
Mistake: cutting by UTF-16 units split a surrogate pair, the insert was refused and the audit line was lost.
Where: `_shared/audit.ts` `writeAudit`, `_shared/document-events-log.ts` (scan 1 F41, F42; 41be9ca).

**A read that must be logged is logged however it is asked for.**
Mistake: a made-up cursor on the first request skipped the `audit_viewed` line.
Where: `audit_administration/reads.ts` `readLog` (scan 1 F22; 41be9ca).

## Other people's projects

**Never put Docket's own credentials in a project Docket does not own.**
Mistake: the provisioner pushed Docket's shared SMTP login into clients' own Supabase projects. Only Docket's hosted servers get Docket's mail; a client's own sets its own.
Where: `directory/.../provisioner/steps.ts` `runStep` (directory F1; e12699f).

## Scripts and secrets

**A token or key never goes on a command line.**
Mistake: `deploy-fn.mjs` and `check-migrations.mjs` passed the Supabase access token to curl as `-H "Authorization: Bearer ..."`, where any program or process audit log on the PC can read it. Headers go in a file only the user can read (`-H @file`, deleted after), as `supabase-calls.mjs` `call` does; a new script uses `call` or `mgmt`.
Where: `scripts/deploy-fn.mjs`, `scripts/check-migrations.mjs` (scan 3 F23).

**Never build a query's filter syntax from typed or customer-chosen text.**
Mistake: `directory-admin.mjs` put a typed organisation name inside a PostgREST `or=()` list, where a comma in the name (which a customer chooses) adds conditions, so `suspend`, `until`, `link` or `add-address` could act on another organisation. Look up with plain `eq` filters, whose value PostgREST takes whole, and refuse more than one match.
Where: `scripts/directory-admin.mjs` `one`, `retry` (scan 3 F25, F47).

**A command that resets state checks the state it expects, in the write itself.**
Mistake: `retry` put any matched organisation back to `setting_up`, which could take a live one out of the directory. It now refuses anything not `failed`, and the PATCH filters on `state=eq.failed`.
Where: `scripts/directory-admin.mjs` `retry` (scan 3 F47).

## Permission checks

**Anything that gives or changes access reads the caller's rights fresh from the database.**
Mistake: board access lists, auditors and engagement owners were allowed on the caller's rights as a function instance had kept them for 30 seconds, so a just-demoted admin could add themselves and keep the access for good. A change passes `fresh` to `callerContext`, `callerTeams` or the board's `callerOf`, or calls `forgetCallerContexts()` before its first check.
Where: `board_administration/index.ts`, `audit_administration/changes.ts` `setAuditors`, `engagement_administration/index.ts` (`handleSetProjectOwners`) (scan 3 F24, F32, F35).

**Forgetting a cache reaches only the instance that forgets.**
Mistake: demoting someone cleared the kept rights in the function that made the change, while every other function and instance kept the old ones. Keep a cached right short (now 5 seconds) and never rely on a forget elsewhere to end it.
Where: `_shared/permissions.ts` `CONTEXT_SECONDS` (scan 3 F31).

**A read in flight must not put an old answer back after a forget.**
Mistake: a read that started before `forgetCallerContexts()` stored its older answer after it, so the change that forgot could still be checked against it. The cache counts forgets and drops an answer read before the last one.
Where: `_shared/permissions.ts` `callerContext` (scan 3 F31).

**Every function that changes things checks rights fresh, not only the admin ones.**
Mistake: people, access-role, team and document administration forgot the cache before a change, but board, audit, engagement and client administration did not. A new function that changes anything reads its caller fresh for non-GET requests.
Where: `board_administration`, `audit_administration`, `engagement_administration`, `client_administration` (scan 3 F24, F32).

## What readers may see

**A line kept on one thing never names another thing whose readers differ; keep its id and name it per reader when read.**
Mistake: a copy wrote the destination client, engagement and folder by name onto the source file's history, and a move wrote where the file came from and went, so anyone who saw the file (its uploader, someone added to it, a share in another team) read the names of restricted places they can't see. Lines now hold `placeRef(kind, id)`, and every read runs them through `placeSight` and `shownDetail`, which name a place only when `clients_for`, `engagements_for` or `folders_for` shows it to the reader (an auditor gets every name) and say "a place you can't see" otherwise. Older lines' quoted names are shown only where the reader sees a place by that name. A folder deleted with its files is no longer named on them at all.
Where: `_shared/document-actions.ts` `handleCopyDocument`, `handleMoveDocument`; `document_administration/folders.ts` (folder move and delete); `_shared/place-refs.ts`; read in `document_administration/reads.ts` `handleHistory` and `audit_administration/context.ts` `toLines` (log, item, export, and the assistants' `get_item_history`) (scan 3 F2, F34).

**Every read of one file applies the same recycle-bin rule, not only the obvious ones.**
Mistake: history, facts, versions and the download link refused a file removed altogether to anyone the recycle bin doesn't show it to, but its approval details, its access list and its audit history did not. Each per-file read now calls `removedFileReadable` (or `familyReadable`) when a version is archived; a new per-file read does too.
Where: `document_administration/approvals.ts` `handleApproval`, `document_administration/access.ts` `accessItem` (also behind `set_access`), `audit_administration/reads.ts` `seenFile` (scan 3 F27, F28, F33).

**A picker that names people shows only the rosters the caller could read anyway.**
Mistake: the alerts read gave anyone with Can edit on one place the names of every member of every active team, while Users and Teams gives a team's roster only to its members and global admins. `members` now covers only the caller's own teams (every team for a global admin, `rosterTeams`); other teams keep their name and count.
Where: `_shared/alert-handlers.ts` `membersOf`, `_shared/alerts.ts` `rosterTeams` (scan 1 F16, scan 3 F16).

**A CSV cell is made text after every separator a spreadsheet might split on, not only at its start.**
Mistake: the audit export put an apostrophe before a value starting with = + - @, but Excel opens a CSV on the PC's list separator (a semicolon wherever the decimal mark is a comma), where a quote that doesn't start the cell holds nothing together, so `Q4 review;=HYPERLINK(...)` ran. `csvCell` now puts the apostrophe before any part after `;`, `,`, a tab or a line break (spaces and quotes skipped) that starts like a formula.
Where: `_shared/audit-rules.ts` `csvCell` (scan 3 F17). The app's own `InsightsRules.NotFormula` checks only the start.

## Limits and assistants

**A limit on what is unpacked is not a limit on what is built from it.**
Mistake: an xlsx read unpacked at most 16 MB, but each cell naming a shared string copied it whole, so one 15 MB string named in 30 cells (a 20 KB file) built a 450 MB string in the mcp worker; the text was cut to 100,000 characters only afterwards. `sheetsText` now counts each cell against `MAX_SHEET_TEXT` before keeping it and refuses past it.
Where: `_shared/file-text.ts` `sheetsText` (scan 4 F5).

**Cap a request body while it is read, before it is parsed.**
Mistake: the mcp function called `request.json()` on a body of any size; the per-field caps (14 MB of base64) and the 20-message batch cap only ran once it was all in memory, so a batch of 20 uploads was 280 MB. `boundedBody` refuses a Content-Length over `MAX_REQUEST_BYTES` and stops reading past it (413), which also leaves room for one upload a request, never a batch of them.
Where: `mcp/index.ts`, `_shared/mcp-protocol.ts` `boundedBody`, `_shared/mcp-tools.ts` `MAX_REQUEST_BYTES` (scan 4 F29).

**Match a person by email only among the emails the caller may read.**
Mistake: list_cards' `assignee` was matched against the real email of everyone on the board's cards, read with the service client, so a hit or a miss told a member whether a guessed address was a colleague's whose email Users and Teams would not show them. `withEmails` now leaves empty every email the caller can't read (`emailsShown`, `readableEmails`: everyone for a global admin, else people sharing a team), so such a guess gets the same "not one of" answer as an address that is nobody's. The same holds for assign, unassign and the audit log's `who`.
Where: `mcp/tools.ts` `withEmails`, `emailsShown`; `_shared/mcp-tools.ts` `readableEmails`, `matchPeople` (scan 4 F30, F49).

**Never hand an untrusted file to a library that has no limit of its own: count what it would unpack first, and refuse what can't be counted.**
Mistake: read_file passed a stored PDF straight to pdf.js, which unpacks any stream whole, so a page whose deflated contents unpack 1000 to 1 filled the worker's memory; once pdf.js has started nothing stops it. `pdfRefusal` now unpacks every deflate stream as pdf.js would (its header rule, packed twice, past an "endstream" hidden in the packed bytes) under `MAX_PDF_STREAM` and `MAX_PDF_UNPACKED`, and refuses encrypted PDFs and any naming LZW, run length, ASCII85, ASCIIHex or Crypt (with `#xx` read in names and object streams looked in), as their bytes can't be told apart. pdf.js then reads a page at a time up to a text limit.
Where: `_shared/file-text.ts` `pdfRefusal`, `mcp/tools.ts` `pdfText` (scan 4 F36, scan 1 F33).

**A name someone else chose is cleaned and cut on the server, not only where it is shown.**
Mistake: an assistant app's name came straight from its own registration, of any length and with line breaks and hidden characters, into the Allow question, the connected apps list and the audit log's `targetName`; only the Windows app cleaned it before showing it, so the log, its CSV and any other reader got it raw. `appName` now turns control, format and line-separator characters, whitespace runs and double quotes into one space and cuts it to `APP_NAME_LIMIT` (100) characters, never through a character made of two, wherever the server reads it.
Where: `_shared/assistants.ts` `appName`; `connection_administration/index.ts`, `mcp/index.ts` (open point after scan 3).

**A tree that anyone can grow needs a depth limit in the database, not only in the screen that draws it.**
Mistake: create_folder and move_folder took any parent, so a script could nest folders thousands deep; the app stopped drawing at 50 (`FolderTree.Deepest`), but `refresh_marks`, every path and the Docket folder in File Explorer would carry the whole chain. The `folder_depth` trigger now refuses a folder deeper than 50, counting a moved folder's own contents, whichever way it is made or moved, and the functions answer "Folders can sit at most 50 deep."
Where: migration `20270105000032_folder_depth_limit.sql`, `document_administration/folders.ts` `isTooDeep` (open point after scan 3).

## Upload inspection

**Find where a tag ends the way a parser does: a ">" inside quotes does not end it. Refuse a tag whose attributes can't all be read, or a part that declares its own entities.**
Mistake: `relationshipTags` cut each tag at its first ">", so `Target="https://evil.example/t.dotm#>"` lost its Target and the remote template passed.
Where: `_shared/file-inspection.ts` `tagEnd`, `tagAttributes`, `tagsNamed`, `relationshipTags`, `inspectOfficeXml` (scan 3 F1).

**An XML prefix can be any length and any letters. Match elements and attributes by local name after any prefix.**
Mistake: patterns allowed only 1 to 64 ASCII characters before the colon, so a 65-letter or accented prefix hid a Relationship tag or an OpenDocument `href`.
Where: `_shared/file-inspection.ts` `PREFIX`, `ODF_LINK`, `attributeValues` (scan 3 F14, F15).

**Decode references as the reader does: XML takes any number of digits; HTML also takes them without ";" and by name.**
Mistake: `xmlPlain` took at most 7 digits, so `&#00000104;ttps:` was not decoded, and web pages Word imports were decoded as XML, missing `&#92` and `&bsol;`.
Where: `_shared/file-inspection.ts` `xmlPlain`, `htmlPlain`, `chunkFindings` (scan 3 F3).

**Read text in the encoding it is in, and refuse what can't be read with confidence (four-byte text, zero bytes in one-byte text, a declared encoding that isn't the one read).**
Mistake: OpenDocument parts and imported web pages were read as latin1 only, so a UTF-16 part hid every link from the checks and still counted as read.
Where: `_shared/file-inspection.ts` `encodingOf`, `decodedText`, `soundText`, `zipPieces`, `chunkFindings` (scan 3 F13, F21).

**A limit that stops a read means the rest is unread: refuse it, never check the part that was read as if it were all.**
Mistake: a PDF object stream that unpacked past 64 MB was cut at the limit and scanned as complete, so a script after the cut passed. A presentation object cut at the budget was taken as whole too.
Where: `_shared/file-inspection.ts` `inspectPdf`, `presentationObjects` (scan 3 F4).

**Find objects the way the reader reaches them. If it goes by offset, look at every offset, not only where a record walk lands.**
Mistake: PowerPoint opens embedded objects and VBA storages by their offset, but the check walked records in order, so one tucked inside an unknown atom's bytes was never seen.
Where: `_shared/file-inspection.ts` `presentationObjects` (scan 3 F6).

**PDF tokens may be separated by any whitespace or comment. Never match a token sequence with exactly one space.**
Mistake: `holdsObjects` wanted one byte of whitespace between the generation number and `obj`, so `5 0\r\nobj` inside a fake image stream was skipped.
Where: `_shared/file-inspection.ts` `holdsObjects` (scan 3 F19).

**A field filled in by another field can't be checked: refuse a fetching field whose name or address contains one, and give text after a nested field back to the outer one.**
Mistake: rich text fields were split at every nested `\fldinst`, so `INCLUDEPICTURE "{QUOTE "\\server\x.png"}"` was read as an empty address plus a harmless QUOTE.
Where: `_shared/file-inspection.ts` `rtfWalk`, `rtfInstructions`, `rtfFieldsFetch` (scan 3 F7).

**A file inside a file gets every check it would get uploaded on its own: email attachments (.eml and .msg), files in a zip, Office documents embedded in older ones. Refuse macro-enabled Office kinds by name, and archives that can't be opened.**
Mistake: attachments were only checked by name, and only attached messages were opened, so a .docm, a .doc with macros, a PDF with JavaScript or a zip with an .exe in an email passed. A .docx embedded in a .doc as a `Package` stream was never opened.
Where: `_shared/file-inspection.ts` `attachedFindings`, `nestedZipFindings`, `nameFindings`, `inspectMail`, `inspectOle` (scan 3 F8, F9, F10).

**Every format that can run something needs its own check, plain text included: SYLK and DDE in CSV and text, DDE links in .xlsx and .xls, Basic kept inline in OpenDocument.**
Mistake: CSV and text were only checked for zero bytes, `xl/externalLinks` and SUPBOOK records were never read, and OpenDocument macros were only looked for in the `Basic/` and `Scripts/` folders.
Where: `_shared/file-inspection.ts` `sheetTextFindings`, `asWhatItIs`, `DDE_LINK`, `workbookFindings`, `ODF_SCRIPT` (scan 3 F11, F12, F20, F22).

**Never let a pattern search to the end of the text from each of many starts. Scan by hand, or bound each search, and refuse a value that doesn't end inside the bound.**
Mistake: `pdfInflations` matched `\[[^\]]*\]` after every `/Filter[`, so a PDF of many unclosed `/Filter[` took time that grew with the square of its size.
Where: `_shared/file-inspection.ts` `pdfInflations` (the 2026-12-28 11:55:01 change scan, F1).

## Known open

- Scan 3 F2/F34 follow-on: the audit log's search still matches an older line's stored detail, so a project owner searching for a name could learn that some line in their scope once named it, though the line shows the name only if they see that place.
- Scan 1 F40: the `apply_template_everywhere` dry run counts records the caller can't see. Judged by design when it was fixed.
- Scan 1 F43: board changes on the shared `app:invalidate` topic carry board ids anyone at aal2 hears. Needs a Realtime topic per board with its own policy.
- Scan 1 F33 / scan 4 F36, what is left: `pdfRefusal` counts deflate only. A page's contents packed with an image filter (DCT, JPX, JBIG2, CCITT) are not counted, nor a filter given as an indirect `/F` reference, and pdf.js has no time limit. Upload still inflates only object streams. A PDF reader in its own worker with a memory limit would close it.
- Scan 1 F50 / scan 3 F20, the DDE part left: a .xls workbook's EXTERNNAME records are not read (a SUPBOOK with no sheets is refused instead), and embedded CONTENTS streams and PDFs inside older Office files (scan 3 F10) are not opened.
- Scan 3 F31: other function instances can use a caller's rights up to 5 seconds old for reads. Every change reads them fresh. A rights version in `caller_gate` would close it.
- Scan 3 F6: PowerPoint embedded objects are found by scanning the bytes for their record, not by following PowerPoint's own index.
- Directory F2: an unauthenticated lookup tells which organisations an address belongs to. Needs an emailed code before the lookup answers; for now misses are limited and a caller trying many addresses is refused.
