import { describe, expect, it, vi } from 'vitest'
import {
  answer,
  negotiateVersion,
  requestId,
  RPC,
  textResult,
  versionHeaderOk,
  type McpServer,
} from '../../supabase/functions/_shared/mcp-protocol.ts'
import {
  abilityOf,
  assistantInstructions,
  capText,
  cardLink,
  changesSomething,
  fileLink,
  matchPeople,
  MAX_UPLOAD_BYTES,
  parseToolArgs,
  pickByName,
  requiredFieldsRefusal,
  TOOL_NAMES,
  toolsFor,
  uploadBytes,
} from '../../supabase/functions/_shared/mcp-tools.ts'
import { ASSISTANT_ABILITIES, type AssistantAbility } from '../../supabase/functions/_shared/assistants.ts'

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const ID2 = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const READING: AssistantAbility[] = ['files.find', 'files.read', 'places.see', 'boards.see']
const ALL = [...ASSISTANT_ABILITIES]

function server(abilities: AssistantAbility[] = READING) {
  const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => textResult(`${name} ${JSON.stringify(args)}`))
  const s: McpServer = { name: 'Docket', version: '1.0.0', instructions: 'Hello.', tools: toolsFor('on', abilities), callTool }
  return { s, callTool }
}

describe('protocol versions', () => {
  it('echoes a version it speaks and offers its latest otherwise', () => {
    expect(negotiateVersion('2025-03-26')).toBe('2025-03-26')
    expect(negotiateVersion('2025-06-18')).toBe('2025-06-18')
    expect(negotiateVersion('2025-11-25')).toBe('2025-11-25')
    expect(negotiateVersion('2024-11-05')).toBe('2025-11-25')
    expect(negotiateVersion(undefined)).toBe('2025-11-25')
  })

  it('takes a missing version header and refuses one it does not speak', () => {
    expect(versionHeaderOk(null)).toBe(true)
    expect(versionHeaderOk('2025-03-26')).toBe(true)
    expect(versionHeaderOk('2025-11-25')).toBe(true)
    expect(versionHeaderOk('1999-01-01')).toBe(false)
  })
})

describe('answer', () => {
  it('answers initialize with the server, its tools capability and its instructions', async () => {
    const { s } = server()
    const reply = await answer({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, s)
    expect(reply).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'Docket', version: '1.0.0' },
        instructions: 'Hello.',
      },
    })
  })

  it('answers nothing to a notification or a response', async () => {
    const { s } = server()
    expect(await answer({ jsonrpc: '2.0', method: 'notifications/initialized' }, s)).toBeNull()
    expect(await answer({ jsonrpc: '2.0', id: 5, result: {} }, s)).toBeNull()
    expect(await answer([{ jsonrpc: '2.0', method: 'notifications/cancelled', params: {} }], s)).toBeNull()
  })

  it('answers ping, and says when a method is unknown', async () => {
    const { s } = server()
    expect(await answer({ jsonrpc: '2.0', id: 'a', method: 'ping' }, s)).toEqual({ jsonrpc: '2.0', id: 'a', result: {} })
    expect(await answer({ jsonrpc: '2.0', id: 2, method: 'resources/list' }, s))
      .toMatchObject({ id: 2, error: { code: RPC.methodNotFound } })
  })

  it('refuses what is not JSON-RPC', async () => {
    const { s } = server()
    expect(await answer('hello', s)).toMatchObject({ id: null, error: { code: RPC.invalidRequest } })
    expect(await answer({ id: 1, method: 'ping' }, s)).toMatchObject({ id: 1, error: { code: RPC.invalidRequest } })
    expect(await answer([], s)).toMatchObject({ error: { code: RPC.invalidRequest } })
  })

  it('lists the tools and runs one, refusing one not offered', async () => {
    const { s, callTool } = server()
    const listed = await answer({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, s) as { result: { tools: { name: string }[] } }
    expect(listed.result.tools.map((t) => t.name)).toContain('search_files')
    const ran = await answer({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_file', arguments: { fileId: ID } } }, s)
    expect(ran).toMatchObject({ id: 2, result: { content: [{ type: 'text' }] } })
    expect(callTool).toHaveBeenCalledWith('get_file', { fileId: ID })
    // A tool of an ability not ticked is not there to call.
    expect(await answer({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_card', arguments: {} } }, s))
      .toMatchObject({ id: 3, error: { code: RPC.invalidParams } })
    expect(await answer({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_file', arguments: [1] } }, s))
      .toMatchObject({ id: 4, error: { code: RPC.invalidParams } })
    expect(callTool).toHaveBeenCalledTimes(1)
  })

  it('answers a batch in order, leaving out its notifications', async () => {
    const { s } = server()
    const reply = await answer([
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'ping' },
    ], s)
    expect(reply).toEqual([{ jsonrpc: '2.0', id: 1, result: {} }, { jsonrpc: '2.0', id: 2, result: {} }])
  })

  it('finds the id of a lone request for an early refusal', () => {
    expect(requestId({ jsonrpc: '2.0', id: 7, method: 'ping' })).toBe(7)
    expect(requestId([{ id: 7 }])).toBeNull()
    expect(requestId(null)).toBeNull()
  })
})

describe('toolsFor', () => {
  it('offers nothing when off, whatever is ticked', () => {
    expect(toolsFor('off', ALL)).toEqual([])
    expect(toolsFor('on', [])).toEqual([])
  })

  it('offers the tools of each ability ticked, and only those', () => {
    const names = (abilities: AssistantAbility[]) => toolsFor('on', abilities).map((t) => t.name).sort()
    expect(names(['files.find'])).toEqual(['get_file', 'search_files'])
    expect(names(['files.read'])).toEqual(['read_file'])
    expect(names(['files.upload'])).toEqual(['upload_file'])
    expect(names(['files.organise'])).toEqual(['move_file', 'rename_file'])
    expect(names(['places.see'])).toEqual(['list_clients', 'list_engagements', 'list_folders'])
    expect(names(['places.folders'])).toEqual(['create_folder'])
    expect(names(['places.records'])).toEqual(['create_client', 'create_engagement'])
    expect(names(['boards.see'])).toEqual(['get_card', 'list_boards', 'my_cards', 'search_cards'])
    expect(names(['boards.comment'])).toEqual(['add_card_comment'])
    expect(names(['boards.cards'])).toEqual(['create_card', 'update_card'])
    expect(names(['boards.create'])).toEqual(['create_board'])
    expect(names(ALL)).toEqual([...TOOL_NAMES].sort())
  })

  it('gives every tool an ability, and none that deletes, archives, approves or changes access', () => {
    for (const name of TOOL_NAMES) expect(ASSISTANT_ABILITIES).toContain(abilityOf(name))
    expect(TOOL_NAMES.join(' ')).not.toMatch(/delete|archive|approve|access|share|setting|user|role/)
  })

  it('describes each with a schema, a Title Case title and whether it only reads', () => {
    for (const tool of toolsFor('on', ALL)) {
      expect(tool.description.length).toBeGreaterThan(20)
      expect(tool.inputSchema).toMatchObject({ type: 'object', additionalProperties: false })
      const changes = changesSomething(tool.name)
      expect(tool.title).toMatch(/^[A-Z][a-z]*( [A-Z][a-z]*)*$/)
      expect(tool.annotations).toEqual({ title: tool.title, readOnlyHint: !changes, destructiveHint: changes, idempotentHint: !changes, openWorldHint: false })
    }
    expect(toolsFor('on', READING).find((t) => t.name === 'get_file')?.inputSchema).toMatchObject({ required: ['fileId'] })
  })

  it('marks every new tool as changing something', () => {
    for (const name of ['upload_file', 'rename_file', 'move_file', 'create_folder', 'create_client', 'create_engagement', 'update_card', 'create_board']) {
      expect(changesSomething(name)).toBe(true)
    }
    for (const name of ['search_files', 'get_file', 'read_file', 'list_clients', 'get_card']) expect(changesSomething(name)).toBe(false)
  })

  it('puts choices and lists in the schema', () => {
    const update = toolsFor('on', ['boards.cards']).find((t) => t.name === 'update_card')!.inputSchema as { properties: Record<string, unknown>; required: string[] }
    expect(update.required).toEqual(['cardId', 'revision'])
    expect(update.properties.priority).toMatchObject({ type: 'string', enum: ['low', 'medium', 'important', 'urgent'] })
    expect(update.properties.assign).toMatchObject({ type: 'array', items: { type: 'string' }, maxItems: 20 })
  })
})

describe('parseToolArgs', () => {
  it('takes good arguments, trimming words and lower-casing ids', () => {
    expect(parseToolArgs('search_files', { words: '  lease  ', clientId: ID.toUpperCase(), limit: 5 }))
      .toEqual({ ok: true, args: { words: 'lease', clientId: ID, limit: 5 } })
    expect(parseToolArgs('read_file', { fileId: ID, version: '2' })).toEqual({ ok: true, args: { fileId: ID, version: 2 } })
    expect(parseToolArgs('my_cards', {})).toEqual({ ok: true, args: {} })
  })

  it('says what is missing or wrong', () => {
    expect(parseToolArgs('get_file', {})).toEqual({ ok: false, error: 'fileId is required.' })
    expect(parseToolArgs('get_file', { fileId: '12' })).toMatchObject({ ok: false })
    expect(parseToolArgs('search_files', { words: 'x', limit: 51 })).toMatchObject({ ok: false })
    expect(parseToolArgs('search_files', { words: 'x', limit: 2.5 })).toMatchObject({ ok: false })
    expect(parseToolArgs('search_files', { words: 7 })).toMatchObject({ ok: false })
    expect(parseToolArgs('search_files', { words: 'x'.repeat(201) })).toMatchObject({ ok: false })
    expect(parseToolArgs('create_card', { boardId: ID, title: '   ' })).toEqual({ ok: false, error: 'title is required.' })
    expect(parseToolArgs('nothing', {})).toMatchObject({ ok: false })
  })

  it('needs something to search by, and one place for folders', () => {
    expect(parseToolArgs('search_files', {})).toMatchObject({ ok: false })
    expect(parseToolArgs('search_files', { folderId: ID })).toMatchObject({ ok: true })
    expect(parseToolArgs('list_folders', {})).toMatchObject({ ok: false })
    expect(parseToolArgs('list_folders', { clientId: ID, engagementId: ID })).toMatchObject({ ok: false })
    expect(parseToolArgs('list_folders', { engagementId: ID })).toMatchObject({ ok: true })
  })
})

describe('what a tool gives back', () => {
  it('cuts a long text and says so', () => {
    expect(capText('abc', 5)).toEqual({ text: 'abc', cut: false })
    expect(capText('abcdef', 5)).toEqual({ text: 'abcde', cut: true })
  })

  it('makes the links the Windows app opens', () => {
    expect(fileLink({ record: 'engagement', id: 'v1', recordId: 'e1', folderId: 'f1', familyId: 'm1' }))
      .toBe('docket://open?record=engagement&id=v1&recordId=e1&folderId=f1&familyId=m1')
    expect(fileLink({ record: 'client', id: 'v1', recordId: 'c1', folderId: null })).toBe('docket://open?record=client&id=v1&recordId=c1')
    expect(cardLink('b1', 'c1')).toBe('docket://open?kind=card&id=c1&record=board&recordId=b1')
  })

  it("tells the model what Docket is in the organisation's words, and what is switched on", () => {
    const terms = { client: 'Customer', clients: 'Customers', engagement: 'Matter', engagements: 'Matters', folders: 'Folders' }
    const read = assistantInstructions(terms, READING)
    expect(read).toContain('customers and their matters')
    expect(read).toContain('find files and their details, read a file\'s text')
    expect(read).toContain('Nothing can be changed here.')
    const all = assistantInstructions(terms, ALL)
    expect(all).toContain('upload new files and new versions')
    expect(all).toContain('add boards')
    expect(all).toContain('Nothing can be deleted, archived or approved here.')
    expect(assistantInstructions(terms, [])).toContain('switched nothing on')
  })
})

describe('the new tools\' arguments', () => {
  it('uploads a new file or a new version, with the content one way', () => {
    expect(parseToolArgs('upload_file', { clientId: ID, name: ' notes.txt ', category: 'Other', text: '  hi  ' }))
      .toEqual({ ok: true, args: { clientId: ID, name: 'notes.txt', category: 'Other', text: '  hi  ' } })
    expect(parseToolArgs('upload_file', { fileId: ID, base64: 'aGk=' })).toEqual({ ok: true, args: { fileId: ID, base64: 'aGk=' } })
    expect(parseToolArgs('upload_file', { folderId: ID, name: 'a.txt', category: 'Other', text: 'x' })).toMatchObject({ ok: true })
    expect(parseToolArgs('upload_file', { clientId: ID, name: 'a.txt', category: 'Other' })).toMatchObject({ ok: false, error: expect.stringMatching(/text or as base64/) })
    expect(parseToolArgs('upload_file', { clientId: ID, name: 'a.txt', category: 'Other', text: 'x', base64: 'eA==' })).toMatchObject({ ok: false })
    expect(parseToolArgs('upload_file', { fileId: ID, name: 'b.txt', text: 'x' })).toMatchObject({ ok: false, error: expect.stringMatching(/only fileId/) })
    expect(parseToolArgs('upload_file', { name: 'a.txt', category: 'Other', text: 'x' })).toMatchObject({ ok: false, error: expect.stringMatching(/Say where/) })
    expect(parseToolArgs('upload_file', { clientId: ID, engagementId: ID2, name: 'a.txt', category: 'Other', text: 'x' })).toMatchObject({ ok: false })
    expect(parseToolArgs('upload_file', { clientId: ID, category: 'Other', text: 'x' })).toEqual({ ok: false, error: 'A new file needs a name.' })
    expect(parseToolArgs('upload_file', { clientId: ID, name: 'a.txt', text: 'x' })).toEqual({ ok: false, error: 'A new file needs a category.' })
    expect(parseToolArgs('upload_file', { clientId: ID, name: 'a'.repeat(256), category: 'Other', text: 'x' })).toMatchObject({ ok: false })
    expect(parseToolArgs('upload_file', { fileId: ID, text: 'x'.repeat(MAX_UPLOAD_BYTES + 1) })).toMatchObject({ ok: false })
  })

  it('renames and moves a file somewhere', () => {
    expect(parseToolArgs('rename_file', { fileId: ID, name: 'New.docx' })).toEqual({ ok: true, args: { fileId: ID, name: 'New.docx' } })
    expect(parseToolArgs('rename_file', { fileId: ID })).toEqual({ ok: false, error: 'name is required.' })
    expect(parseToolArgs('move_file', { fileId: ID, folderId: ID2 })).toMatchObject({ ok: true })
    expect(parseToolArgs('move_file', { fileId: ID, engagementId: ID2 })).toMatchObject({ ok: true })
    expect(parseToolArgs('move_file', { fileId: ID })).toMatchObject({ ok: false, error: expect.stringMatching(/Say where/) })
    expect(parseToolArgs('move_file', { fileId: ID, clientId: ID2, engagementId: ID2 })).toMatchObject({ ok: false })
  })

  it('adds folders, clients and engagements', () => {
    expect(parseToolArgs('create_folder', { name: 'Tax', engagementId: ID })).toMatchObject({ ok: true })
    expect(parseToolArgs('create_folder', { name: 'Tax', parentFolderId: ID })).toMatchObject({ ok: true })
    expect(parseToolArgs('create_folder', { name: 'Tax' })).toMatchObject({ ok: false })
    expect(parseToolArgs('create_folder', { name: 'x'.repeat(121), clientId: ID })).toMatchObject({ ok: false })
    expect(parseToolArgs('create_client', { name: 'Acme' })).toEqual({ ok: true, args: { name: 'Acme' } })
    expect(parseToolArgs('create_client', { name: 'Acme', teamId: 'team' })).toMatchObject({ ok: false })
    expect(parseToolArgs('create_engagement', { clientId: ID, name: 'Audit 2026', type: 'Audit' })).toMatchObject({ ok: true })
    expect(parseToolArgs('create_engagement', { clientId: ID, name: 'Audit 2026' })).toEqual({ ok: false, error: 'type is required.' })
  })

  it('updates a card with its revision and at least one change', () => {
    expect(parseToolArgs('update_card', { cardId: ID, revision: 3, priority: 'Urgent', status: 'in_progress', dueDate: '2027-01-31', assign: ['a@x.com', ' A@X.com '] }))
      .toEqual({ ok: true, args: { cardId: ID, revision: 3, priority: 'urgent', status: 'in_progress', dueDate: '2027-01-31', assign: ['a@x.com'] } })
    expect(parseToolArgs('update_card', { cardId: ID, revision: 0, dueDate: 'none' })).toMatchObject({ ok: true })
    expect(parseToolArgs('update_card', { cardId: ID, title: 'x' })).toEqual({ ok: false, error: 'revision is required.' })
    expect(parseToolArgs('update_card', { cardId: ID, revision: 1 })).toEqual({ ok: false, error: 'Give at least one thing to change.' })
    expect(parseToolArgs('update_card', { cardId: ID, revision: 1, priority: 'huge' })).toMatchObject({ ok: false, error: expect.stringMatching(/^priority must be one of: low/) })
    expect(parseToolArgs('update_card', { cardId: ID, revision: 1, dueDate: 'tomorrow' })).toMatchObject({ ok: false })
    expect(parseToolArgs('update_card', { cardId: ID, revision: 1, assign: 'a@x.com' })).toEqual({ ok: false, error: 'assign must be a list.' })
    expect(parseToolArgs('update_card', { cardId: ID, revision: 1, assign: Array(21).fill('a').map((a, i) => a + i) })).toMatchObject({ ok: false })
    expect(parseToolArgs('update_card', { cardId: ID, revision: 1, assign: ['Ann'], unassign: ['ann'] })).toMatchObject({ ok: false, error: expect.stringMatching(/both/) })
    expect(parseToolArgs('update_card', { cardId: ID, revision: -1, title: 'x' })).toMatchObject({ ok: false })
  })

  it('adds a board with a name', () => {
    expect(parseToolArgs('create_board', { name: 'Launch', clientId: ID })).toMatchObject({ ok: true })
    expect(parseToolArgs('create_board', { name: 'x'.repeat(101) })).toMatchObject({ ok: false })
    expect(parseToolArgs('create_board', {})).toEqual({ ok: false, error: 'name is required.' })
  })
})

describe('what the new tools work out', () => {
  it('reads an upload from text or base64, within the limit', () => {
    expect(uploadBytes({ text: 'héllo' })).toEqual({ ok: true, bytes: new TextEncoder().encode('héllo') })
    expect(uploadBytes({ base64: 'aGk=' })).toEqual({ ok: true, bytes: new Uint8Array([104, 105]) })
    expect(uploadBytes({ base64: 'aG\nk=' })).toMatchObject({ ok: true })
    expect(uploadBytes({ base64: 'not base64!' })).toEqual({ ok: false, error: 'base64 is not valid base64.' })
    expect(uploadBytes({ base64: '' })).toMatchObject({ ok: false, error: expect.stringMatching(/empty/) })
    expect(uploadBytes({ text: 'abcd' }, 3)).toMatchObject({ ok: false, error: expect.stringMatching(/at most/) })
  })

  it('picks a stage, type or category by name, naming the choices when it is not one', () => {
    const stages = [{ id: '1', name: 'To Do' }, { id: '2', name: 'Done' }]
    expect(pickByName(stages, ' done ', 'stage')).toEqual({ ok: true, item: stages[1] })
    expect(pickByName(stages, 'Doing', 'stage')).toEqual({ ok: false, error: '"Doing" is not a stage here. Choose from: "To Do", "Done".' })
    expect(pickByName([...stages, { id: '3', name: 'done' }], 'Done', 'stage')).toMatchObject({ ok: false, error: expect.stringMatching(/More than one/) })
    expect(pickByName([], 'x', 'stage')).toMatchObject({ ok: false })
  })

  it('matches people by email first, then by name, refusing the unknown and the ambiguous', () => {
    const people = [
      { id: 'a', name: 'Ann Lee', email: 'ann@x.com' },
      { id: 'b', name: 'Bob Roe', email: 'bob@x.com' },
      { id: 'c', name: 'Bob Roe', email: 'bob2@x.com' },
    ]
    expect(matchPeople(people, ['ANN@x.com', 'ann lee'], 'them')).toEqual({ ok: true, ids: ['a'] })
    expect(matchPeople(people, ['bob2@x.com'], 'them')).toEqual({ ok: true, ids: ['c'] })
    expect(matchPeople(people, ['Bob Roe'], 'them')).toMatchObject({ ok: false, error: expect.stringMatching(/More than one/) })
    expect(matchPeople(people, ['Cat'], 'the people on this card')).toMatchObject({ ok: false, error: expect.stringMatching(/^"Cat" is not one of the people on this card/) })
  })

  it('names the required fields an assistant does not fill in', () => {
    expect(requiredFieldsRefusal('client', [])).toBeNull()
    expect(requiredFieldsRefusal('client', ['Industry'])).toBe('The client form has required field an assistant can\'t fill in: "Industry". Add the client in Docket instead.')
    expect(requiredFieldsRefusal('engagement', ['A', 'B'])).toMatch(/required fields an assistant can't fill in: "A", "B"/)
  })
})
