// The small, fixed world the access tests ask about: three teams, ten people,
// and clients, engagements, folders and files with every kind of lock, added
// person and share. The seed builds it from this and the expectations name
// its items by key, so this file is the only place the world is described.

export type Kind = 'client' | 'engagement' | 'folder' | 'file'
export type TeamKey = 'A' | 'B' | 'C'

export const TEAMS: Record<TeamKey, string> = { A: 'Access Alpha', B: 'Access Beta', C: 'Access Gamma' }

export const ROLES = ['Administrator', 'Member', 'Own only'] as const
export type RoleName = (typeof ROLES)[number]

interface Person {
  name: string
  role: RoleName
  teams: Partial<Record<TeamKey, 'member' | 'team_admin'>>
  disabled?: boolean
}

export const PEOPLE = {
  gail: { name: 'Gail Global', role: 'Administrator', teams: {} },
  tara: { name: 'Tara Teamadmin', role: 'Member', teams: { A: 'team_admin' } },
  mia: { name: 'Mia Member', role: 'Member', teams: { A: 'member' } },
  max: { name: 'Max Member', role: 'Member', teams: { A: 'member' } },
  abby: { name: 'Abby Both', role: 'Member', teams: { A: 'member', B: 'member' } },
  ben: { name: 'Ben Beta', role: 'Member', teams: { B: 'member' } },
  nora: { name: 'Nora Noteam', role: 'Member', teams: {} },
  // Lee uploaded files while in team A and has since been taken out of it.
  lee: { name: 'Lee Left', role: 'Member', teams: {} },
  owen: { name: 'Owen Ownonly', role: 'Own only', teams: { A: 'member' } },
  // Dan holds the Administrator role and sits in team A, but is disabled.
  dan: { name: 'Dan Disabled', role: 'Administrator', teams: { A: 'member' }, disabled: true },
} satisfies Record<string, Person>

export type PersonKey = keyof typeof PEOPLE
export const PERSON_KEYS = Object.keys(PEOPLE) as PersonKey[]
export const person = (key: PersonKey): Person => PEOPLE[key]

export interface Share {
  to: PersonKey | `team ${TeamKey}`
  /** No end unless said: `later` ends in 2099, `past` ran out in 2020. */
  ends?: 'later' | 'past'
}

interface Options {
  locked?: boolean
  /** People added to the item. */
  added?: Partial<Record<PersonKey, 'view' | 'edit'>>
  /** Teams listed on the item. */
  addedTeams?: Partial<Record<TeamKey, 'view' | 'edit'>>
  /** People listed on the item whose end has passed. */
  ended?: PersonKey[]
  /** Can view rows, to a person or a team, with an end or none. They were shares once; now they are rows of the same list. */
  shares?: Share[]
  /** A file whose lock and people an admin set. */
  byAdmin?: boolean
}

interface Version {
  by: PersonKey
  removed: boolean
}

interface Node extends Options {
  kind: Kind
  key: string
  name: string
  team?: TeamKey
  versions?: Version[]
  children: Node[]
}

const client = (key: string, team: TeamKey, name: string, options: Options, children: Node[]): Node =>
  ({ kind: 'client', key, name, team, ...options, children })
const engagement = (key: string, name: string, options: Options, children: Node[]): Node =>
  ({ kind: 'engagement', key, name, ...options, children })
const folder = (key: string, name: string, options: Options, children: Node[]): Node =>
  ({ kind: 'folder', key, name, ...options, children })
/** One uploader per version, oldest first. */
const file = (key: string, name: string, versions: (PersonKey | Version)[], options: Options = {}): Node =>
  ({ kind: 'file', key, name, ...options, versions: versions.map((v) => (typeof v === 'string' ? { by: v, removed: false } : v)), children: [] })
/** A version that sits in the recycle bin. */
const removed = (by: PersonKey): Version => ({ by, removed: true })

const TREE: Node[] = [
  // ---------------------------------------------------------------- team A
  client('A1', 'A', 'Acme', { shares: [{ to: 'nora' }] }, [
    folder('F1', 'Contracts', { added: { owen: 'view' } }, [
      folder('F2', '2024', {}, [
        folder('F3', 'Signed', {}, [
          file('msa', 'msa.pdf', ['tara', 'tara']),
        ]),
      ]),
    ]),
    // Shared with Ben before it was locked: the share must open nothing now.
    folder('FL', 'Private', { locked: true, added: { abby: 'edit' }, shares: [{ to: 'ben' }] }, [
      file('note', 'private-note.pdf', ['tara'], { shares: [{ to: 'ben' }] }),
      folder('FLi', 'Inner', {}, [
        // Max uploaded this into a folder he can no longer open.
        file('inner', 'inner.pdf', ['max']),
      ]),
    ]),
    // Max is a member and could change it; he was then added as Can view.
    file('profile', 'profile.pdf', ['mia', 'max', 'mia'], { added: { max: 'view' } }),
    file('old', 'old.pdf', [removed('mia')]),
    // Mia's file, locked after Max uploaded its second version.
    file('salary', 'salary.pdf', ['mia', 'max'], { locked: true, added: { abby: 'view' }, shares: [{ to: 'ben' }] }),

    engagement('E1', 'Audit', {}, [
      folder('EF1', 'Working', {}, [
        file('binned', 'binned.pdf', [removed('max')]),
        folder('EF2', 'Drafts', {}, [
          file('plan', 'plan.docx', ['mia', 'mia', 'mia']),
          folder('EF3', 'Final', {}, [
            file('board', 'board.pdf', ['max'], { locked: true, byAdmin: true, added: { mia: 'edit' } }),
          ]),
        ]),
      ]),
      file('scope', 'scope.pdf', ['max'], { added: { ben: 'edit' } }),
      file('owens', 'owens.pdf', ['owen']),
      // Its second version was removed, so the first is the latest again.
      file('half', 'half.pdf', ['mia', removed('mia')]),
    ]),
    engagement('E2', 'Secret', { locked: true, added: { max: 'view' } }, [
      folder('E2F1', 'Deal room', { added: { ben: 'edit' } }, [
        folder('E2F2', 'Bids', {}, [
          file('bid', 'bid.pdf', ['tara', 'tara']),
        ]),
      ]),
      file('terms', 'terms.pdf', ['tara'], { shares: [{ to: 'lee' }] }),
    ]),
    engagement('E3', 'Advisory', {}, [
      file('lee1', 'lee-single.pdf', ['lee']),
      file('lee2', 'lee-first.pdf', ['lee', 'mia']),
      file('lee3', 'lee-locked.pdf', ['lee'], { locked: true }),
    ]),
  ]),
  client('A2', 'A', 'Locked Co', { locked: true, added: { mia: 'edit', lee: 'view' } }, [
    folder('A2F', 'Board', {}, [
      file('minutes', 'minutes.pdf', ['tara']),
    ]),
    engagement('A2E1', 'Review', { added: { ben: 'view' } }, [
      file('review', 'review.pdf', ['tara', 'tara']),
    ]),
  ]),
  // Team B has a client of the same name.
  client('A3', 'A', 'Shared Name', { added: { mia: 'view' }, shares: [{ to: 'team B' }] }, [
    file('intro', 'intro.pdf', ['max']),
    engagement('A3E1', 'Kickoff', {}, [
      file('kickoff', 'kickoff.pdf', ['max']),
    ]),
  ]),

  // ---------------------------------------------------------------- team B
  client('B1', 'B', 'Shared Name', {}, [
    folder('B1F', 'Docs', {}, [
      file('bintro', 'b-intro.pdf', ['ben']),
    ]),
    engagement('B1E1', 'Rollout', { added: { nora: 'edit' }, shares: [{ to: 'team A', ends: 'later' }] }, [
      folder('B1EF', 'Plans', {}, [
        file('rollout', 'rollout.pdf', ['ben', 'abby']),
      ]),
    ]),
  ]),
  client('B2', 'B', 'Beta Works', { shares: [{ to: 'team A', ends: 'past' }] }, [
    engagement('B2E1', 'Build', { shares: [{ to: 'nora', ends: 'past' }] }, [
      folder('B2F1', 'Specs', { shares: [{ to: 'max', ends: 'later' }] }, [
        file('spec', 'spec.pdf', ['ben'], { shares: [{ to: 'mia' }] }),
        folder('B2F2', 'Old', {}, [
          file('oldspec', 'old-spec.pdf', ['ben']),
        ]),
      ]),
      file('notes', 'notes.pdf', ['abby']),
    ]),
  ]),

  // ---------------------------------------------------------------- team C, which nobody is in
  client('C1', 'C', 'Gamma Client', {}, [
    engagement('C1E1', 'Solo', {}, [
      file('solo', 'solo.pdf', ['gail']),
      // Team A is listed on the file alone, Can view.
      file('lentview', 'lent-view.pdf', ['gail'], { addedTeams: { A: 'view' } }),
    ]),
    // Restricted, with team B listed Can edit. Nora was listed too, until 2020.
    folder('C1F', 'Lent', { locked: true, addedTeams: { B: 'edit' }, ended: ['nora'] }, [
      file('lent', 'lent.pdf', ['gail']),
    ]),
  ]),
]

/** One client, engagement, folder or file of the world. A file's id is its family. */
export interface Item {
  key: string
  kind: Kind
  id: string
  name: string
  team: TeamKey
  /** The item it sits in; null for a client. */
  parent: string | null
  /** The client or engagement it belongs to (itself, for those). */
  record: 'client' | 'engagement'
  recordKey: string
  locked: boolean
  byAdmin: boolean
  added: Partial<Record<PersonKey, 'view' | 'edit'>>
  addedTeams: Partial<Record<TeamKey, 'view' | 'edit'>>
  ended: PersonKey[]
  shares: Share[]
  versions: (Version & { id: string })[]
}

// Every id the access seed makes starts with this, so its reset never touches other data.
const PREFIX = 'acce5500'
const KIND_CODE = { team: 1, person: 2, role: 3, client: 4, engagement: 5, folder: 6, file: 7, version: 8 }
const makeId = (kind: keyof typeof KIND_CODE, n: number, sub = 0) =>
  `${PREFIX}-000${KIND_CODE[kind]}-4000-8000-${String(n).padStart(8, '0')}${String(sub).padStart(4, '0')}`

/** An id in the same range for something outside the world of files: `code` is one hex digit from 9 (a group, a board, a card and so on). */
export const otherId = (code: string, n: number) => `${PREFIX}-000${code}-4000-8000-${String(n).padStart(12, '0')}`

export const ID_FROM = `${PREFIX}-0000-0000-0000-000000000000`
export const ID_TO = `${PREFIX}-ffff-ffff-ffff-ffffffffffff`

export const teamId = (key: TeamKey) => makeId('team', Object.keys(TEAMS).indexOf(key) + 1)
export const personId = (key: PersonKey) => makeId('person', PERSON_KEYS.indexOf(key) + 1)
export const roleId = (name: RoleName) => makeId('role', ROLES.indexOf(name) + 1)

function flatten(): Item[] {
  const items: Item[] = []
  const counts: Record<Kind, number> = { client: 0, engagement: 0, folder: 0, file: 0 }
  const walk = (node: Node, parent: Item | null) => {
    const n = ++counts[node.kind]
    const isRecord = node.kind === 'client' || node.kind === 'engagement'
    const item: Item = {
      key: node.key,
      kind: node.kind,
      id: makeId(node.kind, n),
      name: node.name,
      team: node.team ?? parent!.team,
      parent: parent?.key ?? null,
      record: isRecord ? (node.kind as 'client' | 'engagement') : parent!.record,
      recordKey: isRecord ? node.key : parent!.recordKey,
      locked: node.locked === true,
      byAdmin: node.byAdmin === true,
      added: node.added ?? {},
      addedTeams: node.addedTeams ?? {},
      ended: node.ended ?? [],
      shares: node.shares ?? [],
      versions: (node.versions ?? []).map((v, i) => ({ ...v, id: makeId('version', n, i + 1) })),
    }
    items.push(item)
    for (const child of node.children) walk(child, item)
  }
  for (const top of TREE) walk(top, null)
  return items
}

export const ITEMS = flatten()
const BY_KEY = new Map(ITEMS.map((item) => [item.key, item]))

export function item(key: string): Item {
  const found = BY_KEY.get(key)
  if (!found) throw new Error(`No item called ${key}`)
  return found
}

/** The item and everything above it, nearest first. */
export function pathUp(from: Item): Item[] {
  const path = [from]
  while (path[path.length - 1].parent) path.push(item(path[path.length - 1].parent!))
  return path
}

export const PLACES = ITEMS.filter((i) => i.kind !== 'file')
export const FILES = ITEMS.filter((i) => i.kind === 'file')
