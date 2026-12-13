import { internalError, jsonResponse, readPayload } from "../_shared/http.ts";
import { withAuthorizedCaller } from "../_shared/serve.ts";
import { RATE_LIMIT_RESPONSE, takeHeavyReadToken, takeRateLimitToken } from "../_shared/rate-limit.ts";
import { callerTeams } from "../_shared/permissions.ts";
import { logAdminEvent, type AdminEventInput } from "../_shared/admin-events.ts";
import { BOARDS_OFF } from "../_shared/boards.ts";
import { boardsEnabled, groupsOf, type BoardContext } from "./context.ts";
import {
  addCheckItem, addComment, archiveCard, createCard, deleteCard, deleteComment, markCommentsRead, moveCard, orderCheckItems, readArchivedCards,
  readBoardPeople, readCard, readCardComments, readMyCards, readSearchCards, removeCheckItem, resolveComment, updateCard, updateCheckItem, updateComment,
} from "./cards.ts";
import { attachFiles, detachFile, readCardsForFile } from "./files.ts";
import {
  archiveBoard, createBoard, deleteBoard, deleteBoardTemplate, readBoard, readBoardAccess, readBoards, readBoardTemplates, renameBoardTemplate,
  saveBoardAccess, saveBoardColumns, saveBoardFields, saveBoardLabels, saveBoardTemplate, saveColumnFields, saveColumnTimes, updateBoard,
} from "./setup.ts";

// Boards: the entry. It checks who is calling and that the organisation has boards switched on, then hands
// the request to the handler for its read or its change. Boards are not an access-role entity: who may do
// what is each board's own list, with its team's admins and the global admins over it (boards.ts), and every
// handler reads the board with the caller's level before it does anything. The handlers are beside this
// file: setup.ts (boards, columns, labels, fields, access, templates), cards.ts and files.ts.

// Each read, by its `action`.
const READS: Record<string, (ctx: BoardContext, params: URLSearchParams) => Promise<Response>> = {
  boards: readBoards,
  board: readBoard,
  card: readCard,
  card_comments: readCardComments,
  my_cards: readMyCards,
  search_cards: readSearchCards,
  archived_cards: readArchivedCards,
  board_access: readBoardAccess,
  board_people: readBoardPeople,
  board_templates: readBoardTemplates,
  cards_for_file: readCardsForFile,
};

// The reads that give many cards at once take a token from the caller's read bucket, as a search of the
// file list does: someone working by hand never empties it, a script pulling everything does.
const HEAVY_READS: readonly string[] = ["board", "my_cards", "search_cards", "archived_cards"];

// One table binds each change to its handler; each handler checks the caller's level on the board.
const MUTATIONS: Record<string, (ctx: BoardContext) => Promise<Response>> = {
  create_board: createBoard,
  update_board: updateBoard,
  archive_board: archiveBoard,
  delete_board: deleteBoard,
  save_board_columns: saveBoardColumns,
  save_board_labels: saveBoardLabels,
  save_board_fields: saveBoardFields,
  save_column_fields: saveColumnFields,
  save_column_times: saveColumnTimes,
  save_board_access: saveBoardAccess,
  save_board_template: saveBoardTemplate,
  rename_board_template: renameBoardTemplate,
  delete_board_template: deleteBoardTemplate,
  create_card: createCard,
  update_card: updateCard,
  move_card: moveCard,
  archive_card: archiveCard,
  delete_card: deleteCard,
  add_check_item: addCheckItem,
  update_check_item: updateCheckItem,
  remove_check_item: removeCheckItem,
  order_check_items: orderCheckItems,
  add_comment: addComment,
  update_comment: updateComment,
  resolve_comment: resolveComment,
  delete_comment: deleteComment,
  mark_comments_read: markCommentsRead,
  attach_files: attachFiles,
  detach_file: detachFile,
};

Deno.serve((request) =>
  withAuthorizedCaller(request, async ({ request, serviceClient, callerId }) => {
    let on: boolean;
    let groupIds: string[];
    try {
      [on, groupIds] = await Promise.all([boardsEnabled(serviceClient), groupsOf(serviceClient, callerId)]);
    } catch (error) {
      return internalError(request, error, "read caller");
    }
    // Off, nothing is read or changed, and nothing is deleted.
    if (!on) return jsonResponse({ error: BOARDS_OFF }, request, 400);
    const teams = await callerTeams(serviceClient, callerId);
    const caller = { callerId, globalAdmin: teams.globalAdmin, teamIds: teams.teamIds, adminTeamIds: teams.adminTeamIds, groupIds };
    const history = (event: Omit<AdminEventInput, "actor">) => logAdminEvent(serviceClient, { actor: callerId, ...event });

    // Reads
    if (request.method === "GET") {
      const params = new URL(request.url).searchParams;
      const action = params.get("action") ?? "";
      if (!Object.hasOwn(READS, action)) return jsonResponse({ error: `Unknown action: ${action}` }, request, 400);
      if (HEAVY_READS.includes(action) && !(await takeHeavyReadToken(serviceClient, callerId))) {
        return jsonResponse({ error: RATE_LIMIT_RESPONSE.error }, request, RATE_LIMIT_RESPONSE.status);
      }
      return READS[action]({ request, serviceClient, callerId, caller, payload: {}, history }, params);
    }

    // Changes. Dragging cards about is many small ones, so the bucket is roomier than the other functions'.
    const payload = await readPayload(request);
    const action = typeof payload.action === "string" ? payload.action.trim().toLowerCase() : "";
    const allowed = await takeRateLimitToken(serviceClient, `boards:${callerId}`, 120, 2);
    if (!allowed) return jsonResponse({ error: RATE_LIMIT_RESPONSE.error }, request, RATE_LIMIT_RESPONSE.status);
    const run = Object.hasOwn(MUTATIONS, action) ? MUTATIONS[action] : undefined;
    if (!run) return jsonResponse({ error: `Unknown action: ${action}` }, request, 400);
    return run({ request, serviceClient, callerId, caller, payload, history });
  }));
