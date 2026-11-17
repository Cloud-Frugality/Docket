import type { ServiceClient } from "./service-client.ts";

/**
 * The only way the app reaches a model. The key is read here from the
 * environment and nowhere else; no caller passes one.
 */

/** Small and fast: everything asked here is a sentence or two, not a document. */
export const AI_MODEL = "claude-haiku-4-5-20251001";

/** Rewriting a section of a contract is worth the stronger model. */
export const REVISION_MODEL = "claude-opus-5-5";

export type AiReply =
  | { text: string; model: string; inputTokens: number | null; outputTokens: number | null }
  | { error: string; status: number };

/**
 * The organisation's own description, given to the model before the user's
 * text. Empty is fine: the prompts then leave the section out.
 */
const AI_TIMEOUT_MS = 20_000;

export async function readOrgContext(serviceClient: ServiceClient): Promise<string> {
  const { data } = await serviceClient
    .from("ai_settings")
    .select("org_context")
    .eq("id", true)
    .maybeSingle();
  return typeof data?.org_context === "string" ? data.org_context : "";
}

/** Whether a model can be reached at all, for surfaces that hide rather than fail. */
export function aiConfigured(): boolean {
  return (Deno.env.get("ANTHROPIC_API_KEY") ?? "").length > 0;
}

/**
 * One call, one reply, or a message the caller can show. The upstream body
 * isn't passed through because it can echo the caller's text back.
 */
export async function callAi(
  { system, user, maxTokens = 1024, model = AI_MODEL, effort, timeoutMs = AI_TIMEOUT_MS, fallback = false }: {
    system: string;
    user: string;
    maxTokens?: number;
    model?: string;
    /** Only for models that take it; the small model refuses the field. */
    effort?: "low" | "medium" | "high";
    timeoutMs?: number;
    /** Lets the API retry a declined request on another model by itself. */
    fallback?: boolean;
  },
): Promise<AiReply> {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
  if (!apiKey) {
    // A missing key is a configuration problem, not the user's mistake, and
    // the message says so rather than reading as a failure they caused.
    return {
      error: "Text assistance is not configured yet. An administrator needs to add the API key.",
      status: 503,
    };
  }

  // An identity-linked key can't infer its workspace, so the API needs it named.
  // Only sent when configured: a workspace-scoped key would be refused for
  // naming a second one.
  const workspaceId = (Deno.env.get("ANTHROPIC_WORKSPACE_ID") ?? "").trim();

  let reply: Response;
  try {
    reply = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        ...(workspaceId ? { "anthropic-workspace-id": workspaceId } : {}),
        ...(fallback ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {}),
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: user }],
        ...(effort ? { output_config: { effort } } : {}),
        ...(fallback ? { fallbacks: "default" } : {}),
      }),
      // Don't let a hung provider hang the function. Twenty seconds is plenty for
      // a rewording.
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    console.error("text assistant unreachable:", e instanceof Error ? `${e.name}: ${e.message}` : e);
    return { error: "Could not reach the text assistant.", status: 502 };
  }

  if (!reply.ok) {
    // The status alone isn't enough (a 400 can be a bad model name, a bad body or
    // no credit). Log the API's error type and message, server-side only, not the
    // whole body, which can contain the caller's text.
    const detail = (await reply.json().catch(() => null)) as
      | { error?: { type?: string; message?: string } }
      | null;
    console.error(
      "ai call failed",
      reply.status,
      detail?.error?.type ?? "unknown",
      detail?.error?.message ?? "",
    );
    // A configuration problem should say so, rather than reading as a fault
    // the person typing could have avoided.
    const message = detail?.error?.message ?? "";
    if (message.includes("anthropic-workspace-id")) {
      return {
        error:
          "Text assistance needs a workspace id. An administrator must add ANTHROPIC_WORKSPACE_ID to the project's secrets.",
        status: 503,
      };
    }
    if (/credit balance|insufficient/i.test(message)) {
      return { error: "The text assistant has no credit left on its account.", status: 503 };
    }
    return {
      error: reply.status === 429
        ? "The text assistant is busy. Try again in a moment."
        : "The text assistant could not be reached.",
      status: 502,
    };
  }

  const payload = (await reply.json().catch(() => ({}))) as {
    model?: string;
    stop_reason?: string;
    content?: Array<{ type?: string; text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  if (payload.stop_reason === "refusal") {
    return { error: "The text assistant declined this request.", status: 422 };
  }
  // A reply cut off at the limit would read as finished, so it's refused.
  if (payload.stop_reason === "max_tokens") {
    return { error: "The text assistant's reply was too long and was cut off.", status: 502 };
  }
  const text = (payload.content ?? [])
    .filter((part) => part.type === "text")
    .map((part) => part.text ?? "")
    .join("")
    .trim();

  if (!text) return { error: "The text assistant returned nothing.", status: 502 };
  return {
    text,
    model: payload.model ?? model,
    inputTokens: payload.usage?.input_tokens ?? null,
    outputTokens: payload.usage?.output_tokens ?? null,
  };
}
