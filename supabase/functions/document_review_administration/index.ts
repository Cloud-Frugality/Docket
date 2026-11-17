import { internalError, jsonResponse } from "../_shared/http.ts";
import { withAuthorizedCaller } from "../_shared/serve.ts";
import { RATE_LIMIT_RESPONSE, takeRateLimitToken } from "../_shared/rate-limit.ts";
import { buildDisplayNameMap } from "../_shared/display-names.ts";
import { isUuid } from "../_shared/validation.ts";
import { callerTeams, requirePermission, type AccessAction } from "../_shared/permissions.ts";
import { loadOrgLocale } from "../_shared/organisation-locale.ts";
import { CURRENCY_SYMBOLS } from "../_shared/vocabularies.ts";
import { aiConfigured, callAi, readOrgContext, REVISION_MODEL } from "../_shared/ai-client.ts";
import { openStep } from "../_shared/approval-context.ts";
import { APPROVAL_DECISIONS, MAX_APPROVAL_COMMENT } from "../_shared/document-approval.ts";
import type { FieldDef } from "../_shared/template-rules.ts";
import { canSeeDocument, displayValue, type FieldValue, formFields, normalizeFieldValues, tableMarkdown } from "../_shared/document-generation.ts";
import {
  buildRevisionPrompt,
  canDecideUnlock,
  canEditByHand,
  canEditWithAi,
  cleanProposal,
  draftEditError,
  type JobResult,
  MAX_INSTRUCTION,
  MAX_NOTE,
  MAX_SECTION_TEXT,
  MAX_UNLOCK_REASON,
  mergedInstruction,
  missingPlaceholders,
  planRevisions,
  requestOutcomes,
  type ReviewSection,
  runLimited,
} from "../_shared/document-review.ts";

// Reviewing a draft: instructions for the AI and the changes it proposes,
// edits by hand, optional sections, unlock requests, and submitting for
// approval, and the approval decisions themselves. Every check here is the
// real one; the page only mirrors them.
const ENTITY = "Documents";
// Sections sent to the model at once. Enough to be quick, few enough not to be
// throttled.
const CONCURRENCY = 4;
// A run that died mid-way is picked up again after this long.
const STALE_PROCESSING_MS = 10 * 60_000;
// A long section takes a while to rewrite, but the function's own time limit
// comes first.
const AI_CALL_TIMEOUT_MS = 120_000;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const nameOf = (embed: unknown) => str((embed as { name?: unknown } | null)?.name);

const DOC_COLUMNS =
  "id, team_id, created_by, status, field_values, template_version_id, currency, document_categories(name), engagements(engagement_types(name))";
const SECTION_COLUMNS = "id, document_id, title, current_text, edit_mode, is_included, unlocked_by, sort_order";

Deno.serve((request) =>
  withAuthorizedCaller(request, async ({ request, serviceClient, callerId }) => {
  const teams = await callerTeams(serviceClient, callerId);
  const bad = (error: string, status = 400) => jsonResponse({ error }, request, status);

  // Reads: everything about a document's review except its sections, which
  // come with the document itself.
  if (request.method === "GET") {
    const perm = await requirePermission(serviceClient, callerId, ENTITY, "read");
    if (!perm.ok) return jsonResponse({ error: perm.error }, request, perm.status);
    const documentId = new URL(request.url).searchParams.get("documentId") ?? "";
    if (!isUuid(documentId)) return bad("A valid document id is required.");
    const { data: doc, error } = await serviceClient
      .from("documents").select("id, team_id, created_by, status").eq("id", documentId).maybeSingle();
    if (error) return internalError(request, error, "document");
    if (!doc) return bad("Document not found.", 404);
    let open: Awaited<ReturnType<typeof openStep>> = null;
    try {
      open = await openStep(serviceClient, callerId, teams, documentId);
    } catch (err) {
      return internalError(request, err, "approval");
    }
    // Someone who may approve it sees it, even from outside its team.
    const visible = canSeeDocument(teams, perm.level, callerId, { team_id: str(doc.team_id), created_by: doc.created_by ?? null }) ||
      open?.standing.right.ok === true;
    if (!visible) return bad("Document not found.", 404);
    const [requests, revisions, unlocks, approvals] = await Promise.all([
      serviceClient.from("revision_requests")
        .select("id, section_id, instruction, status, error, created_by, created_at, processed_at")
        .eq("document_id", documentId).order("created_at"),
      serviceClient.from("revisions")
        .select("id, section_id, revision_request_ids, instruction, original_text, proposed_text, final_text, status, created_at, resolved_by, resolved_at, model")
        .eq("document_id", documentId).order("created_at"),
      serviceClient.from("section_unlock_requests")
        .select("id, section_id, reason, status, requested_by, requested_at, decided_by, decided_at")
        .eq("document_id", documentId).order("requested_at"),
      serviceClient.from("approvals")
        .select("id, step, decision, comment, decided_by, acting_for, decided_at, created_at")
        .eq("document_id", documentId).order("created_at"),
    ]);
    const failed = requests.error ?? revisions.error ?? unlocks.error ?? approvals.error;
    if (failed) return internalError(request, failed, "review");
    const people = [
      ...(requests.data ?? []).map((r) => str(r.created_by)),
      ...(revisions.data ?? []).map((r) => str(r.resolved_by)),
      ...(unlocks.data ?? []).flatMap((u) => [str(u.requested_by), str(u.decided_by)]),
      ...(approvals.data ?? []).flatMap((a) => [str(a.decided_by), str(a.acting_for)]),
    ].filter(Boolean);
    const names = await buildDisplayNameMap(serviceClient, [...new Set(people)]);
    const nameFor = (id: unknown) => (typeof id === "string" ? (names.get(id) ?? "Unknown") : "");
    const docRef = { team_id: str(doc.team_id), created_by: doc.created_by ?? null, status: str(doc.status) };
    return jsonResponse({
      canEdit: draftEditError(teams, callerId, docRef) === null,
      canDecideUnlock: doc.status === "draft" && canDecideUnlock(teams, str(doc.team_id)),
      aiConfigured: aiConfigured(),
      // The step waiting now, and whether the caller may decide it.
      approval: open
        ? {
          id: open.approvalId,
          step: open.step,
          canDecide: open.standing.right.ok,
          reason: open.standing.right.ok ? null : open.standing.right.reason,
          actingForDisplayName: open.standing.right.ok && open.standing.right.actingFor ? nameFor(open.standing.right.actingFor) : null,
          value: open.standing.value,
        }
        : null,
      approvals: (approvals.data ?? []).map((a) => ({
        id: a.id,
        step: a.step,
        decision: a.decision,
        comment: a.comment,
        decidedByDisplayName: nameFor(a.decided_by),
        actingForDisplayName: nameFor(a.acting_for),
        decidedAtUtc: a.decided_at,
        createdAtUtc: a.created_at,
      })),
      requests: (requests.data ?? []).map((r) => ({
        id: r.id,
        sectionId: r.section_id,
        instruction: r.instruction,
        status: r.status,
        error: r.error,
        createdBy: r.created_by,
        createdByDisplayName: nameFor(r.created_by),
        createdAtUtc: r.created_at,
      })),
      revisions: (revisions.data ?? []).map((r) => ({
        id: r.id,
        sectionId: r.section_id,
        requestIds: r.revision_request_ids,
        instruction: r.instruction,
        originalText: r.original_text,
        proposedText: r.proposed_text,
        finalText: r.final_text,
        status: r.status,
        createdAtUtc: r.created_at,
        resolvedByDisplayName: nameFor(r.resolved_by),
        resolvedAtUtc: r.resolved_at,
        model: r.model,
      })),
      unlockRequests: (unlocks.data ?? []).map((u) => ({
        id: u.id,
        sectionId: u.section_id,
        reason: u.reason,
        status: u.status,
        requestedBy: u.requested_by,
        requestedByDisplayName: nameFor(u.requested_by),
        requestedAtUtc: u.requested_at,
        decidedByDisplayName: nameFor(u.decided_by),
        decidedAtUtc: u.decided_at,
      })),
    }, request);
  }

  // Mutations
  const allowed = await takeRateLimitToken(serviceClient, `document-review:${callerId}`, 60, 1);
  if (!allowed) return jsonResponse(RATE_LIMIT_RESPONSE, request, 429);
  let payload: Record<string, unknown> = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }
  const action = typeof payload.action === "string" ? payload.action.trim().toLowerCase() : "";

  /** A draft the caller may change, or the reason they can't. */
  const editableDocument = async (documentId: unknown) => {
    if (!isUuid(documentId)) return { refusal: bad("A valid document id is required.") };
    const { data: doc, error } = await serviceClient.from("documents").select(DOC_COLUMNS).eq("id", documentId).maybeSingle();
    if (error) return { refusal: internalError(request, error, "document") };
    if (!doc) return { refusal: bad("Document not found.", 404) };
    const refusal = draftEditError(teams, callerId, { team_id: str(doc.team_id), created_by: doc.created_by ?? null, status: str(doc.status) });
    if (refusal) return { refusal: bad(refusal, 403) };
    return { doc };
  };

  /** A section, and its document as editableDocument checks it. */
  const editableSection = async (sectionId: unknown) => {
    if (!isUuid(sectionId)) return { refusal: bad("A valid section id is required.") };
    const { data: section } = await serviceClient.from("document_sections").select(SECTION_COLUMNS).eq("id", sectionId).maybeSingle();
    if (!section) return { refusal: bad("Section not found.", 404) };
    const { doc, refusal } = await editableDocument(section.document_id);
    if (refusal) return { refusal };
    return { doc: doc!, section: section as unknown as ReviewSection & { document_id: string } };
  };

  const addRequest = async (): Promise<Response> => {
    const instruction = str(payload.instruction).trim();
    if (!instruction || instruction.length > MAX_INSTRUCTION) return bad(`An instruction of ${MAX_INSTRUCTION} characters or fewer is required.`);
    let documentId = payload.documentId;
    let sectionId: string | null = null;
    if (payload.sectionId) {
      const { section, refusal } = await editableSection(payload.sectionId);
      if (refusal) return refusal;
      if (!canEditWithAi(section!)) return bad("That section can't be changed by the AI.");
      sectionId = section!.id;
      documentId = section!.document_id;
    } else {
      const { refusal } = await editableDocument(documentId);
      if (refusal) return refusal;
    }
    const { error } = await serviceClient.from("revision_requests")
      .insert({ document_id: documentId, section_id: sectionId, instruction, created_by: callerId });
    if (error) return internalError(request, error, "add instruction");
    return jsonResponse({ message: "Instruction added." }, request);
  };

  /** A request on a draft the caller may change. */
  const editableRequest = async (requestId: unknown) => {
    if (!isUuid(requestId)) return { refusal: bad("A valid instruction id is required.") };
    const { data: row } = await serviceClient.from("revision_requests").select("id, document_id, status").eq("id", requestId).maybeSingle();
    if (!row) return { refusal: bad("Instruction not found.", 404) };
    const { refusal } = await editableDocument(row.document_id);
    if (refusal) return { refusal };
    return { row };
  };

  const deleteRequest = async (): Promise<Response> => {
    const { row, refusal } = await editableRequest(payload.requestId);
    if (refusal) return refusal;
    if (row!.status !== "pending" && row!.status !== "failed") return bad("Only a waiting or failed instruction can be removed.", 409);
    const { error } = await serviceClient.from("revision_requests").delete().eq("id", row!.id).in("status", ["pending", "failed"]);
    if (error) return internalError(request, error, "remove instruction");
    return jsonResponse({ message: "Instruction removed." }, request);
  };

  const retryRequest = async (): Promise<Response> => {
    const { row, refusal } = await editableRequest(payload.requestId);
    if (refusal) return refusal;
    if (row!.status !== "failed") return bad("Only a failed instruction can be tried again.", 409);
    const { error } = await serviceClient.from("revision_requests")
      .update({ status: "pending", error: null, processing_started_at: null, processed_at: null })
      .eq("id", row!.id).eq("status", "failed");
    if (error) return internalError(request, error, "retry instruction");
    return jsonResponse({ message: "Instruction will run again." }, request);
  };

  // Every waiting instruction on the document, one AI call per section.
  const processRequests = async (): Promise<Response> => {
    if (!aiConfigured()) return bad("Text assistance is not configured yet. An administrator needs to add the API key.", 503);
    // Each run can make many model calls, so it has its own, tighter limit.
    if (!(await takeRateLimitToken(serviceClient, `revisions:${callerId}`, 6, 0.05))) return jsonResponse(RATE_LIMIT_RESPONSE, request, 429);
    const { doc, refusal } = await editableDocument(payload.documentId);
    if (refusal) return refusal;
    const documentId = str(doc!.id);

    // Claiming them first means a second click can't process them twice.
    const staleBefore = new Date(Date.now() - STALE_PROCESSING_MS).toISOString();
    const { data: claimed, error: claimErr } = await serviceClient.from("revision_requests")
      .update({ status: "processing", processing_started_at: new Date().toISOString(), error: null })
      .eq("document_id", documentId)
      .or(`status.eq.pending,and(status.eq.processing,processing_started_at.lt."${staleBefore}")`)
      .select("id, section_id, instruction, created_at");
    if (claimErr) return internalError(request, claimErr, "claim instructions");
    if (!claimed?.length) return bad("There are no instructions waiting.", 409);

    const [{ data: sectionRows, error: sectionErr }, { data: version }, locale, orgContext] = await Promise.all([
      serviceClient.from("document_sections").select(SECTION_COLUMNS).eq("document_id", documentId).order("sort_order"),
      serviceClient.from("template_versions").select("fields").eq("id", str(doc!.template_version_id)).maybeSingle(),
      loadOrgLocale(serviceClient),
      readOrgContext(serviceClient),
    ]);
    if (sectionErr) return internalError(request, sectionErr, "sections");
    const sections = (sectionRows ?? []) as unknown as ReviewSection[];
    const plan = planRevisions(sections, claimed.map((r) => ({ ...r, created_at: str(r.created_at) })));

    // The form's values, as the model's background.
    const settings = { dateFormat: locale.dateFormat, currencySymbol: CURRENCY_SYMBOLS[str(doc!.currency)] ?? str(doc!.currency) };
    const values = (doc!.field_values ?? {}) as Record<string, FieldValue>;
    const fieldLines = formFields((version?.fields ?? []) as FieldDef[]).map((f) => {
      const value = f.type === "table"
        ? tableMarkdown(f, (values[f.key] ?? []) as Record<string, string | number>[], settings).trim()
        : displayValue(f, values[f.key] ?? null, settings);
      return `${f.label} {${f.key}}: ${value || "(blank)"}`;
    });
    const category = nameOf(doc!.document_categories);
    const engagementType = nameOf((doc!.engagements as { engagement_types?: unknown } | null)?.engagement_types);
    const included = sections.filter((s) => s.is_included);

    const results = await runLimited(plan.jobs, CONCURRENCY, async (job): Promise<JobResult> => {
      const section = sections.find((s) => s.id === job.sectionId)!;
      const at = included.findIndex((s) => s.id === section.id);
      const neighbour = (s: ReviewSection | undefined) => (s ? { title: s.title, text: s.current_text } : null);
      const instruction = mergedInstruction(job.instructions);
      const prompt = buildRevisionPrompt({
        title: section.title,
        text: section.current_text,
        instruction,
        fields: fieldLines,
        before: neighbour(included[at - 1]),
        after: neighbour(included[at + 1]),
        category,
        engagementType,
        orgContext,
      });
      const reply = await callAi({
        ...prompt,
        model: REVISION_MODEL,
        maxTokens: 16000,
        effort: "medium",
        timeoutMs: AI_CALL_TIMEOUT_MS,
        fallback: true,
      });
      if ("error" in reply) return { kind: "failed", error: reply.error };
      const proposed = cleanProposal(reply.text);
      if (proposed === section.current_text.trim()) return { kind: "unchanged" };
      const lost = missingPlaceholders(section.current_text, proposed);
      if (lost.length) return { kind: "failed", error: `The AI dropped ${lost.map((k) => `{${k}}`).join(", ")}, so its change was discarded.` };
      // A new proposal replaces any older one still open on the section.
      await serviceClient.from("revisions")
        .update({ status: "rejected", resolved_at: new Date().toISOString() })
        .eq("section_id", section.id).eq("status", "proposed");
      const { error } = await serviceClient.from("revisions").insert({
        document_id: documentId,
        section_id: section.id,
        revision_request_ids: job.requestIds,
        instruction,
        original_text: section.current_text,
        proposed_text: proposed,
        model: reply.model,
        prompt_tokens: reply.inputTokens,
        completion_tokens: reply.outputTokens,
      });
      if (error) {
        console.error("revision insert failed:", error.message);
        return { kind: "failed", error: "The change could not be saved." };
      }
      return { kind: "proposed" };
    });

    const titles = new Map(sections.map((s) => [s.id, s.title]));
    const outcomes = requestOutcomes(plan.jobs, results, titles);
    const now = new Date().toISOString();
    await Promise.all([
      ...plan.unusable.map((u) =>
        serviceClient.from("revision_requests").update({ status: "failed", error: u.error, processed_at: now }).eq("id", u.id)
      ),
      ...[...outcomes].map(([id, o]) =>
        serviceClient.from("revision_requests").update({ status: o.status, error: o.error, processed_at: now }).eq("id", id)
      ),
    ]);
    const proposed = results.filter((r) => r.kind === "proposed").length;
    const failedCount = results.filter((r) => r.kind === "failed").length + plan.unusable.length;
    const message = proposed === 0
      ? "No changes were proposed."
      : `${proposed === 1 ? "1 change" : `${proposed} changes`} proposed.`;
    return jsonResponse({ message, proposed, failed: failedCount }, request);
  };

  /** A proposal on a draft the caller may change. */
  const openRevision = async (revisionId: unknown) => {
    if (!isUuid(revisionId)) return { refusal: bad("A valid change id is required.") };
    const { data: revision } = await serviceClient.from("revisions").select("id, section_id, instruction, status").eq("id", revisionId).maybeSingle();
    if (!revision) return { refusal: bad("Change not found.", 404) };
    if (revision.status !== "proposed") return { refusal: bad("That change has already been dealt with.", 409) };
    const { section, refusal } = await editableSection(revision.section_id);
    if (refusal) return { refusal };
    return { revision, section: section! };
  };

  const resolve = (status: "accepted" | "rejected" | "edited") => async (): Promise<Response> => {
    const { revision, section, refusal } = await openRevision(payload.revisionId);
    if (refusal) return refusal;
    let finalText: string | null = null;
    if (status === "edited") {
      if (!canEditByHand(section!)) return bad("This section can only be changed by the AI.");
      finalText = str(payload.text).trim();
      if (!finalText || finalText.length > MAX_SECTION_TEXT) return bad(`The text must be between 1 and ${MAX_SECTION_TEXT} characters.`);
    }
    const { data: result, error } = await serviceClient.rpc("resolve_revision", {
      p_revision_id: revision!.id,
      p_status: status,
      p_final_text: finalText,
      p_user: callerId,
    });
    if (error) return internalError(request, error, "resolve change");
    if (result === "stale") return bad("This section changed after the instruction was given. Regenerate the change instead.", 409);
    if (result === "gone") return bad("That change has already been dealt with.", 409);
    return jsonResponse({ message: status === "rejected" ? "Change rejected." : "Change accepted." }, request);
  };

  // The proposal set aside and the instruction asked again with a note. The
  // page processes it straight after.
  const regenerate = async (): Promise<Response> => {
    const note = str(payload.note).trim();
    if (!note || note.length > MAX_NOTE) return bad(`A note of ${MAX_NOTE} characters or fewer is required.`);
    const { revision, section, refusal } = await openRevision(payload.revisionId);
    if (refusal) return refusal;
    if (!canEditWithAi(section!)) return bad("That section can't be changed by the AI.");
    const instruction = `${revision!.instruction}\n\nFollow-up: ${note}`;
    if (instruction.length > MAX_INSTRUCTION) return bad("The instruction and note together are too long.");
    const { data: result, error } = await serviceClient.rpc("resolve_revision", {
      p_revision_id: revision!.id,
      p_status: "rejected",
      p_final_text: null,
      p_user: callerId,
    });
    if (error) return internalError(request, error, "reject change");
    if (result !== "ok") return bad("That change has already been dealt with.", 409);
    const { error: insertErr } = await serviceClient.from("revision_requests")
      .insert({ document_id: section!.document_id, section_id: section!.id, instruction, created_by: callerId });
    if (insertErr) return internalError(request, insertErr, "regenerate");
    return jsonResponse({ message: "Instruction added." }, request);
  };

  const editSection = async (): Promise<Response> => {
    const { section, refusal } = await editableSection(payload.sectionId);
    if (refusal) return refusal;
    if (!canEditByHand(section!)) return bad("This section can't be edited by hand.");
    const text = str(payload.text).trim();
    if (text.length > MAX_SECTION_TEXT) return bad(`A section can be at most ${MAX_SECTION_TEXT} characters.`);
    // Only over the text the person started from, so two editors can't
    // silently overwrite each other.
    const { data, error } = await serviceClient.from("document_sections")
      .update({ current_text: text, updated_at: new Date().toISOString() })
      .eq("id", section!.id).eq("current_text", str(payload.expectedText))
      .select("id");
    if (error) return internalError(request, error, "edit section");
    if (!data?.length) return bad("Someone changed this section since you opened it. Close it and try again.", 409);
    return jsonResponse({ message: "Section saved." }, request);
  };

  const setIncluded = async (): Promise<Response> => {
    const { section, refusal } = await editableSection(payload.sectionId);
    if (refusal) return refusal;
    if (section!.edit_mode !== "removable") return bad("Only an optional section can be left out.");
    if (typeof payload.included !== "boolean") return bad("Say whether the section is in or out.");
    const { error } = await serviceClient.rpc("set_section_included", {
      p_section_id: section!.id,
      p_included: payload.included,
      p_user: callerId,
    });
    if (error) return internalError(request, error, "include section");
    return jsonResponse({ message: payload.included ? "Section included." : "Section left out." }, request);
  };

  const requestUnlock = async (): Promise<Response> => {
    const { section, refusal } = await editableSection(payload.sectionId);
    if (refusal) return refusal;
    if (section!.edit_mode !== "locked" || section!.unlocked_by) return bad("Only a locked section can be unlocked.");
    const reason = str(payload.reason).trim();
    if (!reason || reason.length > MAX_UNLOCK_REASON) return bad(`A reason of ${MAX_UNLOCK_REASON} characters or fewer is required.`);
    const { error } = await serviceClient.from("section_unlock_requests")
      .insert({ document_id: section!.document_id, section_id: section!.id, reason, requested_by: callerId });
    if (error?.code === "23505") return bad("An unlock has already been requested for this section.", 409);
    if (error) return internalError(request, error, "request unlock");
    return jsonResponse({ message: "Unlock requested." }, request);
  };

  const decideUnlock = async (): Promise<Response> => {
    const requestId = payload.requestId;
    if (!isUuid(requestId)) return bad("A valid unlock request id is required.");
    if (typeof payload.approve !== "boolean") return bad("Say whether to unlock the section.");
    const { data: row } = await serviceClient
      .from("section_unlock_requests").select("id, status, documents(team_id, status)").eq("id", requestId).maybeSingle();
    if (!row) return bad("Unlock request not found.", 404);
    const doc = row.documents as { team_id?: unknown; status?: unknown } | null;
    if (!canDecideUnlock(teams, str(doc?.team_id))) return bad("Only a team admin can unlock a section.", 403);
    if (doc?.status !== "draft") return bad("Only a draft's sections can be unlocked.", 409);
    if (row.status !== "pending") return bad("That request has already been decided.", 409);
    if (payload.approve) {
      const { data: done, error } = await serviceClient.rpc("approve_unlock", { p_request_id: row.id, p_user: callerId });
      if (error) return internalError(request, error, "approve unlock");
      if (!done) return bad("That request has already been decided.", 409);
      return jsonResponse({ message: "Section unlocked." }, request);
    }
    const { error } = await serviceClient.from("section_unlock_requests")
      .update({ status: "declined", decided_by: callerId, decided_at: new Date().toISOString() })
      .eq("id", row.id).eq("status", "pending");
    if (error) return internalError(request, error, "decline unlock");
    return jsonResponse({ message: "Unlock declined." }, request);
  };

  const submit = async (): Promise<Response> => {
    const { doc, refusal } = await editableDocument(payload.documentId);
    if (refusal) return refusal;
    const { data: version } = await serviceClient.from("template_versions").select("fields").eq("id", str(doc!.template_version_id)).maybeSingle();
    const values = normalizeFieldValues((version?.fields ?? []) as FieldDef[], doc!.field_values);
    if (!values.ok) return bad(values.error);
    const { error } = await serviceClient.rpc("submit_document", { p_document_id: doc!.id, p_user: callerId });
    // The database's own refusals (waiting instructions, open changes) read as written.
    if (error?.code === "P0001") return bad(error.message, 409);
    if (error) return internalError(request, error, "submit document");
    return jsonResponse({ message: "Submitted for approval." }, request);
  };

  // A decision on the open step. Who may decide is approvalRight's call; a
  // send-back says why.
  const decideApproval = async (): Promise<Response> => {
    const approvalId = str(payload.approvalId);
    if (!isUuid(approvalId)) return bad("A valid approval id is required.");
    const decision = str(payload.decision);
    if (!(APPROVAL_DECISIONS as readonly string[]).includes(decision)) return bad("Unknown decision.");
    const comment = str(payload.comment).trim();
    if (comment.length > MAX_APPROVAL_COMMENT) return bad(`A comment must be ${MAX_APPROVAL_COMMENT} characters or fewer.`);
    if (decision !== "approved" && !comment) return bad("Say what needs to change, so the author knows.");
    const { data: row } = await serviceClient.from("approvals").select("id, document_id").eq("id", approvalId).maybeSingle();
    if (!row) return bad("Approval not found.", 404);
    let open: Awaited<ReturnType<typeof openStep>> = null;
    try {
      open = await openStep(serviceClient, callerId, teams, str(row.document_id));
    } catch (err) {
      return internalError(request, err, "approval");
    }
    if (!open || open.approvalId !== approvalId) return bad("This approval has already been decided.", 409);
    if (!open.standing.right.ok) return bad(open.standing.right.reason, 403);
    const { data: status, error } = await serviceClient.rpc("decide_approval", {
      p_approval_id: approvalId,
      p_decision: decision,
      p_comment: comment,
      p_user: callerId,
      p_acting_for: open.standing.right.actingFor,
    });
    if (error?.code === "P0001") return bad(error.message, 409);
    if (error) return internalError(request, error, "decide approval");
    const message = decision !== "approved"
      ? "Sent back to the author."
      : status === "approved" ? "Approved." : "Content approved. It now goes for value sign-off.";
    return jsonResponse({ message, status }, request);
  };

  // One table binds each mutation to its permission on Documents; the team
  // rules run inside the handlers.
  const MUTATIONS: Record<string, { permission: AccessAction; run: () => Promise<Response> }> = {
    add_request: { permission: "write", run: addRequest },
    delete_request: { permission: "write", run: deleteRequest },
    retry_request: { permission: "write", run: retryRequest },
    process: { permission: "write", run: processRequests },
    accept: { permission: "write", run: resolve("accepted") },
    reject: { permission: "write", run: resolve("rejected") },
    edit_revision: { permission: "write", run: resolve("edited") },
    regenerate: { permission: "write", run: regenerate },
    edit_section: { permission: "write", run: editSection },
    set_included: { permission: "write", run: setIncluded },
    request_unlock: { permission: "write", run: requestUnlock },
    decide_unlock: { permission: "write", run: decideUnlock },
    submit: { permission: "write", run: submit },
    decide_approval: { permission: "write", run: decideApproval },
  };
  const mutation = Object.hasOwn(MUTATIONS, action) ? MUTATIONS[action] : undefined;
  if (!mutation) return bad(`Unknown action: ${action}`);
  const perm = await requirePermission(serviceClient, callerId, ENTITY, mutation.permission);
  if (!perm.ok) return jsonResponse({ error: perm.error }, request, perm.status);
  return mutation.run();
  }));
