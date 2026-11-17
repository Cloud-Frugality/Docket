import { withAuthorizedCaller, type AuthorizedContext } from "../_shared/serve.ts";
import type { ServiceClient } from "../_shared/service-client.ts";
import { jsonResponse, internalError } from "../_shared/http.ts";
import { requirePermission } from "../_shared/permissions.ts";
import { takeRateLimitToken } from "../_shared/rate-limit.ts";
import { overMaxLength, MAX_TEXT } from "../_shared/validation.ts";
import { buildPolishPrompt, MAX_POLISH_INPUT, type PolishKind } from "../_shared/ai-prompts.ts";
import { aiConfigured, callAi, readOrgContext } from "../_shared/ai-client.ts";

/**
 * Text assistance: tidies spelling, grammar and sentence shape without
 * inventing anything. The key stays in _shared/ai-client.ts; the browser never
 * sees it. The organisation's description goes in as context so domain terms
 * ("Lex bot", "contact attributes") aren't "corrected" into something else.
 */

/** Whether the caller holds at least one enabled access role. */
async function holdsAnyEnabledRole(serviceClient: ServiceClient, callerId: string): Promise<boolean> {
  const { data, error } = await serviceClient
    .from("user_access_roles")
    .select("role_id, access_roles!inner(enabled)")
    .eq("user_id", callerId)
    .eq("access_roles.enabled", true)
    .limit(1);
  if (error) {
    console.error("holdsAnyEnabledRole failed:", error.message ?? error);
    return false;
  }
  return (data ?? []).length > 0;
}

type Ctx = AuthorizedContext;

type Mutation = {
  /** The RBAC check, or null where the enabled-role gate is the whole test. */
  permission: { entity: string; action: "write" | "delete" } | null;
  run: (ctx: Ctx, body: Record<string, unknown>) => Promise<Response>;
};

// One table binds each mutation to its permission.
const MUTATIONS: Record<string, Mutation> = {
  polish: {
    permission: null,
    run: async (ctx, body) => {
      const text = typeof body.text === "string" ? body.text : "";
      if (text.trim().length === 0) {
        return jsonResponse({ error: "There is nothing to tidy up." }, ctx.request, 400);
      }
      if (text.length > MAX_POLISH_INPUT) {
        return jsonResponse(
          { error: `That is longer than ${MAX_POLISH_INPUT} characters. Shorten it and try again.` },
          ctx.request,
          400,
        );
      }

      const orgContext = await readOrgContext(ctx.serviceClient);
      // A name is tidied by different rules from a sentence; anything else
      // asked for falls back to prose rather than being refused.
      const kind: PolishKind = body.kind === "name" ? "name" : "text";
      const prompt = buildPolishPrompt(orgContext, text, kind);
      const reply = await callAi(prompt);
      if ("error" in reply) return jsonResponse({ error: reply.error }, ctx.request, reply.status);

      return jsonResponse({ text: reply.text }, ctx.request);
    },
  },
  set_preference: {
    permission: null,
    run: async (ctx, body) => {
      const on = body.polishOnSave === true;
      const { error } = await ctx.serviceClient
        .from("profiles")
        .update({ ai_polish_on_save: on })
        .eq("id", ctx.callerId);
      if (error) return internalError(ctx.request, error);
      return jsonResponse({ polishOnSave: on }, ctx.request);
    },
  },
  // Needs Users & Access Roles write: this changes how the app behaves for
  // everyone, and a separate permission for one text box would make no sense.
  save_settings: {
    permission: { entity: "Users & Access Roles", action: "write" },
    run: async (ctx, body) => {
      const orgContext = typeof body.orgContext === "string" ? body.orgContext.trim() : "";
      if (overMaxLength(orgContext, MAX_TEXT * 4)) {
        return jsonResponse(
          { error: `Keep the description under ${MAX_TEXT * 4} characters.` },
          ctx.request,
          400,
        );
      }

      const { error } = await ctx.serviceClient
        .from("ai_settings")
        .update({ org_context: orgContext, updated_at: new Date().toISOString(), updated_by: ctx.callerId })
        .eq("id", true);
      if (error) return internalError(ctx.request, error);
      return jsonResponse({ orgContext }, ctx.request);
    },
  },
};

Deno.serve((request) =>
  withAuthorizedCaller(request, async (ctx) => {
    const url = new URL(ctx.request.url);
    const action = ctx.request.method === "GET"
      ? url.searchParams.get("action")
      : ((await ctx.request.clone().json().catch(() => ({}))) as { action?: string }).action;

    // Reads
    if (ctx.request.method === "GET") {
      if (action === "settings") {
        const { data, error } = await ctx.serviceClient
          .from("ai_settings")
          .select("org_context")
          .eq("id", true)
          .maybeSingle();
        if (error) return internalError(ctx.request, error);

        // `configured` says whether the key is actually set, so the UI can
        // explain itself rather than offering a button that always fails.
        return jsonResponse(
          {
            orgContext: typeof data?.org_context === "string" ? data.org_context : "",
            configured: aiConfigured(),
          },
          ctx.request,
        );
      }

      if (action === "preference") {
        const { data, error } = await ctx.serviceClient
          .from("profiles")
          .select("ai_polish_on_save")
          .eq("id", ctx.callerId)
          .maybeSingle();
        if (error) return internalError(ctx.request, error);
        return jsonResponse({ polishOnSave: data?.ai_polish_on_save === true }, ctx.request);
      }

      return jsonResponse({ error: "Unknown action." }, ctx.request, 400);
    }

    // Writes
    // One rate-limit token per mutating request, which matters most for `polish`
    // since it costs money. Only a login with an enabled role may spend on the
    // model, because every surface offering the button needs one. The refill is a
    // polish every five seconds, still faster than anyone types.
    if (!(await holdsAnyEnabledRole(ctx.serviceClient, ctx.callerId))) {
      return jsonResponse({ error: "You don't have access to the text assistant." }, ctx.request, 403);
    }
    const allowed = await takeRateLimitToken(ctx.serviceClient, `ai:${ctx.callerId}`, 20, 0.2);
    if (!allowed) {
      return jsonResponse({ error: "Too many requests. Wait a moment and try again." }, ctx.request, 429);
    }

    const body = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const mutation = typeof action === "string" && Object.hasOwn(MUTATIONS, action) ? MUTATIONS[action] : undefined;
    if (!mutation) return jsonResponse({ error: `Unknown action: ${action}` }, ctx.request, 400);

    if (mutation.permission) {
      const perm = await requirePermission(ctx.serviceClient, ctx.callerId, mutation.permission.entity, mutation.permission.action);
      if (!perm.ok) {
        return jsonResponse({ error: "You do not have permission to change this." }, ctx.request, 403);
      }
    }
    return mutation.run(ctx, body);
  })
);
