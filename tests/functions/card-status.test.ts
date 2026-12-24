import { describe, expect, it } from 'vitest'
import { stageFacts, statusAfterMove, statusMovedText } from '../../supabase/functions/_shared/card-status.ts'

const first = { done: false, first: true }
const middle = { done: false, first: false }
const done = { done: true, first: false }

describe('statusAfterMove', () => {
  it('makes a card that reaches Done completed, whatever it was but blocked', () => {
    expect(statusAfterMove('in_progress', middle, done)).toBe('completed')
    expect(statusAfterMove('not_started', first, done)).toBe('completed')
    expect(statusAfterMove('completed', middle, done)).toBe('completed')
  })

  it('puts a completed card that leaves Done back to in progress', () => {
    expect(statusAfterMove('completed', done, middle)).toBe('in_progress')
    expect(statusAfterMove('completed', done, first)).toBe('in_progress')
    // Only a completed one: anything else leaves Done as it was.
    expect(statusAfterMove('not_started', done, middle)).toBe('not_started')
  })

  it('starts a not started card that leaves the first stage for a later one', () => {
    expect(statusAfterMove('not_started', first, middle)).toBe('in_progress')
    // Another board's first stage, from this one's first: nobody has started it.
    expect(statusAfterMove('not_started', first, first)).toBe('not_started')
    expect(statusAfterMove('not_started', middle, middle)).toBe('not_started')
  })

  it('leaves blocked alone, and anything else a move has no rule for', () => {
    expect(statusAfterMove('blocked', middle, done)).toBe('blocked')
    expect(statusAfterMove('blocked', done, middle)).toBe('blocked')
    expect(statusAfterMove('blocked', first, middle)).toBe('blocked')
    expect(statusAfterMove('in_progress', first, middle)).toBe('in_progress')
    expect(statusAfterMove('completed', first, middle)).toBe('completed')
  })

  it('changes nothing for a stage it knows nothing of', () => {
    expect(statusAfterMove('in_progress', null, done)).toBe('in_progress')
    expect(statusAfterMove('completed', done, null)).toBe('completed')
  })
})

describe('stageFacts', () => {
  const a = '00000000-0000-4000-8000-00000000000a'
  const b = '00000000-0000-4000-8000-00000000000b'
  const c = '00000000-0000-4000-8000-00000000000c'
  const d = '00000000-0000-4000-8000-00000000000d'

  it('finds each board its first stage, by the lowest place, then the lowest id, as the database orders them', () => {
    const facts = stageFacts([
      { id: c, board_id: 'one', pos: 2, done: true },
      { id: b, board_id: 'one', pos: 0, done: false },
      { id: a, board_id: 'one', pos: 1, done: false },
      { id: d, board_id: 'two', pos: 5, done: false },
    ])
    expect(facts.get(b)).toEqual({ done: false, first: true })
    expect(facts.get(a)).toEqual({ done: false, first: false })
    expect(facts.get(c)).toEqual({ done: true, first: false })
    expect(facts.get(d)).toEqual({ done: false, first: true })
    expect(stageFacts([{ id: b, board_id: 'one', pos: 0, done: false }, { id: a, board_id: 'one', pos: 0, done: false }]).get(a)?.first).toBe(true)
  })
})

describe('statusMovedText', () => {
  it('says a status the move changed, and nothing when it stayed', () => {
    expect(statusMovedText('in_progress', 'completed')).toBe('; status completed (was in_progress)')
    expect(statusMovedText('blocked', 'blocked')).toBe('')
  })
})
