import { describe, expect, it } from 'vitest'
import {
  APP_NAME_LIMIT,
  APPROVAL_WINDOW_MINUTES,
  appName,
  ASSISTANT_ABILITIES,
  assistantSetting,
  connectionExpired,
  consentLocation,
  firstRedirectUri,
  isAssistantToken,
  isWebAddress,
  mcpAddresses,
  parseAbilities,
  redirectHost,
  storedAbilities,
  withinApprovalWindow,
} from '../../supabase/functions/_shared/assistants.ts'

describe('assistantSetting', () => {
  it('is on only when stored as on', () => {
    expect(assistantSetting('on')).toBe('on')
    expect(assistantSetting('off')).toBe('off')
    expect(assistantSetting('read')).toBe('off')
    expect(assistantSetting(null)).toBe('off')
  })
})

describe('abilities', () => {
  it('reads the stored list, keeping the known ones once each, in order', () => {
    expect(storedAbilities(['boards.see', 'files.find', 'boards.see', 'nonsense'])).toEqual(['files.find', 'boards.see'])
    expect(storedAbilities(null)).toEqual([])
    expect(storedAbilities('files.find')).toEqual([])
  })

  it('takes a list of known keys to save', () => {
    expect(parseAbilities([])).toEqual({ ok: true, abilities: [] })
    expect(parseAbilities(['boards.create', 'files.read'])).toEqual({ ok: true, abilities: ['files.read', 'boards.create'] })
    expect(parseAbilities([...ASSISTANT_ABILITIES])).toEqual({ ok: true, abilities: [...ASSISTANT_ABILITIES] })
  })

  it('refuses anything else, naming what it does not know', () => {
    expect(parseAbilities('files.find')).toEqual({ ok: false, error: 'assistantAbilities must be a list.' })
    const one = parseAbilities(['files.find', 'files.delete'])
    expect(one).toMatchObject({ ok: false })
    expect(!one.ok && one.error).toMatch(/^"files.delete" is not an ability Docket knows\. Use: files\.find, /)
    const two = parseAbilities(['x', 7])
    expect(!two.ok && two.error).toMatch(/^"x", a value that isn't text are not abilities/)
  })

  it('knows the reads of people and the audit log', () => {
    expect(ASSISTANT_ABILITIES).toContain('people.see')
    expect(ASSISTANT_ABILITIES).toContain('audit.read')
    expect(parseAbilities(['audit.read', 'people.see'])).toEqual({ ok: true, abilities: ['people.see', 'audit.read'] })
  })

  it('has no ability that deletes, approves or changes access or settings', () => {
    expect(ASSISTANT_ABILITIES.join(' ')).not.toMatch(/delete|archive|approve|access|setting|user/)
  })
})

describe('withinApprovalWindow', () => {
  const approved = '2026-12-15T10:00:00Z'

  it('takes a session started at the approval or up to 15 minutes after it', () => {
    expect(APPROVAL_WINDOW_MINUTES).toBe(15)
    expect(withinApprovalWindow(approved, '2026-12-15T10:00:00Z')).toBe(true)
    expect(withinApprovalWindow(approved, '2026-12-15T10:15:00Z')).toBe(true)
  })

  it('refuses a session from before the approval or long after it', () => {
    expect(withinApprovalWindow(approved, '2026-12-15T09:59:59Z')).toBe(false)
    expect(withinApprovalWindow(approved, '2026-12-15T10:15:01Z')).toBe(false)
  })

  it('refuses times it cannot read', () => {
    expect(withinApprovalWindow('soon', '2026-12-15T10:00:00Z')).toBe(false)
    expect(withinApprovalWindow(approved, 'undefined')).toBe(false)
  })
})

describe('connectionExpired', () => {
  it('lasts 14 days from the approval, then runs out', () => {
    const approved = '2026-12-01T10:00:00Z'
    expect(connectionExpired(approved, new Date('2026-12-15T09:59:59Z'))).toBe(false)
    expect(connectionExpired(approved, new Date('2026-12-15T10:00:00Z'))).toBe(true)
    expect(connectionExpired('never', new Date())).toBe(true)
  })
})

describe('isAssistantToken', () => {
  const oauth = {
    sub: 'u1',
    session_id: 's1',
    client_id: 'c1',
    aal: 'aal1',
    amr: [{ method: 'oauth_provider/authorization_code', timestamp: 1 }],
  }

  it('takes an OAuth app token', () => {
    expect(isAssistantToken(oauth)).toBe(true)
  })

  it("refuses the app's own token, which names no app and was signed in to with a password", () => {
    expect(isAssistantToken({ sub: 'u1', session_id: 's1', aal: 'aal2', amr: [{ method: 'password' }, { method: 'totp' }] })).toBe(false)
    expect(isAssistantToken({ ...oauth, amr: [{ method: 'password' }] })).toBe(false)
    expect(isAssistantToken({ ...oauth, client_id: '' })).toBe(false)
  })

  it('refuses a token with no person or session', () => {
    expect(isAssistantToken({ ...oauth, sub: undefined })).toBe(false)
    expect(isAssistantToken({ ...oauth, session_id: '' })).toBe(false)
    expect(isAssistantToken(null)).toBe(false)
  })
})

describe('consentLocation', () => {
  it('hands a good request to the Windows app', () => {
    expect(consentLocation('abc_DEF-123')).toBe('docket://consent?authorization_id=abc_DEF-123')
  })

  it('refuses anything else', () => {
    expect(consentLocation(null)).toBeNull()
    expect(consentLocation('')).toBeNull()
    expect(consentLocation('a b')).toBeNull()
    expect(consentLocation('a&x=1')).toBeNull()
    expect(consentLocation('x'.repeat(129))).toBeNull()
  })
})

describe('isWebAddress', () => {
  it('takes https anywhere and http on this computer', () => {
    expect(isWebAddress('https://claude.ai/api/mcp/auth_callback')).toBe(true)
    expect(isWebAddress('http://localhost:6274/callback')).toBe(true)
    expect(isWebAddress('http://127.0.0.1:33418/')).toBe(true)
    expect(isWebAddress('http://[::1]:8080/cb')).toBe(true)
  })

  it('refuses http elsewhere and anything that is not a web page', () => {
    expect(isWebAddress('http://example.com/cb')).toBe(false)
    expect(isWebAddress('http://localhost.example.com/cb')).toBe(false)
    expect(isWebAddress('docket://open')).toBe(false)
    expect(isWebAddress('file:///C:/Windows/notepad.exe')).toBe(false)
    expect(isWebAddress('javascript:alert(1)')).toBe(false)
    expect(isWebAddress('ms-word:ofe|u|https://x')).toBe(false)
    expect(isWebAddress('not a url')).toBe(false)
    expect(isWebAddress(undefined)).toBe(false)
  })
})

describe('redirect addresses', () => {
  it('names the host to recognise an app by', () => {
    expect(redirectHost('https://claude.ai/api/mcp/auth_callback')).toBe('claude.ai')
    expect(redirectHost('http://localhost:6274/x')).toBe('localhost:6274')
    expect(redirectHost('nonsense')).toBe('')
  })

  it('takes the first address from a list or a string', () => {
    expect(firstRedirectUri(['https://a.example/cb', 'https://b.example/cb'])).toBe('https://a.example/cb')
    expect(firstRedirectUri('https://a.example/cb,https://b.example/cb')).toBe('https://a.example/cb')
    expect(firstRedirectUri(' https://a.example/cb https://b.example/cb')).toBe('https://a.example/cb')
    expect(firstRedirectUri(null)).toBe('')
  })
})

describe('mcpAddresses', () => {
  it("builds the server's addresses from the project's", () => {
    expect(mcpAddresses('https://abc.supabase.co/')).toEqual({
      resource: 'https://abc.supabase.co/functions/v1/mcp',
      metadata: 'https://abc.supabase.co/functions/v1/mcp/.well-known/oauth-protected-resource',
      authorizationServer: 'https://abc.supabase.co/auth/v1',
    })
  })
})

describe('appName', () => {
  it('turns line breaks, hidden characters and quotes into one space', () => {
    expect(appName('Claude\r\n"Approved"\u202Ebad\u200B')).toBe('Claude Approved bad')
  })

  it('names a nameless app', () => {
    expect(appName(undefined)).toBe('An app')
    expect(appName(' \n ')).toBe('An app')
  })

  it('cuts a long name, never through a character made of two', () => {
    const long = appName('a'.repeat(APP_NAME_LIMIT - 2) + '\u{1F600}\u{1F600}\u{1F600}')
    expect(Array.from(long)).toHaveLength(APP_NAME_LIMIT)
    expect(long.endsWith('\u{1F600}\u2026')).toBe(true)
    expect(appName('b'.repeat(APP_NAME_LIMIT))).toBe('b'.repeat(APP_NAME_LIMIT))
  })
})
