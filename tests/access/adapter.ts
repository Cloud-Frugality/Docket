// The one file that knows HOW the database is asked who sees what. Today that
// is places_for, clients_for, engagements_for, folders_for, register_for and
// file_can_edit, with the Documents Own filter the functions put on top. When
// visibility is computed another way, change this file and nothing else: the
// tests only read the answers below.

import { foldersWithin, rowInReach, type Reach } from '../../supabase/functions/_shared/document-access.ts'
import { idList, lit, sql } from './db.ts'

export interface AskedPlace {
  kind: 'client' | 'engagement' | 'folder'
  id: string
}

export interface AskedFile {
  record: 'client' | 'engagement'
  /** The file's family. */
  id: string
}

interface PlaceAnswer {
  seen: boolean
  canEdit: boolean
  locked: boolean
}

interface FileAnswer {
  /** The version numbers this person is given. */
  versions: number[]
  /** In the document list: their rows include the latest live version. */
  listed: boolean
  /** How many live versions the rows they are given claim the file has. */
  versionCount: number
}

/** How one person stands to the places and files asked about. */
export interface Answers {
  places: Map<string, PlaceAnswer>
  /** The ids each list of places returns, to hold against `places`. */
  lists: { client: Set<string>; engagement: Set<string>; folder: Set<string> }
  /** The files they are given at all (after the Own filter, for someone at Documents Own). */
  files: Map<string, FileAnswer>
  /** The files the database says they may change, before anything narrows it. */
  mayChange: Set<string>
  /** At Documents Own, so `files` was narrowed to what they uploaded or reach. */
  ownOnly: boolean
}

type Json = Record<string, unknown>

/** Asks the database how `personId` stands to these places and files. */
export async function ask(personId: string, places: readonly AskedPlace[], files: readonly AskedFile[]): Promise<Answers> {
  const p = lit(personId)
  const placeIds = idList(places.map((place) => place.id))
  const familyIds = idList(files.map((file) => file.id))
  const asked = files.map((file) => `('${file.record}', ${lit(file.id)})`).join(', ')
  const list = (fn: string) => `(select coalesce(json_agg(x.id), '[]'::json) from public.${fn}(${p}) x where x.id = any(${placeIds}))`

  const [row] = await sql(`
    with
      -- What the functions load for the Own filter (loadReach): what the person is
      -- added to, and unexpired shares to them or their teams that they did not give.
      reached as (
        select a.client_id, a.engagement_id, a.folder_id, a.family_id from public.document_access a where a.profile_id = ${p}
        union all
        select s.client_id, s.engagement_id, s.folder_id, s.family_id from public.document_shares s
         where (s.profile_id = ${p} or s.team_id in (select team_id from public.team_members where user_id = ${p}))
           and (s.expires_at is null or s.expires_at > now())
           and (s.team_id is null or s.shared_by is null or s.shared_by <> ${p})
      )
    select json_build_object(
      'ownOnly', (select read_level = 1 from public.caller_permission_levels(${p}, 'Documents')),
      'places', (select coalesce(json_agg(json_build_object('id', x.id, 'seen', x.seen, 'canEdit', x.can_edit, 'locked', x.locked)), '[]'::json)
                   from public.places_for(${p}) x where x.id = any(${placeIds})),
      'clients', ${list('clients_for')},
      'engagements', ${list('engagements_for')},
      'folders', ${list('folders_for')},
      'rows', (select coalesce(json_agg(json_build_object(
                 'family_id', r.family_id, 'version', r.version, 'is_latest', r.is_latest, 'version_count', r.version_count,
                 'uploaded_by', r.uploaded_by, 'client_id', r.client_id, 'record_id', r.record_id, 'folder_id', r.folder_id)), '[]'::json)
                 from public.register_for(${p}) r where r.family_id = any(${familyIds})),
      'mayChange', (select coalesce(json_agg(f.family), '[]'::json) from (values ${asked}) f (record, family)
                     where public.file_can_edit(${p}, f.record, f.family)),
      'reached', (select coalesce(json_agg(to_json(reached)), '[]'::json) from reached),
      'folderTree', (select coalesce(json_agg(json_build_object('id', f.id, 'parentId', f.parent_id)), '[]'::json)
                       from public.document_folders f where f.id = any(${placeIds}))
    ) as answers
  `)
  const answers = row.answers as Json
  const ids = (key: string) => new Set((answers[key] as string[]).map(String))

  // At Documents Own the list is narrowed to their uploads and what they reach.
  const ownOnly = answers.ownOnly === true
  const reach = toReach(answers.reached as Json[], answers.folderTree as { id: string; parentId: string | null }[])
  const rows = (answers.rows as Json[]).filter((r) => !ownOnly || r.uploaded_by === personId || rowInReach(r, reach))

  const fileAnswers = new Map<string, FileAnswer>()
  for (const r of rows) {
    const file = fileAnswers.get(String(r.family_id)) ?? { versions: [], listed: false, versionCount: Number(r.version_count) }
    file.versions.push(Number(r.version))
    file.listed ||= r.is_latest === true
    fileAnswers.set(String(r.family_id), file)
  }
  for (const file of fileAnswers.values()) file.versions.sort((a, b) => a - b)

  return {
    places: new Map((answers.places as Json[]).map((x) => [String(x.id), { seen: x.seen === true, canEdit: x.canEdit === true, locked: x.locked === true }])),
    lists: { client: ids('clients'), engagement: ids('engagements'), folder: ids('folders') },
    files: fileAnswers,
    mayChange: ids('mayChange'),
    ownOnly,
  }
}

function toReach(reached: Json[], folders: { id: string; parentId: string | null }[]): Reach {
  const of = (column: string) => new Set(reached.map((r) => r[column]).filter((id): id is string => typeof id === 'string'))
  return { clientIds: of('client_id'), engagementIds: of('engagement_id'), folderIds: foldersWithin(folders, of('folder_id')), familyIds: of('family_id') }
}

/** Whether the person sees a place. */
export const seesPlace = (answers: Answers, id: string) => answers.places.get(id)?.seen === true
/** Whether the person may change a place (their access role still caps it). */
export const editsPlace = (answers: Answers, id: string) => answers.places.get(id)?.canEdit === true
/** Whether the person is given any version of a file. */
export const seesFile = (answers: Answers, family: string) => answers.files.has(family)
/** Whether the file is in the person's document list. */
export const listsFile = (answers: Answers, family: string) => answers.files.get(family)?.listed === true
/** Whether the person may change a file they are given (their access role still caps it). */
export const editsFile = (answers: Answers, family: string) => answers.files.has(family) && answers.mayChange.has(family)
