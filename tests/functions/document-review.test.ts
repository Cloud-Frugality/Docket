import { describe, expect, it } from 'vitest'
import {
  buildRevisionPrompt,
  canDecideUnlock,
  canEditByHand,
  canEditWithAi,
  cleanProposal,
  draftEditError,
  mergedInstruction,
  missingPlaceholders,
  planRevisions,
  requestOutcomes,
  REVISION_REQUEST_STATUSES as SERVER_REQUEST_STATUSES,
  REVISION_STATUSES as SERVER_REVISION_STATUSES,
  runLimited,
  type ReviewSection,
} from '../../supabase/functions/_shared/document-review.ts'
import * as client from '../../src/lib/document-review'
import { APPROVAL_DECISIONS, APPROVAL_STEPS, MAX_APPROVAL_COMMENT, REVISION_REQUEST_STATUSES, REVISION_STATUSES } from '../../src/lib/constants'
import * as approval from '../../supabase/functions/_shared/document-approval.ts'

const section = (id: string, edit_mode: string, extra: Partial<ReviewSection> = {}): ReviewSection => ({
  id,
  title: id.toUpperCase(),
  current_text: `${id} text`,
  edit_mode,
  is_included: true,
  unlocked_by: null,
  ...extra,
})

const request = (id: string, section_id: string | null, at: string) => ({ id, section_id, instruction: `do ${id}`, created_at: at })

describe('who may change a section', () => {
  it('lets people type into open and unlocked sections only', () => {
    expect(canEditByHand(section('a', 'open'))).toBe(true)
    expect(canEditByHand(section('a', 'ai_only'))).toBe(false)
    expect(canEditByHand(section('a', 'locked'))).toBe(false)
    expect(canEditByHand(section('a', 'locked', { unlocked_by: 'admin' }))).toBe(true)
    expect(canEditByHand(section('a', 'removable'))).toBe(false)
  })

  it('lets the AI change open, AI-only and unlocked sections that are in the document', () => {
    expect(canEditWithAi(section('a', 'ai_only'))).toBe(true)
    expect(canEditWithAi(section('a', 'locked'))).toBe(false)
    expect(canEditWithAi(section('a', 'removable'))).toBe(false)
    expect(canEditWithAi(section('a', 'open', { is_included: false }))).toBe(false)
  })

  it('leaves drafts to their author and team admins, and unlocking to team admins', () => {
    const member = { globalAdmin: false, teamIds: ['t1'], adminTeamIds: [] as string[] }
    const doc = { team_id: 't1', created_by: 'author', status: 'draft' }
    expect(draftEditError(member, 'author', doc)).toBeNull()
    expect(draftEditError(member, 'other', doc)).toMatch(/author or a team admin/)
    expect(draftEditError({ ...member, adminTeamIds: ['t1'] }, 'other', doc)).toBeNull()
    expect(draftEditError(member, 'author', { ...doc, status: 'in_review' })).toMatch(/Only a draft/)
    expect(canDecideUnlock(member, 't1')).toBe(false)
    expect(canDecideUnlock({ ...member, adminTeamIds: ['t1'] }, 't1')).toBe(true)
  })
})

describe('planRevisions', () => {
  const sections = [section('a', 'open'), section('b', 'locked'), section('c', 'ai_only'), section('d', 'removable')]

  it('sends a whole-document instruction to every section the AI may change', () => {
    const { jobs, unusable } = planRevisions(sections, [request('w', null, '1')])
    expect(jobs.map((j) => j.sectionId)).toEqual(['a', 'c'])
    expect(unusable).toEqual([])
  })

  it('merges several instructions on one section into one call, oldest first', () => {
    const { jobs } = planRevisions(sections, [request('r2', 'a', '2'), request('w', null, '3'), request('r1', 'a', '1')])
    expect(jobs).toEqual([
      { sectionId: 'a', requestIds: ['r1', 'r2', 'w'], instructions: ['do r1', 'do r2', 'do w'] },
      { sectionId: 'c', requestIds: ['w'], instructions: ['do w'] },
    ])
    expect(mergedInstruction(jobs[0].instructions)).toBe('1. do r1\n2. do r2\n3. do w')
    expect(mergedInstruction(['only'])).toBe('only')
  })

  it('refuses instructions aimed where the AI may not go', () => {
    const { jobs, unusable } = planRevisions(sections, [request('x', 'b', '1')])
    expect(jobs).toEqual([])
    expect(unusable).toEqual([{ id: 'x', error: "That section can't be changed by the AI." }])
    expect(planRevisions([section('b', 'locked')], [request('w', null, '1')]).unusable[0].error).toMatch(/No section/)
  })
})

describe('requestOutcomes', () => {
  const jobs = [
    { sectionId: 'a', requestIds: ['w', 'r'], instructions: [] },
    { sectionId: 'c', requestIds: ['w'], instructions: [] },
  ]
  const titles = new Map([['a', 'Scope'], ['c', 'Fees']])

  it('fails an instruction only when nothing came of it, and notes the rest', () => {
    const out = requestOutcomes(jobs, [{ kind: 'failed', error: 'busy' }, { kind: 'proposed' }], titles)
    expect(out.get('w')).toEqual({ status: 'processed', error: 'Scope: busy' })
    expect(out.get('r')).toEqual({ status: 'failed', error: 'Scope: busy' })
  })

  it('says when no change was needed', () => {
    const out = requestOutcomes(jobs, [{ kind: 'unchanged' }, { kind: 'unchanged' }], titles)
    expect(out.get('w')).toEqual({ status: 'processed', error: 'No change was needed in Scope, Fees.' })
  })
})

describe('the prompt and the reply', () => {
  it('puts the section, its neighbours as context and the instructions in the request', () => {
    const { system, user } = buildRevisionPrompt({
      title: 'Fees "and" Rates',
      text: 'We charge {rates}.',
      instruction: 'Be formal.',
      fields: ['Fee {fee}: R 100.00'],
      before: { title: 'Scope', text: 'We do things.' },
      after: null,
      category: 'Statement of Work',
      engagementType: '',
      orgContext: '',
    })
    expect(system).toMatch(/only the full replacement text/)
    expect(system).toMatch(/\{placeholder\}/)
    expect(user).toContain(`<section title="Fees 'and' Rates">\nWe charge {rates}.\n</section>`)
    expect(user).toContain('<previous_section title="Scope" context_only="true">')
    expect(user).not.toContain('next_section')
    expect(user).not.toContain('<firm>')
    expect(user).toContain('engagement_type="None"')
    expect(user).toContain('<instructions>\nBe formal.\n</instructions>')
  })

  it('strips a code fence around the reply', () => {
    expect(cleanProposal('```markdown\nHello **there**\n```')).toBe('Hello **there**')
    expect(cleanProposal('  Plain text  ')).toBe('Plain text')
    expect(cleanProposal('Has ``` inside')).toBe('Has ``` inside')
  })

  it('notices a dropped placeholder', () => {
    expect(missingPlaceholders('Fees: {rates} and {rates}. {team}', 'Fees: {team}')).toEqual(['rates'])
    expect(missingPlaceholders('{rates}', 'Now {rates} here')).toEqual([])
  })
})

describe('runLimited', () => {
  it('keeps the order and never runs more than the limit at once', async () => {
    let running = 0
    let peak = 0
    const out = await runLimited([30, 10, 20, 5, 15], 2, async (ms) => {
      running += 1
      peak = Math.max(peak, running)
      await new Promise((r) => setTimeout(r, ms))
      running -= 1
      return ms * 2
    })
    expect(out).toEqual([60, 20, 40, 10, 30])
    expect(peak).toBe(2)
  })
})

describe('the app agrees with the server', () => {
  it('on the statuses', () => {
    expect([...REVISION_REQUEST_STATUSES]).toEqual([...SERVER_REQUEST_STATUSES])
    expect([...APPROVAL_STEPS]).toEqual([...approval.APPROVAL_STEPS])
    expect([...APPROVAL_DECISIONS]).toEqual([...approval.APPROVAL_DECISIONS])
    expect(MAX_APPROVAL_COMMENT).toBe(approval.MAX_APPROVAL_COMMENT)
    expect([...REVISION_STATUSES]).toEqual([...SERVER_REVISION_STATUSES])
  })

  it('on which sections a person and the AI may change', () => {
    for (const editMode of ['open', 'ai_only', 'locked', 'removable'] as const) {
      for (const unlocked of [false, true]) {
        for (const included of [false, true]) {
          const server = section('s', editMode, { unlocked_by: unlocked ? 'admin' : null, is_included: included })
          const app = { editMode, unlockedByDisplayName: unlocked ? 'Admin' : null, isIncluded: included }
          expect(client.canEditByHand(app)).toBe(canEditByHand(server))
          expect(client.canEditWithAi(app)).toBe(canEditWithAi(server))
        }
      }
    }
  })
})
