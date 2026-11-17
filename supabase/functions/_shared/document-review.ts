// Reviewing a draft: which sections a person or the AI may change, how waiting
// instructions become one AI call per section, the prompt for that call, and
// what to make of the reply. Pure, so the tests run this file.
import type { CallerTeams } from "./permissions.ts";

export const REVISION_REQUEST_STATUSES = ["pending", "processing", "processed", "failed"] as const;
export const REVISION_STATUSES = ["proposed", "accepted", "rejected", "edited"] as const;

export const MAX_INSTRUCTION = 4000;
export const MAX_NOTE = 1000;
export const MAX_UNLOCK_REASON = 1000;
export const MAX_SECTION_TEXT = 50000;

const PLACEHOLDER_RE = /\{([a-z][a-z0-9_]{0,62})\}/g;

export interface ReviewSection {
  id: string;
  title: string;
  current_text: string;
  edit_mode: string;
  is_included: boolean;
  unlocked_by: string | null;
}

/** A locked section an admin opened for this document. */
export function isUnlocked(s: Pick<ReviewSection, "edit_mode" | "unlocked_by">): boolean {
  return s.edit_mode === "locked" && !!s.unlocked_by;
}

/** Whether a person may type into the section. */
export function canEditByHand(s: Pick<ReviewSection, "edit_mode" | "unlocked_by">): boolean {
  return s.edit_mode === "open" || isUnlocked(s);
}

/** Whether the AI may rewrite the section. Left-out sections are skipped. */
export function canEditWithAi(s: Pick<ReviewSection, "edit_mode" | "unlocked_by" | "is_included">): boolean {
  return s.is_included && (s.edit_mode === "open" || s.edit_mode === "ai_only" || isUnlocked(s));
}

/** A draft changes only by its author or a team admin. */
export function draftEditError(
  caller: CallerTeams,
  callerId: string,
  doc: { team_id: string; created_by: string | null; status: string },
): string | null {
  if (doc.status !== "draft") return "Only a draft can be changed.";
  if (caller.globalAdmin || doc.created_by === callerId || caller.adminTeamIds.includes(doc.team_id)) return null;
  return "Only its author or a team admin can change this draft.";
}

/** Unlocking is for the document team's admins and global admins. */
export function canDecideUnlock(caller: CallerTeams, teamId: string): boolean {
  return caller.globalAdmin || caller.adminTeamIds.includes(teamId);
}

export interface WaitingRequest {
  id: string;
  section_id: string | null;
  instruction: string;
  created_at: string;
}

/** One AI call: a section and every instruction aimed at it. */
export interface SectionJob {
  sectionId: string;
  requestIds: string[];
  instructions: string[];
}

/**
 * Waiting instructions grouped by section. A whole-document instruction goes
 * to every section the AI may edit; several on one section become one call
 * rather than being applied one after another. Instructions with nowhere to
 * go come back with the reason.
 */
export function planRevisions(
  sections: readonly ReviewSection[],
  requests: readonly WaitingRequest[],
): { jobs: SectionJob[]; unusable: { id: string; error: string }[] } {
  const ordered = [...requests].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const editable = sections.filter(canEditWithAi);
  const editableIds = new Set(editable.map((s) => s.id));
  const unusable: { id: string; error: string }[] = [];
  for (const r of ordered) {
    if (r.section_id === null && editable.length === 0) {
      unusable.push({ id: r.id, error: "No section of this document can be changed by the AI." });
    } else if (r.section_id !== null && !editableIds.has(r.section_id)) {
      unusable.push({ id: r.id, error: "That section can't be changed by the AI." });
    }
  }
  const jobs: SectionJob[] = [];
  for (const s of editable) {
    const mine = ordered.filter((r) => r.section_id === s.id || r.section_id === null);
    if (mine.length === 0) continue;
    jobs.push({ sectionId: s.id, requestIds: mine.map((r) => r.id), instructions: mine.map((r) => r.instruction) });
  }
  return { jobs, unusable };
}

/** One instruction as given, several as a numbered list. */
export function mergedInstruction(instructions: readonly string[]): string {
  if (instructions.length === 1) return instructions[0];
  return instructions.map((text, i) => `${i + 1}. ${text}`).join("\n");
}

export interface PromptInput {
  title: string;
  text: string;
  instruction: string;
  /** The form's values, one "Label: value" line each. */
  fields: readonly string[];
  before: { title: string; text: string } | null;
  after: { title: string; text: string } | null;
  category: string;
  engagementType: string;
  orgContext: string;
}

const SYSTEM_PROMPT = [
  "You are a document editor at a professional services firm. You revise one section of a contract or proposal at a time, following the instructions you are given.",
  "Reply with only the full replacement text for the section, in Markdown, keeping its structure and heading levels. Do not repeat the section title.",
  "Keep every {placeholder} in braces exactly as written. They are tables and values filled in later.",
  "Change only what the instructions ask for. Add no commentary, preamble or explanation.",
  "The neighbouring sections are context only. Never include or rewrite them.",
  "If the instructions can't be applied to this section, reply with the section text unchanged.",
].join("\n");

const attr = (s: string) => s.replace(/"/g, "'");

/** The system and user text for one section's call. */
export function buildRevisionPrompt(input: PromptInput): { system: string; user: string } {
  const parts: string[] = [];
  if (input.orgContext.trim()) parts.push(`<firm>\n${input.orgContext.trim()}\n</firm>`);
  parts.push(`<document category="${attr(input.category || "Unspecified")}" engagement_type="${attr(input.engagementType || "None")}">`);
  if (input.fields.length) parts.push(`<field_values>\n${input.fields.join("\n")}\n</field_values>`);
  if (input.before) parts.push(`<previous_section title="${attr(input.before.title)}" context_only="true">\n${input.before.text}\n</previous_section>`);
  parts.push(`<section title="${attr(input.title)}">\n${input.text}\n</section>`);
  if (input.after) parts.push(`<next_section title="${attr(input.after.title)}" context_only="true">\n${input.after.text}\n</next_section>`);
  parts.push("</document>");
  parts.push(`<instructions>\n${input.instruction}\n</instructions>`);
  parts.push("Reply with the full replacement text for the section.");
  return { system: SYSTEM_PROMPT, user: parts.join("\n\n") };
}

/** The reply without a code fence around it, if the model added one. */
export function cleanProposal(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```[a-zA-Z]*\n([\s\S]*?)\n?```$/);
  return (fenced ? fenced[1] : trimmed).trim();
}

/** Placeholders in the original that the proposal lost. */
export function missingPlaceholders(original: string, proposed: string): string[] {
  const kept = new Set([...proposed.matchAll(PLACEHOLDER_RE)].map((m) => m[1]));
  return [...new Set([...original.matchAll(PLACEHOLDER_RE)].map((m) => m[1]))].filter((k) => !kept.has(k));
}

export type JobResult = { kind: "proposed" } | { kind: "unchanged" } | { kind: "failed"; error: string };

/**
 * What each instruction ended as once its sections were tried. It fails only
 * when nothing came of it; otherwise it's processed, with a note on any
 * section that failed or needed no change.
 */
export function requestOutcomes(
  jobs: readonly SectionJob[],
  results: readonly JobResult[],
  titles: ReadonlyMap<string, string>,
): Map<string, { status: "processed" | "failed"; error: string | null }> {
  const byRequest = new Map<string, { title: string; result: JobResult }[]>();
  jobs.forEach((job, i) => {
    for (const id of job.requestIds) {
      const list = byRequest.get(id) ?? [];
      list.push({ title: titles.get(job.sectionId) ?? "A section", result: results[i] });
      byRequest.set(id, list);
    }
  });
  const outcomes = new Map<string, { status: "processed" | "failed"; error: string | null }>();
  for (const [id, list] of byRequest) {
    const proposed = list.filter((x) => x.result.kind === "proposed").length;
    const failures = list.flatMap((x) => (x.result.kind === "failed" ? [`${x.title}: ${x.result.error}`] : []));
    const unchanged = list.filter((x) => x.result.kind === "unchanged").map((x) => x.title);
    const notes = [...failures, ...(unchanged.length ? [`No change was needed in ${unchanged.join(", ")}.`] : [])];
    outcomes.set(id, {
      status: proposed === 0 && failures.length > 0 ? "failed" : "processed",
      error: notes.length ? notes.join(" ") : null,
    });
  }
  return outcomes;
}

/** Runs fn over the items with at most `limit` at once, keeping their order. */
export async function runLimited<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
