# Docket directory

Which server each client organisation has. Every client gets a Supabase project of its own, either Docket's (hosted) or the client's own (connected); this project only says which one an email belongs to and builds new ones. It holds no client's documents or people: an address is kept only as its hash, once its organisation has invited it.

- `directory` function: `lookup` (which server an email signs in to, or several to pick from), the setup steps a new organisation goes through in the app, and `addresses`, where each server says who it has invited and deleted (with its `DIRECTORY_SECRET`, which the provisioner sets).
- `supabase_connect` function: where Supabase's consent screen comes back to when a Supabase organisation is connected. A client's grant waits there until the app that started the setup finishes it (`setup_finish`).
- `provisioner` function: called every minute by the database while there is work. Builds a new organisation's project a step at a time and brings those with automatic upgrades to the latest server release.

## Setting it up once

Commands run from the repository's root with `SUPABASE_ACCESS_TOKEN` set.

1. Create the project in Docket's Supabase organisation (a paid plan: the free one allows two projects), and apply `supabase/migrations` here to it.
2. Register Docket's OAuth app (Supabase dashboard, the organisation's settings, OAuth Apps). Redirect URL: `https://<directory-ref>.supabase.co/functions/v1/supabase_connect`. Scopes: read and write for Projects, Database, Edge Functions, Secrets and Auth; read for Organizations.
3. Set the function secrets yourself (dashboard, Edge Functions, Secrets), never in a chat or a commit:
   - `OAUTH_CLIENT_ID`, `OAUTH_CLIENT_SECRET`: the OAuth app's.
   - `SEAL_KEY`: 32 random bytes in base64 (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`). Seals the Supabase tokens kept here; lose it and every connection must be made again.
   - `CRON_SECRET`: any long random value.
   - `LICENCE_KEY`: set by `directory-admin.mjs licence-key`, not by hand.
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL`, `SMTP_SENDER_NAME`: the mail every server in Docket's own Supabase sends with. A client running their own Supabase is never given it: they set their own mail in their project.
4. In the SQL editor, the two values the scheduler needs:
   `select vault.create_secret('https://<directory-ref>.supabase.co', 'project_url'); select vault.create_secret('<the CRON_SECRET>', 'cron_secret');`
5. The directory's own Auth (it only proves the email of someone setting up): sign-ups on, email OTP with `{{ .Token }}` in the magic link template, and the same SMTP.
6. Deploy the functions:
   `$env:SUPABASE_PROJECT_REF='<directory-ref>'; $env:FUNCTIONS_ROOT='directory/supabase/functions'`, then `node scripts/deploy-fn.mjs directory --no-verify-jwt`, `supabase_connect --no-verify-jwt`, `provisioner --no-verify-jwt` and `owner --no-verify-jwt` (each checks its caller itself).
7. Connect Docket's own Supabase organisation, where hosted clients go: `$env:DIRECTORY_REF='<directory-ref>'; $env:OAUTH_CLIENT_ID='...'; node scripts/directory-admin.mjs connect-hosting`, and open the address it prints.
8. List the live server: `node scripts/directory-admin.mjs add-org "<organisation name>" mdnvkqqcgxbueqfekigg`. It is linked (given its directory secret) and everyone already on it is added. Its upgrades stay by hand. A server listed before linking existed: `link <name or ref>`.
9. Make the first release: `node scripts/server-release.mjs`.
10. Docket's owners use Docket Admin (`C:\Code\Docket-Admin`), signing in to the directory's own Auth with an authenticator. Invite each one from the dashboard (Authentication, Users), then list them: `insert into public.owners (user_id) select id from auth.users where email = '<their email>';`. The `owner` function refuses anyone not listed, and anyone without their authenticator code.

## Day to day

- A new client: New Setup Code in Docket Admin (or `node scripts/directory-admin.mjs code "Meridian Bank"`), and give them the code. They set up in the app. Docket Admin also revokes an unused code, switches organisations off and on, sets their paid-until day, retries a failed setup and adds an address; each is written to `owner_events`.
- A server change: commit, deploy to the test and live projects as always, then `node scripts/server-release.mjs`. It refuses a new migration that drops, renames or tightens what the last release's functions use; check, then add `--breaking`. Docket Admin shows each organisation's version and any upgrade that keeps failing; Retry tries it again, Upgrades sets automatic or by hand.
- A client on their own Supabase who took Docket's access away (Docket Admin says Access Removed): Reconnect Link, and send it to whoever runs their Supabase. Docket's own: `connect-hosting` again.
- `node scripts/directory-admin.mjs status` shows every organisation; `retry <name>` tries a failed setup again.
- Someone whose address the directory doesn't know (invited before their server was linked, say): `add-address <name> <email>`, or resend their invitation from Users and Teams.
- Switching an organisation off: `suspend <name> [note]`, and `resume <name>` to switch it on again; `until <name> <YYYY-MM-DD>` for the last day it has paid for (`none` takes it away). Its people can't sign in, the app signs them out within six hours, and its server refuses every caller, assistants included. Nothing is deleted.
- Once, before the first licence: `node scripts/directory-admin.mjs licence-key`. It sets the directory's `LICENCE_KEY` itself and prints the public half, which goes in the app's `Licences.PublicKey`.
