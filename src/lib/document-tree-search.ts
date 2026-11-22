import type { Place } from '@/components/documents/document-tree'
import type { PlacedFolder } from '@/lib/api/documents'

/** One place the tree's search found. */
export interface TreeMatch {
  kind: 'client' | 'engagement' | 'folder'
  name: string
  /** What it sits inside, outermost first; empty for a client. */
  where: string
  place: Place
}

const MAX_MATCHES = 50

/**
 * The clients, engagements and folders whose name holds what was typed, each
 * with the place to go to. A folder on a client or engagement the person
 * can't see is left out, since there would be no way to show where it is.
 */
export function searchTree(
  query: string,
  clients: readonly { id: string; name: string }[],
  engagements: readonly { id: string; engagementName: string; clientId: string }[],
  folders: readonly PlacedFolder[],
  /** What a client's own files are called in the tree. */
  ownFilesLabel: string,
): TreeMatch[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const hit = (name: string) => name.toLowerCase().includes(q)
  const clientById = new Map(clients.map((c) => [c.id, c]))
  const engagementById = new Map(engagements.map((e) => [e.id, e]))
  const folderById = new Map(folders.map((f) => [f.id, f]))
  const matches: TreeMatch[] = []

  for (const client of clients) {
    if (hit(client.name)) matches.push({ kind: 'client', name: client.name, where: '', place: { client } })
  }
  for (const e of engagements) {
    const client = clientById.get(e.clientId)
    if (!client || !hit(e.engagementName)) continue
    matches.push({
      kind: 'engagement',
      name: e.engagementName,
      where: client.name,
      place: { client, record: { kind: 'engagement', id: e.id, name: e.engagementName } },
    })
  }
  for (const folder of folders) {
    if (!hit(folder.name)) continue
    const engagement = folder.record === 'engagement' ? engagementById.get(folder.recordId) : undefined
    const client = clientById.get(engagement ? engagement.clientId : folder.recordId)
    if (!client || (folder.record === 'engagement' && !engagement)) continue
    // The folders it sits inside, outermost first. The cap stops a bad loop of parents.
    const trail: { id: string; name: string }[] = []
    for (let up = folder.parentId, steps = 0; up && steps < 50; steps++) {
      const parent = folderById.get(up)
      if (!parent) break
      trail.unshift({ id: parent.id, name: parent.name })
      up = parent.parentId
    }
    const recordName = engagement ? engagement.engagementName : client.name
    matches.push({
      kind: 'folder',
      name: folder.name,
      where: [client.name, engagement ? engagement.engagementName : ownFilesLabel, ...trail.map((t) => t.name)].join(' / '),
      place: { client, record: { kind: folder.record, id: folder.recordId, name: recordName }, folder: { id: folder.id, name: folder.name, trail } },
    })
  }
  return matches.sort((a, b) => a.name.localeCompare(b.name) || a.where.localeCompare(b.where)).slice(0, MAX_MATCHES)
}
