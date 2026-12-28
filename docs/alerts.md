# Alerts

Read this before working on alerts. The rules in `CLAUDE.md` hold here too.

## Alerts

- `alerts`: a client, engagement or folder (and below, by `files.path`), a recipient (person, team, approver group), kinds (`added`, `changed`, `removed`, via `private.alert_change`), timing (`now`, or `daily` 07:00 organisation time). `_shared/alerts.ts`.
- `action=alerts`: a manager (`can_edit`, team admin, global admin) sees all, the groups offered (with `teamId`) and `members` of the caller's own active teams (all for a global admin, `rosterTeams`) and of groups; others see theirs. `save_alert` (anyone who sees the place, for themselves; others' by a manager), `remove_alert`, `action=my_alerts`, `opt_out_alert` (`alert_opt_outs`).
- `alert_sender` (pg_cron, five minutes, `CRON_SECRET`) reads `alert_digest`: active people only, files each sees at their Documents read level, not their own changes, under two days old, opt-outs honoured. One email per person per run through Resend (`RESEND_API_KEY`, `ALERT_FROM`), marked sent (`alert_cursors`) only once Resend takes it; without both secrets nothing sends.
- History lines keep the path as written (moves also send `moved_away`); timing switches note `timed_from`, `previous_timing`, so nothing sends twice. `drop_alerts` removes alerts whose place or recipient goes.
