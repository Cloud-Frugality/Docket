import { describe, expect, it } from 'vitest'
import { fileFormat, fileSize } from '@/lib/file-format'
import { withPendingRule } from '@/lib/pending-rules'

describe('withPendingRule', () => {
  const rules = [{ categoryId: 'contract', groupId: 'legal' }]

  it('adds a rule for a category that has none', () => {
    expect(withPendingRule(rules, 'invoice', 'finance')).toEqual([...rules, { categoryId: 'invoice', groupId: 'finance' }])
  })

  it('replaces the rule a category already has, so it never has two', () => {
    expect(withPendingRule(rules, 'contract', 'finance')).toEqual([{ categoryId: 'contract', groupId: 'finance' }])
  })

  it('removes the rule when no group is named', () => {
    expect(withPendingRule(rules, 'contract', null)).toEqual([])
  })

  it('leaves the list it was given alone', () => {
    withPendingRule(rules, 'contract', null)
    expect(rules).toHaveLength(1)
  })
})

describe('fileFormat and fileSize', () => {
  it('names the kind of file a content type is', () => {
    expect(fileFormat('application/pdf')).toBe('PDF')
    expect(fileFormat('application/msword')).toBe('Word')
    expect(fileFormat('application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('Word')
    expect(fileFormat('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe('Excel')
    expect(fileFormat('application/vnd.ms-visio.drawing')).toBe('Visio')
    expect(fileFormat('application/vnd.jgraph.mxfile')).toBe('Draw.io')
    expect(fileFormat('message/rfc822')).toBe('Email')
    expect(fileFormat('text/plain')).toBe('Text and CSV')
  })

  it('calls anything it does not know a plain file', () => {
    expect(fileFormat('application/zip')).toBe('File')
    expect(fileFormat('')).toBe('File')
  })

  it('never shows a file as 0 KB, and switches to MB at one', () => {
    expect(fileSize(10)).toBe('1 KB')
    expect(fileSize(2048)).toBe('2 KB')
    expect(fileSize(1024 * 1024 * 1.5)).toBe('1.5 MB')
  })
})
