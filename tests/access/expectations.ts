// Who may see and change what, written from the rules in docs/teams-and-locks.md
// and CLAUDE.md, not from what the database answers. One row an item of the
// world (world.ts), one column a person:
//
//   E  sees it and may change it (before their access role caps that)
//   V  sees it, view only
//   -  no sign of it
//
// A file someone sees is also in their document list, unless every version of
// it is in the recycle bin.
//
// The rules, in short. You see an item if you are a global admin or an admin
// of its team, uploaded it (a file: whoever uploaded its first version), are
// added to it, or see the item above it and it is not locked; a team's members
// see its top level. A share is like being added, but view only and never past
// a lock, and it ends when it runs out. You may change what your team membership
// or a Can edit shows you; a locked file only its admins, the people added with
// Can edit and its uploader. At Documents Own (Owen) the files are narrowed to
// the ones you uploaded and what you are added to or shared.
//
// Dan is disabled and has his own tests: he should get nothing at all.

import type { PersonKey } from './world.ts'

export const COLUMNS: PersonKey[] = ['gail', 'tara', 'mia', 'max', 'abby', 'ben', 'nora', 'lee', 'owen']

//                     gail tara mia  max  abby ben  nora lee  owen
export const EXPECTED: Record<string, string> = {
  // Acme, team A, not locked. Shared with Nora, who is in no team.
  A1:                 'E    E    E    E    E    -    V    -    E',
  F1:                 'E    E    E    E    E    -    V    -    E',
  F2:                 'E    E    E    E    E    -    V    -    E',
  F3:                 'E    E    E    E    E    -    V    -    E',
  msa:                'E    E    E    E    E    -    V    -    E', // Owen is added to F1, so it is in his reach
  // A locked folder, Abby added Can edit. The shares to Ben (folder and file) and Nora's on the client stop at the lock.
  FL:                 'E    E    -    -    E    -    -    -    -',
  note:               'E    E    -    -    E    -    -    -    -',
  FLi:                'E    E    -    -    E    -    -    -    -',
  inner:              'E    E    -    V    E    -    -    -    -', // Max uploaded it: he sees it, and changes follow the folder
  profile:            'E    E    E    V    E    -    V    -    -', // Max is added Can view to the file itself
  old:                'E    E    E    E    E    -    V    -    -', // in the bin
  // A locked file. Mia uploaded its first version, Max its second; Abby is added Can view.
  salary:             'E    E    E    -    V    -    -    -    -',
  E1:                 'E    E    E    E    E    -    V    -    E',
  EF1:                'E    E    E    E    E    -    V    -    E',
  binned:             'E    E    E    E    E    -    V    -    -', // in the bin
  EF2:                'E    E    E    E    E    -    V    -    E',
  plan:               'E    E    E    E    E    -    V    -    -',
  EF3:                'E    E    E    E    E    -    V    -    E',
  board:              'E    E    E    E    -    -    -    -    -', // locked by an admin; Max uploaded it, Mia is added Can edit
  scope:              'E    E    E    E    E    E    V    -    -', // Ben is added Can edit to the file alone
  owens:              'E    E    E    E    E    -    V    -    E',
  half:               'E    E    E    E    E    -    V    -    -',
  // A locked engagement in an unlocked client. Max is added Can view; Ben Can edit on one folder inside.
  E2:                 'E    E    -    V    -    -    -    -    -',
  E2F1:               'E    E    -    V    -    E    -    -    -',
  E2F2:               'E    E    -    V    -    E    -    -    -',
  bid:                'E    E    -    V    -    E    -    -    -',
  terms:              'E    E    -    V    -    -    -    -    -', // the share to Lee is inside a lock
  // Lee's uploads, from before he left team A.
  E3:                 'E    E    E    E    E    -    V    -    E',
  lee1:               'E    E    E    E    E    -    V    V    -',
  lee2:               'E    E    E    E    E    -    V    V    -', // Mia uploaded its second version
  lee3:               'E    E    -    -    -    -    -    E    -', // locked: only its uploader and the admins
  // A locked client. Mia is added Can edit and Lee Can view; Ben Can view on the engagement inside.
  A2:                 'E    E    E    -    -    -    -    V    -',
  A2F:                'E    E    E    -    -    -    -    V    -',
  minutes:            'E    E    E    -    -    -    -    V    -',
  A2E1:               'E    E    E    -    -    V    -    V    -',
  review:             'E    E    E    -    -    V    -    V    -',
  // Shared with team B. Mia is added Can view, and is a member anyway.
  A3:                 'E    E    E    E    E    V    -    -    E',
  intro:              'E    E    E    E    E    V    -    -    -',
  A3E1:               'E    E    E    E    E    V    -    -    E',
  kickoff:            'E    E    E    E    E    V    -    -    -',
  // Team B's client of the same name.
  B1:                 'E    -    -    -    E    E    -    -    -',
  B1F:                'E    -    -    -    E    E    -    -    -',
  bintro:             'E    -    -    -    E    E    -    -    -',
  // Shared with team A until 2099; Nora is added Can edit.
  B1E1:               'E    V    V    V    E    E    E    -    V',
  B1EF:               'E    V    V    V    E    E    E    -    V',
  rollout:            'E    V    V    V    E    E    E    -    V',
  // The shares of this client (team A) and of its engagement (Nora) have run out.
  B2:                 'E    -    -    -    E    E    -    -    -',
  B2E1:               'E    -    -    -    E    E    -    -    -',
  B2F1:               'E    -    -    V    E    E    -    -    -', // shared with Max until 2099
  spec:               'E    -    V    V    E    E    -    -    -', // shared with Mia
  B2F2:               'E    -    -    V    E    E    -    -    -',
  oldspec:            'E    -    -    V    E    E    -    -    -',
  notes:              'E    -    -    -    E    E    -    -    -',
  // Team C has no members.
  C1:                 'E    -    -    -    -    -    -    -    -',
  C1E1:               'E    -    -    -    -    -    -    -    -',
  solo:               'E    -    -    -    -    -    -    -    -',
}

export interface Expected {
  sees: boolean
  canEdit: boolean
}

export function expected(itemKey: string, who: PersonKey): Expected {
  const code = EXPECTED[itemKey].trim().split(/\s+/)[COLUMNS.indexOf(who)]
  if (code !== 'E' && code !== 'V' && code !== '-') throw new Error(`Bad row for ${itemKey}`)
  return { sees: code !== '-', canEdit: code === 'E' }
}

// Where the rules and the SQL disagree today. Each stays a test, run with
// it.fails, so it goes red the day the SQL is put right.
// All three come from one line of register_for: `r.uploaded_by = p_user` is asked of
// each version, so an uploader gets the versions they uploaded and no others.
export const DISAGREEMENTS: { who: PersonKey; item: string; why: string }[] = [
  { who: 'mia', item: 'salary', why: 'she uploaded this locked file, but is given only her v1, so it drops out of her list once Max adds v2' },
  { who: 'max', item: 'salary', why: 'he is not added to this locked file and did not start it, yet is given the v2 he uploaded' },
  { who: 'lee', item: 'lee2', why: 'he uploaded this file, but is given only his v1, so it drops out of his list once Mia adds v2' },
]
