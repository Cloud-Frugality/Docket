import { describe, expect, it } from 'vitest'
import { searchTree } from '../../src/lib/document-tree-search'

const CLIENTS = [
  { id: 'acme', name: 'Acme' },
  { id: 'birch', name: 'Birch Holdings' },
]
const ENGAGEMENTS = [
  { id: 'audit', engagementName: 'Audit 2026', clientId: 'acme' },
  { id: 'hidden', engagementName: 'Audit Hidden', clientId: 'gone' },
]
const folder = (id: string, name: string, parentId: string | null, record: 'client' | 'engagement', recordId: string) => ({
  id,
  name,
  parentId,
  restricted: false,
  record,
  recordId,
})
const FOLDERS = [
  folder('contracts', 'Contracts', null, 'engagement', 'audit'),
  folder('signed', 'Signed Contracts', 'contracts', 'engagement', 'audit'),
  folder('kyc', 'KYC', null, 'client', 'birch'),
  folder('lost', 'Contracts', null, 'engagement', 'hidden'),
]

const search = (q: string) => searchTree(q, CLIENTS, ENGAGEMENTS, FOLDERS, 'Client Documents')

describe('searchTree', () => {
  it('finds nothing for an empty search', () => {
    expect(search('  ')).toEqual([])
  })

  it('finds a client by part of its name, whatever the case', () => {
    expect(search('birch').map((m) => [m.kind, m.name])).toEqual([['client', 'Birch Holdings']])
  })

  it('finds an engagement and says whose it is', () => {
    const [match] = search('audit')
    expect(match).toMatchObject({ kind: 'engagement', name: 'Audit 2026', where: 'Acme' })
    expect(match.place).toEqual({ client: CLIENTS[0], record: { kind: 'engagement', id: 'audit', name: 'Audit 2026' } })
  })

  it('leaves out an engagement whose client is not on the list', () => {
    expect(search('hidden')).toEqual([])
  })

  it('finds a folder with the folders it sits inside', () => {
    const match = search('signed')[0]
    expect(match.where).toBe('Acme / Audit 2026 / Contracts')
    expect(match.place.folder).toEqual({ id: 'signed', name: 'Signed Contracts', trail: [{ id: 'contracts', name: 'Contracts' }] })
  })

  it("puts a client's own folder under its documents", () => {
    const match = search('kyc')[0]
    expect(match.where).toBe('Birch Holdings / Client Documents')
    expect(match.place.record).toEqual({ kind: 'client', id: 'birch', name: 'Birch Holdings' })
  })

  it('leaves out a folder on a record the person cannot see', () => {
    expect(search('contracts').map((m) => m.place.folder?.id)).toEqual(['contracts', 'signed'])
  })
})
