// Runs the tools an assistant calls, each through the app's own handlers as the person, so it sees and does no more
// than they could in the app. The tools themselves are in files.ts, places.ts, boards.ts and people-and-audit.ts.

import { takeAssistantReadToken, takeRateLimitToken } from "../_shared/rate-limit.ts";
import { changesSomething } from "../_shared/mcp-tools.ts";
import { parseToolArgs, type ToolArgs } from "../_shared/mcp-tool-args.ts";
import { errorResult, type ToolResult } from "../_shared/mcp-protocol.ts";
import { type ToolContext, TOO_MANY } from "./context.ts";
import { searchFiles, listCategories, getFile, readFile, uploadFile, updateFileDetails, renameFile, moveFile } from "./files.ts";
import {
  listTeams, listEngagementTypes, listClients, listEngagements, listFolders, createFolder, createClient, createEngagement, updateClient,
  updateEngagement,
} from "./places.ts";
import {
  cardsAcross, searchCards, listBoards, listBoardPeople, listCards, getCard, addCardComment, resolveCardComment, createCard, createCards, updateCard,
  addChecklistItem, updateChecklistItem, removeChecklistItem, createBoard, updateBoard, addStage, updateStage, createLabel, updateLabel,
} from "./boards.ts";
import { listPeople, searchAuditLog, getItemHistory, getInsights, getStorageUse } from "./people-and-audit.ts";

// ---------------------------------------------------------------- running one

const RUNS: Record<string, (ctx: ToolContext, args: ToolArgs) => Promise<ToolResult>> = {
  search_files: searchFiles,
  get_file: getFile,
  list_categories: listCategories,
  read_file: readFile,
  upload_file: uploadFile,
  update_file_details: updateFileDetails,
  rename_file: renameFile,
  move_file: moveFile,
  list_teams: listTeams,
  list_clients: listClients,
  list_engagements: listEngagements,
  list_engagement_types: listEngagementTypes,
  list_folders: listFolders,
  create_folder: createFolder,
  create_client: createClient,
  create_engagement: createEngagement,
  update_client: updateClient,
  update_engagement: updateEngagement,
  list_boards: listBoards,
  list_cards: listCards,
  list_board_people: listBoardPeople,
  search_cards: searchCards,
  get_card: getCard,
  my_cards: (ctx, args) => cardsAcross(ctx, "my_cards", args, {}),
  add_card_comment: addCardComment,
  resolve_card_comment: resolveCardComment,
  create_card: createCard,
  create_cards: createCards,
  update_card: updateCard,
  add_checklist_item: addChecklistItem,
  update_checklist_item: updateChecklistItem,
  remove_checklist_item: removeChecklistItem,
  create_board: createBoard,
  update_board: updateBoard,
  add_stage: addStage,
  update_stage: updateStage,
  create_label: createLabel,
  update_label: updateLabel,
  list_people: listPeople,
  search_audit_log: searchAuditLog,
  get_item_history: getItemHistory,
  get_insights: getInsights,
  get_storage_use: getStorageUse,
};

/** Runs one tool the caller was offered. Anything unexpected is logged and said plainly, never in detail. */
export async function runTool(ctx: ToolContext, name: string, raw: Record<string, unknown>): Promise<ToolResult> {
  const parsed = parseToolArgs(name, raw, ctx.abilities);
  if (!parsed.ok) return errorResult(parsed.error);
  // Changes take a token from a bucket of their own, as the functions' changes do.
  // So does everything read, or a runaway assistant could ask without end.
  const within = changesSomething(name)
    ? await takeRateLimitToken(ctx.serviceClient, `assistant:${ctx.callerId}`, 20, 0.5)
    : await takeAssistantReadToken(ctx.serviceClient, ctx.callerId);
  if (!within) return TOO_MANY;
  try {
    return await RUNS[name](ctx, parsed.args);
  } catch (error) {
    console.error(`mcp ${name}:`, error instanceof Error ? error.message : JSON.stringify(error));
    return errorResult(`Docket ran into a problem running ${name}. Try again in a minute; if it keeps happening, do it in Docket instead.`);
  }
}
