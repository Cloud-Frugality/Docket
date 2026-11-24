# Stencil

A reusable app shell (React 19 + Vite + TypeScript + Tailwind v4 + shadcn/ui) backed by Supabase, cut down from the Vantage resource management app. It is the base for the document generation app described in [document-app-spec.md](document-app-spec.md).

What it keeps: invite-only sign-in with mandatory MFA and a 6-digit reset code, people and access roles (Workforce), clients, engagements, documents, bug reports and feature requests, text assistance, and the design system (see the dev-only `/dev/showcase` page).

## Develop

```bash
npm install
npm run dev        # dev server
npm run build      # tsc -b + production build
npm run lint       # oxlint
npm test           # vitest (tests live in tests/, mirroring src/)
npm run check:fn   # type-check the edge functions (run before every deploy)
```

Environment: copy `.env.example` to `.env` and fill `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Never commit `.env`.

## Setting up a new Supabase project

1. Apply `supabase/migrations/` in order (SQL editor, or `supabase db push`). To have Supabase apply them from GitHub, link the project to the repository that `node scripts/publish-supabase.mjs` publishes `supabase/` to, with working directory `.`.
2. Set the function secrets listed in [supabase/README.md](supabase/README.md), then deploy each function with `SUPABASE_PROJECT_REF=<ref> SUPABASE_ACCESS_TOKEN=<token> node scripts/deploy-fn.mjs <slug>`.
3. Auth settings: email provider on, sign-ups off, `mailer_otp_length` 6, `mailer_otp_exp` 900, `site_url` the app's address. Recovery template carries `{{ .Token }}`; the invite template links to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite`.
4. Invite the first user from the Supabase dashboard (Authentication, Invite user), then make them an administrator:

   ```sql
   insert into public.user_access_roles (user_id, role_id)
   select u.id, r.id from auth.users u, public.access_roles r
   where u.email = 'you@example.com' and r.name = 'Administrator';
   ```

   Everyone after that is invited from Workforce Management.
5. Optional sample data: `SUPABASE_PROJECT_REF=<ref> node --use-system-ca scripts/seed.mjs` adds six people (`@example.com`, read-only Member role, no email sent), clients, engagements, three teams, approver groups and rules, sample files in every approval state and a few bugs and feature requests. It refuses a database that already has clients, and treats the first Administrator as the owner of the sample data. For a fuller set, run `scripts/seed-extras.mjs` the same way afterwards, once: folders, files of every kind, versions, a recycle bin, approvals in progress, restricted and shared files, retention that has run out, and a history on every file. It allows every kind of file in the upload settings first.
