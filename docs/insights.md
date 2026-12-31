# Insights dashboard

Read this before working on the Insights dashboard. The rules in `CLAUDE.md` hold here too.

## Insights dashboard

- `audit_administration` `action=dashboard`: `scope=all|team`, `days` 7, 30, 90, 365, or `start`/`end` up to 366 days (`parseDashboardSpan`, `_shared/dashboard-rules.ts`; SQL `dashboard_summary`, last in `20270102000301_insights_review.sql`; `p_start`, `p_end` only when sent). Holdings and the span against the one before.
- `attention` (by the reader's days): waiting over 7 days, sent back, no category, drafts unchanged 90 days, retention ending within 30; check-outs are never counted.
- `unusual`: up to five people opening or reading (downloads, previews, assistant reads; `20270105000033_unusual_counts_reads.sql`) at least five times their previous 90 days, scaled, and at least twenty (`isUnusual`).
- **It names people, so it uses the log's scope rule, never an engagement's**; each read writes `audit_viewed` with what it was narrowed by, not to whom.
- Picks (`parseDashboardFilter` → `p_filter`, `20261231000005_dashboard_filters.sql`): `person`, `did`, `from`, `endings`, `client`, `category` or `none`, `status`, `approval`. File picks narrow the log to those files; log picks narrow files to those touched; a breakdown ignores its own pick.
- `storage` (`20270106000003_storage_in_insights.sql`): every stored version, the Recycle Bin's too, by client (current, older, bin; eight), team (only across teams; twenty) and uploader (eight; one gone counts with no id or name). Each ignores its own pick (client; person, for uploaders).
- `cards` (`dashboard_cards`): open means not archived and not in a Done stage; finished means entered the Done stage it is in. Gives blocked, overdue, due, added and finished against the span before, time to finish, and breakdowns by person, board, priority, status and age (`ages`, five groups, and `oldest`). Takes only `person` (cards given to them) and `client` (its boards and its engagements' boards) picks. `action=card_list&which=` (`dashboard_card_list`, `CARD_LISTS`, 200 with `total`), logged likewise.
