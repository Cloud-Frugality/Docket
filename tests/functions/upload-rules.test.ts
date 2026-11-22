import { describe, expect, it } from 'vitest'
import * as server from '../../supabase/functions/_shared/upload-rules.ts'
import * as client from '../../src/lib/upload-rules'

describe('parseUploadRules', () => {
  it('takes known kinds and a size inside the ceiling', () => {
    expect(server.parseUploadRules(['excel', 'pdf'], 30)).toEqual({ ok: true, rules: { types: ['pdf', 'excel'], maxMb: 30 } })
    expect(server.parseUploadRules(['pdf'], server.UPLOAD_MAX_MB_CEILING).ok).toBe(true)
  })

  it('keeps each kind once', () => {
    expect(server.parseUploadRules(['pdf', 'pdf'], 20)).toMatchObject({ rules: { types: ['pdf'] } })
  })

  it('refuses a size over the ceiling, under 1MB, or not whole', () => {
    expect(server.parseUploadRules(['pdf'], server.UPLOAD_MAX_MB_CEILING + 1).ok).toBe(false)
    expect(server.parseUploadRules(['pdf'], 0).ok).toBe(false)
    expect(server.parseUploadRules(['pdf'], 2.5).ok).toBe(false)
    expect(server.parseUploadRules(['pdf'], 'lots').ok).toBe(false)
  })

  it('refuses no kinds, an unknown kind, or something that is not a list', () => {
    expect(server.parseUploadRules([], 20).ok).toBe(false)
    expect(server.parseUploadRules(['pdf', 'exe'], 20)).toMatchObject({ ok: false, error: expect.stringContaining('exe') })
    expect(server.parseUploadRules('pdf', 20).ok).toBe(false)
  })
})

describe('storedUploadRules', () => {
  it('reads what is stored', () => {
    expect(server.storedUploadRules(['pdf', 'image'], 10)).toEqual({ types: ['pdf', 'image'], maxMb: 10 })
  })

  it('falls back to the defaults for anything unreadable', () => {
    expect(server.storedUploadRules(null, null)).toEqual(server.DEFAULT_UPLOAD_RULES)
    expect(server.storedUploadRules(['nonsense'], 9999)).toEqual(server.DEFAULT_UPLOAD_RULES)
  })
})

describe('what the kinds let in', () => {
  it('lists the content types of the kinds picked, each once, and nothing that runs', () => {
    expect(server.uploadMimeTypes(['pdf', 'text'])).toEqual(['application/pdf', 'text/plain', 'text/csv'])
    // .jpg and .jpeg, .tif and .tiff share a type, listed once.
    expect(server.uploadMimeTypes(['image'])).toEqual(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/tiff'])
    const everything = server.uploadMimeTypes(server.UPLOAD_FILE_TYPES.map((t) => t.key))
    for (const risky of ['application/x-msdownload', 'application/zip', 'text/html', 'application/javascript', 'image/svg+xml']) {
      expect(everything).not.toContain(risky)
    }
  })

  it('reads a file kind from the end of its name, whatever the case', () => {
    expect(server.uploadKindOf('Network.VSDX')).toEqual({ key: 'visio', contentType: 'application/vnd.ms-visio.drawing' })
    expect(server.uploadKindOf('old.vsd')).toEqual({ key: 'visio', contentType: 'application/vnd.visio' })
    expect(server.uploadKindOf('flow.drawio')).toEqual({ key: 'drawio', contentType: 'application/vnd.jgraph.mxfile' })
    expect(server.uploadKindOf('photo.jpeg')?.contentType).toBe('image/jpeg')
    expect(server.uploadKindOf('RE Scope.msg')).toEqual({ key: 'email', contentType: 'application/vnd.ms-outlook' })
    expect(server.uploadKindOf('plan.mpp')?.key).toBe('project')
    expect(server.uploadKindOf('notes.md')?.key).toBe('richtext')
    expect(server.uploadKindOf('export.json')?.key).toBe('data')
    expect(server.uploadKindOf('minutes.odt')?.key).toBe('opendocument')
  })

  it('gives each ending to one kind only, and keeps macro files and archives out', () => {
    const endings = server.UPLOAD_FILE_TYPES.flatMap((t) => Object.keys(t.files))
    expect(new Set(endings).size).toBe(endings.length)
    for (const risky of ['docm', 'xlsm', 'pptm', 'zip', '7z', 'rar', 'html', 'htm', 'svg', 'js', 'exe', 'bat', 'ps1']) {
      expect(endings).not.toContain(risky)
    }
  })

  it('knows no kind for a name with no ending, or one that cannot be allowed', () => {
    expect(server.uploadKindOf('README')).toBeNull()
    expect(server.uploadKindOf('setup.exe')).toBeNull()
    expect(server.uploadKindOf('archive.pdf.zip')).toBeNull()
  })

  it('names the kinds as a phrase', () => {
    expect(server.uploadTypesPhrase(['pdf'])).toBe('PDF')
    expect(server.uploadTypesPhrase(['pdf', 'word', 'excel'])).toBe('PDF, Word or Excel')
  })
})

describe('the client copy stays in step with the server', () => {
  it('has the same kinds, ceiling and defaults', () => {
    expect(client.UPLOAD_FILE_TYPES).toEqual(server.UPLOAD_FILE_TYPES)
    expect(client.UPLOAD_MAX_MB_CEILING).toBe(server.UPLOAD_MAX_MB_CEILING)
    expect(client.DEFAULT_UPLOAD_TYPES).toEqual(server.DEFAULT_UPLOAD_TYPES)
    expect(client.DEFAULT_UPLOAD_MAX_MB).toBe(server.DEFAULT_UPLOAD_MAX_MB)
  })

  it('never offers a size over the ceiling', () => {
    expect(Math.max(...client.UPLOAD_MAX_MB_CHOICES)).toBe(server.UPLOAD_MAX_MB_CEILING)
  })

  it('reads the kind of a file the same way', () => {
    for (const name of ['a.pdf', 'b.VSDX', 'c.drawio', 'd.csv', 'e.exe', 'none']) {
      expect(client.uploadKindOf(name)).toEqual(server.uploadKindOf(name))
    }
  })

  it('refuses the same files before they are sent', () => {
    const rules = { types: ['pdf', 'visio'], maxMb: 1 }
    expect(client.uploadRefusal({ name: 'a.pdf', size: 1024 }, rules)).toBeNull()
    expect(client.uploadRefusal({ name: 'rack.vsdx', size: 1024 }, rules)).toBeNull()
    expect(client.uploadRefusal({ name: 'a.png', size: 1024 }, rules)).toContain('not a supported')
    expect(client.uploadRefusal({ name: 'a.pdf', size: 2 * 1024 * 1024 }, rules)).toContain('1MB')
    expect(client.uploadHint({ types: ['pdf', 'word'], maxMb: 25 })).toBe('PDF or Word, up to 25MB each.')
    expect(client.uploadAccept(['pdf', 'visio'])).toBe('.pdf,.vsd,.vsdx')
  })
})
