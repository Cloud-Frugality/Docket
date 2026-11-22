import type { PlacedFolder, RegisterDocument } from '@/lib/api/documents'

// A zip is built in the browser's memory, so it has to stay a size that fits.
export const MAX_ZIP_FILES = 500
export const MAX_ZIP_BYTES = 1024 * 1024 * 1024

type ZipFile = Pick<RegisterDocument, 'id' | 'record' | 'recordName' | 'clientName' | 'folderId' | 'fileName'>

// Characters a file system won't take in a name.
const clean = (name: string) => name.replace(/[\\/:*?"<>|]/g, '_').trim() || '_'

/**
 * Where each file sits inside the zip: client, then engagement or the
 * client's own documents, then its folders, the way the tree has them.
 * `strip` drops that many leading levels, so a zip of one engagement doesn't
 * open on a folder for its client; `flat` puts every file at the top. Two
 * files that would land on the same path are told apart with a number.
 */
export function zipPaths(
  files: readonly ZipFile[],
  folders: readonly Pick<PlacedFolder, 'id' | 'parentId' | 'name'>[],
  options: { ownFilesLabel: string; strip?: number; flat?: boolean },
): { id: string; path: string }[] {
  const byId = new Map(folders.map((f) => [f.id, f]))
  const taken = new Set<string>()
  return files.map((file) => {
    const trail: string[] = []
    // The cap stops a bad loop of parents.
    for (let at = file.folderId, steps = 0; at && steps < 50; steps++) {
      const folder = byId.get(at)
      if (!folder) break
      trail.unshift(folder.name)
      at = folder.parentId
    }
    const above = options.flat
      ? []
      : [file.clientName, file.record === 'client' ? options.ownFilesLabel : file.recordName, ...trail].slice(options.strip ?? 0)
    const dir = above.map(clean).join('/')
    const name = clean(file.fileName)
    const dot = name.lastIndexOf('.')
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
    let path = dir ? `${dir}/${name}` : name
    for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${dir ? `${dir}/` : ''}${stem} (${n})${ext}`
    taken.add(path.toLowerCase())
    return { id: file.id, path }
  })
}

/** The folder named and every folder inside it. */
export function foldersUnder(folders: readonly Pick<PlacedFolder, 'id' | 'parentId'>[], rootId: string): Set<string> {
  const within = new Set([rootId])
  // Each pass takes in the next level down; it stops when a pass adds nothing.
  for (let grew = true; grew; ) {
    grew = false
    for (const folder of folders) {
      if (folder.parentId && within.has(folder.parentId) && !within.has(folder.id)) {
        within.add(folder.id)
        grew = true
      }
    }
  }
  return within
}

/** Why these files can't go in one zip, or null when they can. */
export function zipRefusal(files: readonly { sizeBytes: number }[]): string | null {
  if (files.length === 0) return 'There are no files here to download.'
  if (files.length > MAX_ZIP_FILES) return `A zip holds up to ${MAX_ZIP_FILES} files, and this is ${files.length}. Download a smaller part at a time.`
  if (files.reduce((sum, f) => sum + f.sizeBytes, 0) > MAX_ZIP_BYTES) return 'These files are over 1GB together. Download a smaller part at a time.'
  return null
}
