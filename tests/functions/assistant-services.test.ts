import { describe, expect, it } from 'vitest'
import {
  allowedFor,
  allowedOverall,
  ASSISTANT_SERVICES,
  nothingAllowedMessage,
  offMessage,
  parseServices,
  SERVICE_NAMES,
  serviceOf,
  serviceOfAddress,
  storedMine,
  storedServices,
} from '../../supabase/functions/_shared/assistant-services.ts'

describe('serviceOfAddress', () => {
  it('knows each service by the hosts its assistant returns to', () => {
    expect(serviceOfAddress('https://claude.ai/api/mcp/auth_callback')).toBe('anthropic')
    expect(serviceOfAddress('https://claude.com/cb')).toBe('anthropic')
    expect(serviceOfAddress('https://chatgpt.com/connector_platform_oauth_redirect')).toBe('openai')
    expect(serviceOfAddress('https://chat.openai.com/aip/x/oauth/callback')).toBe('openai')
    expect(serviceOfAddress('https://platform.openai.com/cb')).toBe('openai')
    expect(serviceOfAddress('https://gemini.google.com/cb')).toBe('google')
    expect(serviceOfAddress('https://copilot.microsoft.com/cb')).toBe('microsoft')
    expect(serviceOfAddress('https://m365.cloud.microsoft/cb')).toBe('microsoft')
    expect(serviceOfAddress('https://vscode.dev/redirect')).toBe('microsoft')
    expect(serviceOfAddress('https://insiders.vscode.dev/redirect')).toBe('microsoft')
    expect(serviceOfAddress('https://CLAUDE.AI./cb')).toBe('anthropic')
  })

  it('takes a page anyone can put on a service\'s domain as another app', () => {
    expect(serviceOfAddress('https://script.google.com/macros/s/x/exec')).toBe('other')
    expect(serviceOfAddress('https://sites.google.com/cb')).toBe('other')
    expect(serviceOfAddress('https://vertexaisearch.cloud.google.com/oauth-redirect')).toBe('other')
    expect(serviceOfAddress('https://forms.office.com/cb')).toBe('other')
    expect(serviceOfAddress('https://x.vscode.dev/cb')).toBe('other')
    expect(serviceOfAddress('https://app.claude.ai/cb')).toBe('other')
  })

  it('takes look-alikes, this PC and anything not https as another app', () => {
    expect(serviceOfAddress('https://notclaude.ai/cb')).toBe('other')
    expect(serviceOfAddress('https://claude.ai.attacker.example/cb')).toBe('other')
    expect(serviceOfAddress('https://evilgoogle.com/cb')).toBe('other')
    expect(serviceOfAddress('http://claude.ai/cb')).toBe('other')
    expect(serviceOfAddress('http://localhost:33418/cb')).toBe('other')
    expect(serviceOfAddress('http://127.0.0.1/cb')).toBe('other')
    expect(serviceOfAddress('http://[::1]:8080/cb')).toBe('other')
    expect(serviceOfAddress('cursor://anysphere.cursor-retrieval/oauth')).toBe('other')
    expect(serviceOfAddress('not a url')).toBe('other')
  })
})

describe('serviceOf', () => {
  it('reads every return address, kept as a list or as one string', () => {
    expect(serviceOf(['https://claude.ai/cb', 'https://claude.com/cb'])).toBe('anthropic')
    expect(serviceOf('https://claude.ai/cb,https://claude.com/cb')).toBe('anthropic')
    expect(serviceOf('https://chatgpt.com/cb')).toBe('openai')
  })

  it('makes an app with addresses on two services, or none, another app', () => {
    expect(serviceOf(['https://claude.ai/cb', 'https://chatgpt.com/cb'])).toBe('other')
    expect(serviceOf(['https://claude.ai/cb', 'http://localhost:9999/cb'])).toBe('other')
    expect(serviceOf([])).toBe('other')
    expect(serviceOf(null)).toBe('other')
  })
})

describe('storedServices and parseServices', () => {
  it('keeps known services and abilities only, in order', () => {
    expect(storedServices({ anthropic: ['files.read', 'files.find', 'nope'], made_up: ['files.find'], openai: 'x' })).toEqual({ anthropic: ['files.find', 'files.read'] })
    expect(storedServices(null)).toEqual({})
    expect(storedServices([])).toEqual({})
  })

  it('takes services on with their lists, an empty list being on with nothing ticked', () => {
    expect(parseServices({ anthropic: ['files.read', 'files.find'], other: [] })).toEqual({ ok: true, services: { anthropic: ['files.find', 'files.read'], other: [] } })
    expect(parseServices({})).toEqual({ ok: true, services: {} })
  })

  it('refuses an unknown service or ability, naming it', () => {
    const service = parseServices({ deepseek: [] })
    expect(service.ok).toBe(false)
    if (!service.ok) expect(service.error).toContain('"deepseek" is not a service')
    const ability = parseServices({ openai: ['files.find', 'files.delete'] })
    expect(ability.ok).toBe(false)
    if (!ability.ok) expect(ability.error).toContain('"files.delete" is not an ability Docket knows (for openai)')
    expect(parseServices({ openai: 'files.find' }).ok).toBe(false)
    expect(parseServices(['anthropic']).ok).toBe(false)
    expect(parseServices(null).ok).toBe(false)
  })
})

describe('allowedFor', () => {
  const services = { anthropic: ['files.find', 'files.read', 'boards.see'] as const }
  const on = { on: true, abilities: ['files.read', 'boards.see', 'boards.cards'] as const }

  it('gives what both the service and the person allow', () => {
    expect(allowedFor('on', { anthropic: [...services.anthropic] }, { ...on, abilities: [...on.abilities] }, 'anthropic')).toEqual({ abilities: ['files.read', 'boards.see'], off: null })
  })

  it('says which layer is off, the organisation first', () => {
    const s = { anthropic: [...services.anthropic] }
    const me = { ...on, abilities: [...on.abilities] }
    expect(allowedFor('off', s, me, 'anthropic')).toEqual({ abilities: [], off: 'organisation' })
    expect(allowedFor('on', s, me, 'openai')).toEqual({ abilities: [], off: 'service' })
    expect(allowedFor('on', s, { ...me, on: false }, 'anthropic')).toEqual({ abilities: [], off: 'person' })
  })

  it('leaves nothing allowed when the lists have nothing in common, with no layer off', () => {
    expect(allowedFor('on', { other: ['files.find'] }, { on: true, abilities: ['files.read'] }, 'other')).toEqual({ abilities: [], off: null })
  })
})

describe('allowedOverall', () => {
  it('is what any service on allows that the person allows too', () => {
    expect(allowedOverall('on', { anthropic: ['files.find'], openai: ['boards.see', 'files.read'] }, { on: true, abilities: ['files.read', 'files.find', 'audit.read'] })).toEqual(['files.find', 'files.read'])
    expect(allowedOverall('off', { anthropic: ['files.find'] }, { on: true, abilities: ['files.find'] })).toEqual([])
  })
})

describe('storedMine', () => {
  it('is off with nothing ticked until the person sets it', () => {
    expect(storedMine(null)).toEqual({ on: false, abilities: [] })
    expect(storedMine({ enabled: true, abilities: ['files.read', 'nope'] })).toEqual({ on: true, abilities: ['files.read'] })
  })
})

describe('the messages', () => {
  it('say which layer is off and where to change it', () => {
    for (const service of ASSISTANT_SERVICES) {
      for (const layer of ['organisation', 'service', 'person'] as const) {
        expect(offMessage(layer, service)).toContain('Settings, Assistants')
        expect(offMessage(layer, service)).not.toContain('—')
      }
    }
    expect(offMessage('service', 'openai')).toContain('OpenAI is switched off')
    expect(offMessage('service', 'other')).toContain('Apps other than')
    expect(offMessage('person', 'anthropic')).toContain('for yourself')
    expect(nothingAllowedMessage('google')).toContain('Google')
  })

  it('names every service', () => {
    expect(Object.keys(SERVICE_NAMES)).toEqual([...ASSISTANT_SERVICES])
  })
})
