# Supabase: Edge Functions and migrations

The browser never touches tables. Every table has RLS on with no client policies; the Edge Functions use the service key and check RBAC themselves (`_shared/permissions.ts`).

## Edge Functions

Each function is one domain. `GET` routes on a `?action=` query param (none = the default listing); mutations are a `POST` whose JSON body names an `action`, dispatched through one `MUTATIONS` table that binds each action to its permission. Every function starts with `withAuthorizedCaller` (`_shared/serve.ts`).

| Function | Covers |
|---|---|
| `people_administration` | People (one `profiles` row per login): invite, edit, roles, expiry, disable, delete, MFA reset |
| `access_role_administration` | Access roles and their permission matrix; the caller's own access (`?resource=me`) |
| `client_administration` | Clients and their files |
| `engagement_administration` | Engagements, their administrators and their files |
| `document_administration` | The Documents page: every engagement and client file |
| `rate_card_administration` | Rate cards (role and level rates, scoped to a client and engagement type) |
| `bug_administration`, `feature_request_administration` | In-app defect log and feature board |
| `preference_administration` | View preferences that follow the user |
| `ai_administration` | Text assistance (tidying free text through Claude) |

## Function secrets

Set in the Supabase dashboard (not the frontend `.env`):

- `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`), `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`)
- `ALLOWED_ORIGINS`: comma-separated browser origins
- `ANTHROPIC_API_KEY` (and optionally `ANTHROPIC_WORKSPACE_ID`) for text assistance

## Migrations

`migrations/` starts fresh (2026-10-31) and builds only the kept schema. `docs/reference-schema.sql` records what the old project held, for reference only.
