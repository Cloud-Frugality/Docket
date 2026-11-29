// The one file that knows HOW the database is asked who sees what. Today that
// is places_for, clients_for, engagements_for, folders_for, register_for,
// list_documents and file_can_edit; the Documents Own filter is applied in the
// SQL too (register_for's p_own, list_documents' own). When visibility is
// computed another way, change this file and nothing else: the tests only read
// the answers below.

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
  /** In the document list. */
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
    with own as (select coalesce((select read_level = 1 from public.caller_permission_levels(${p}, 'Documents')), false) as own_only)
    select json_build_object(
      'ownOnly', (select own_only from own),
      'places', (select coalesce(json_agg(json_build_object('id', x.id, 'seen', x.seen, 'canEdit', x.can_edit, 'locked', x.locked)), '[]'::json)
                   from public.places_for(${p}) x where x.id = any(${placeIds})),
      'clients', ${list('clients_for')},
      'engagements', ${list('engagements_for')},
      'folders', ${list('folders_for')},
      'rows', (select coalesce(json_agg(json_build_object('family_id', r.family_id, 'version', r.version, 'version_count', r.version_count)), '[]'::json)
                 from public.register_for(${p}, (select own_only from own)) r where r.family_id = any(${familyIds})),
      -- The document list of each team the files are in, as the Documents page asks for it.
      'listed', (select coalesce(json_agg(d ->> 'family_id'), '[]'::json)
                   from (select distinct f.team_id from public.files f where f.id = any(${familyIds})) t,
                        jsonb_array_elements(public.list_documents(${p}, jsonb_build_object('own', (select own_only from own), 'teamId', t.team_id), null, true, 0, 200) -> 'rows') d
                  where (d ->> 'family_id')::uuid = any(${familyIds})),
      'mayChange', (select coalesce(json_agg(f.family), '[]'::json) from (values ${asked}) f (record, family)
                     where public.file_can_edit(${p}, f.record, f.family))
    ) as answers
  `)
  const answers = row.answers as Json
  const ids = (key: string) => new Set((answers[key] as string[]).map(String))
  const listed = ids('listed')

  const fileAnswers = new Map<string, FileAnswer>()
  for (const r of answers.rows as Json[]) {
    const family = String(r.family_id)
    const file = fileAnswers.get(family) ?? { versions: [], listed: listed.has(family), versionCount: Number(r.version_count) }
    file.versions.push(Number(r.version))
    fileAnswers.set(family, file)
  }
  for (const file of fileAnswers.values()) file.versions.sort((a, b) => a - b)

  return {
    places: new Map((answers.places as Json[]).map((x) => [String(x.id), { seen: x.seen === true, canEdit: x.canEdit === true, locked: x.locked === true }])),
    lists: { client: ids('clients'), engagement: ids('engagements'), folder: ids('folders') },
    files: fileAnswers,
    mayChange: ids('mayChange'),
    ownOnly: answers.ownOnly === true,
  }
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
