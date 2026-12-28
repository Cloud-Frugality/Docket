import { describe, expect, it } from 'vitest'
import {
  GONE_PLACE, legacyNamesIn, placeRef, placeRefsIn, placeSight, shownDetail, UNSEEN_PLACE, type PlaceSight,
} from '../../supabase/functions/_shared/place-refs.ts'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const OPEN = id(1)
const LOCKED = id(2)
const CLIENT = id(3)

const sight = (seen: Record<string, string>, seenNames: string[] = [], all = false): PlaceSight =>
  ({ all, seen: new Map(Object.entries(seen)), seenNames: new Set(seenNames) })

describe('a place a history line names', () => {
  it('is kept by its id, never its name', () => {
    const detail = `To ${placeRef('engagement', OPEN)}, ${placeRef('folder', LOCKED)}`
    expect(detail).not.toContain('Redundancy')
    expect(placeRefsIn(detail)).toEqual([{ kind: 'engagement', id: OPEN }, { kind: 'folder', id: LOCKED }])
  })

  it("is named only to a reader who sees it, and is a place they can't see otherwise", () => {
    const detail = `To ${placeRef('engagement', OPEN)}, ${placeRef('folder', LOCKED)}`
    expect(shownDetail('copied', detail, sight({ [`engagement:${OPEN}`]: 'Tax 2026', [`folder:${LOCKED}`]: 'Redundancy - J. Smith' })))
      .toBe('To "Tax 2026", "Redundancy - J. Smith"')
    expect(shownDetail('copied', detail, sight({ [`engagement:${OPEN}`]: 'Tax 2026' }))).toBe(`To "Tax 2026", ${UNSEEN_PLACE}`)
  })

  it('says one place they can\'t see once, however many it hides', () => {
    const detail = `To ${placeRef('engagement', LOCKED)}, ${placeRef('folder', OPEN)}`
    expect(shownDetail('copied', detail, sight({}))).toBe(`To ${UNSEEN_PLACE}`)
  })

  it('tells an auditor every name, and that a place has gone', () => {
    const detail = `From ${placeRef('client', CLIENT)} to ${placeRef('engagement', LOCKED)}. Approval starts again.`
    expect(shownDetail('moved', detail, sight({ [`engagement:${LOCKED}`]: 'Project Falcon' }, [], true)))
      .toBe(`From ${GONE_PLACE} to "Project Falcon". Approval starts again.`)
  })

  it('leaves a line that names no place alone', () => {
    expect(shownDetail('moved', 'Out of its folder', sight({}))).toBe('Out of its folder')
    expect(shownDetail('renamed', 'From "Secret.docx"', sight({}))).toBe('From "Secret.docx"')
    expect(shownDetail('moved', null, sight({}))).toBeNull()
  })
})

describe('an older line, which named places in quotation marks', () => {
  it('names only the places the reader sees a place by', () => {
    const detail = 'From "Project Falcon" to "Tax 2026", "Letters". Approval starts again.'
    expect(legacyNamesIn('moved', detail)).toEqual(['Project Falcon', 'Tax 2026', 'Letters'])
    expect(shownDetail('moved', detail, sight({}, ['Tax 2026', 'Letters'])))
      .toBe(`From ${UNSEEN_PLACE} to "Tax 2026", "Letters". Approval starts again.`)
    expect(shownDetail('copied', 'To "Redundancy - J. Smith"', sight({}))).toBe(`To ${UNSEEN_PLACE}`)
    expect(shownDetail('removed', 'With the folder "Disciplinary - A. Brown"', sight({}))).toBe(`With the folder ${UNSEEN_PLACE}`)
  })

  it('is told whole to an auditor', () => {
    expect(shownDetail('copied', 'To "Redundancy - J. Smith"', sight({}, [], true))).toBe('To "Redundancy - J. Smith"')
  })

  it('says nothing of where when a name holds a quotation mark', () => {
    expect(shownDetail('copied', 'To "The "Falcon" deal', sight({}))).toBeNull()
  })

  it('is only a copy, a move or a folder taking its files with it', () => {
    expect(legacyNamesIn('renamed', 'From "a.docx"')).toEqual([])
    expect(legacyNamesIn('removed', 'Reason: "duplicate"')).toEqual([])
    expect(legacyNamesIn('removed', 'With its folder, which was deleted')).toEqual([])
  })
})

describe('placeSight', () => {
  // A stand-in for the service client: each table or *_for read answers with the rows given, filtered by `in`.
  const client = (rows: Record<string, { id: string; name: string }[]>, asked: string[]) => {
    const query = (source: string) => {
      let filter: [string, string[]] | null = null
      const q = {
        select: () => q,
        in: (column: string, values: string[]) => { filter = [column, values]; return q },
        order: () => q,
        range: () => q,
        then: (resolve: (r: unknown) => void) => {
          asked.push(source)
          const all = rows[source] ?? []
          const data = filter ? all.filter((r) => filter![1].includes(String((r as Record<string, string>)[filter![0]]))) : all
          resolve({ data, error: null })
        },
      }
      return q
    }
    return { from: (table: string) => query(table), rpc: (fn: string) => query(fn) }
  }

  it("reads a reader's places through what they see, and an auditor's from the tables", async () => {
    const rows = {
      folders_for: [{ id: OPEN, name: 'Letters' }],
      document_folders: [{ id: OPEN, name: 'Letters' }, { id: LOCKED, name: 'Redundancy - J. Smith' }],
    }
    const lines = [{ action: 'copied', detail: `To ${placeRef('folder', OPEN)}, ${placeRef('folder', LOCKED)}` }]
    const asked: string[] = []
    // deno-lint-ignore no-explicit-any
    const mine = await placeSight(client(rows, asked) as any, { callerId: id(9), all: false }, lines)
    expect(shownDetail('copied', lines[0].detail, mine)).toBe(`To "Letters", ${UNSEEN_PLACE}`)
    expect(asked).toEqual(['folders_for'])
    // deno-lint-ignore no-explicit-any
    const auditor = await placeSight(client(rows, []) as any, { callerId: id(9), all: true }, lines)
    expect(shownDetail('copied', lines[0].detail, auditor)).toBe('To "Letters", "Redundancy - J. Smith"')
  })
})
