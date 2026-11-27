# Docket server

Docket's backend on Supabase: the database (`supabase/migrations/`), its Edge Functions (`supabase/functions/`) and their tests. The app people use is the Windows client in the `Docket-Windows` repository. Docket stores documents against clients and engagements, with approval, retention, sharing and restricted folders.

## Checks

```bash
npm install
npm run typecheck  # tsc -b over the tests and the shared server code
npm run lint       # oxlint
npm test           # vitest (tests live in tests/functions/)
npm run check:fn   # type-check the edge functions (run before every deploy)
```

## Setting up a new Supabase project

1. Apply `supabase/migrations/` in order (SQL editor, or `supabase db push`), recording each in `supabase_migrations.schema_migrations`.
2. Set the function secrets listed in [supabase/README.md](supabase/README.md), then deploy each function with `SUPABASE_PROJECT_REF=<ref> SUPABASE_ACCESS_TOKEN=<token> node scripts/deploy-fn.mjs <slug>`.
3. Auth settings: email provider on, sign-ups off, `mailer_otp_length` 6, `mailer_otp_exp` 900. The recovery template carries `{{ .Token }}`.
4. Invite the first user from the Supabase dashboard (Authentication, Invite user), then make them an administrator:

   ```sql
   insert into public.user_access_roles (user_id, role_id)
   select u.id, r.id from auth.users u, public.access_roles r
   where u.email = 'you@example.com' and r.name = 'Administrator';
   ```

   Everyone after that is invited from Users and Teams in the Windows app.
5. Optional sample data: `SUPABASE_PROJECT_REF=<ref> node --use-system-ca scripts/seed.mjs` adds six people (`@example.com`, read-only Member role, no email sent), clients, engagements, three teams, approver groups and rules, sample files in every approval state and a few bugs and feature requests. It refuses a database that already has clients, and treats the first Administrator as the owner of the sample data. For a fuller set, run `scripts/seed-extras.mjs` the same way afterwards, once: folders, files of every kind, versions, a recycle bin, approvals in progress, restricted and shared files, retention that has run out, and a history on every file. It allows every kind of file in the upload settings first.
