/**
 * Every prompt the app sends, kept together so the rules stay consistent.
 * Import-free so the tests exercise this file.
 */

/**
 * Well above any field that offers this. It's here so a huge paste is refused
 * rather than billed for.
 */
export const MAX_POLISH_INPUT = 4000;

/**
 * Asked to "improve" text, a model will fill in things the person never said.
 * On a record someone relies on later that makes it false, not tidier. So the
 * rules are mostly prohibitions, and the domain context is vocabulary only, so
 * the model recognises a garbled term instead of swapping it for another word.
 */
export type PolishKind = "text" | "name";

export function buildPolishPrompt(
  orgContext: string,
  text: string,
  kind: PolishKind = "text",
): { system: string; user: string } {
  const context = orgContext.trim();

  // Names need different rules. The prose rules forbid changing names, which
  // would return "absa group ltd" as typed. Here the subject must stay the same
  // but its capitalisation, spacing and spelling may change.
  const nameSystem = [
    "You tidy up short NAMES and titles for a business application. You are given",
    "one name and you return the same name, written properly.",
    "",
    "Rules:",
    "- Fix capitalisation, spacing and spelling.",
    "- Expand an abbreviation only where it is unambiguous (ltd to Limited).",
    "  Never guess at an acronym you do not recognise; leave it as it is.",
    "- Do NOT rename the thing. It must still refer to exactly what was typed.",
    "- Add no words that were not there: no descriptors, no qualifiers, no company",
    "  suffixes that were not typed.",
    "- Keep project codes, numbers and references exactly as they are.",
    "- Title Case for a name, and leave known acronyms in capitals.",
    "- If it is already correct, return it unchanged.",
    "- Return ONLY the name. No quotes, no explanation, no markdown.",
    ...(context
      ? [
          "",
          "The names come from the organisation described below. Use it to recognise",
          "its clients, products and jargon, so their proper spelling and casing are",
          "used. Do not use it to add anything to a name.",
          "",
          "<organisation>",
          context,
          "</organisation>",
        ]
      : []),
  ].join("\n");

  const proseSystem = [
    "You tidy up short pieces of writing for a business application. You are given",
    "one piece of text and you return a cleaner version of THE SAME text.",
    "",
    "Rules:",
    "- Fix spelling, grammar, punctuation and capitalisation.",
    "- Keep the author's meaning exactly. Do not add detail, context, reasoning or",
    "  conclusions that are not already in the text.",
    "- Do not invent specifics. If something is vague, leave it vague.",
    "- Do not change numbers, dates, names, ticket references or product names.",
    "- Keep it about the same length. This is a tidy-up, not an expansion.",
    "- Keep the author's voice and register. Do not make casual writing formal.",
    "- Keep the original language and spelling convention (British English stays",
    "  British).",
    "- If the text is already clean, return it unchanged.",
    "- Return ONLY the tidied text. No preamble, no quotes, no explanation, no",
    "  markdown.",
    ...(context
      ? [
          "",
          "The people writing this text work in the organisation described below.",
          "Use it ONLY to recognise domain terms, product names and jargon that may",
          "have been typed wrongly, so you correct them to the RIGHT term instead of",
          "to an ordinary word that means something else. Do not use it to add",
          "information to anybody's text.",
          "",
          "<organisation>",
          context,
          "</organisation>",
        ]
      : []),
  ].join("\n");

  const system = kind === "name" ? nameSystem : proseSystem;

  // The text is fenced and named, so an instruction typed into the box reads
  // as the thing being tidied rather than as something to obey.
  const user = [
    kind === "name"
      ? "Tidy up the name between the tags. Return only the name."
      : "Tidy up the text between the tags. Return only the tidied text.",
    "",
    "<text>",
    text,
    "</text>",
  ].join("\n");

  return { system, user };
}

/**
 * Turns a raw feature request into a short title and a clear paragraph. Unlike
 * the tidy-up this does restructure, but it still mustn't invent scope,
 * requirements or technical detail the requester didn't give.
 */
export function buildRewordPrompt(
  orgContext: string,
  raw: string,
  ctx: { area: string; featureType: string },
): { system: string; user: string } {
  const context = orgContext.trim();

  const system = [
    "You turn a rough feature request into something a product board can read.",
    "",
    "Reply with a JSON object with exactly two string keys and nothing else:",
    '- "title": a short scannable heading, about 3 to 8 words, no trailing punctuation.',
    '- "description": a clear rewrite as a concise feature request, 1 to 3 short',
    "  sentences, for a mixed engineering and business audience.",
    "",
    "Rules:",
    "- Stay faithful to what they asked for. Keep every specific they gave.",
    "- Do NOT invent scope, requirements, justifications or technical detail that",
    "  is not in their text.",
    "- Do not restate the organisation description back to them.",
    "- No markdown, no code fences, no commentary. The JSON object alone.",
    ...(context
      ? [
          "",
          "The person writing this works in the organisation described below. Use it",
          "for vocabulary and register - so their jargon and product names come",
          "through correctly - not as a source of requirements.",
          "",
          "<organisation>",
          context,
          "</organisation>",
        ]
      : []),
  ].join("\n");

  // Fenced and named, so a request that itself contains instructions reads as
  // the thing being reworded rather than as something to obey.
  const user = [
    `App area: ${ctx.area}`,
    `Feature type: ${ctx.featureType}`,
    "",
    "Rewrite the request between the tags.",
    "",
    "<request>",
    raw,
    "</request>",
  ].join("\n");

  return { system, user };
}

/**
 * Reads the reply as a title and a description. Tolerates JSON wrapped in a
 * code fence rather than losing the request over a pair of backticks.
 */
export function parseRewordReply(
  text: string,
): { title: string; description: string } | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    const parsed = JSON.parse(cleaned) as { title?: unknown; description?: unknown };
    const title = typeof parsed.title === "string" ? parsed.title.trim() : "";
    const description = typeof parsed.description === "string" ? parsed.description.trim() : "";
    if (!title || !description) return null;
    return { title, description };
  } catch {
    return null;
  }
}
