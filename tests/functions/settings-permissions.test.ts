import { beforeEach, describe, expect, it } from 'vitest'
import { forgetCallerContexts } from '../../supabase/functions/_shared/permissions.ts'
import { mayManage, SETTING } from '../../supabase/functions/team_administration/context.ts'

// The organisation's settings a role can grant without making someone a global admin: a global admin always may,
// anyone else only with the setting at All.
const caller = (globalAdmin: boolean, entity: string, write: number, del = 0) => ({
  globalAdmin,
  callerId: 'u',
  serviceClient: {
    rpc: async () => ({ data: { globalAdmin, teams: [], levels: { [entity]: { read: 0, write, delete: del } } }, error: null }),
  } as any,
})

describe('mayManage', () => {
  beforeEach(() => forgetCallerContexts())

  it('lets a global admin change every setting', async () => {
    expect(await mayManage(caller(true, 'Users', 0), SETTING.lists, 'write')).toBe(true)
  })

  it('lets a role that grants the setting at All change it', async () => {
    expect(await mayManage(caller(false, SETTING.lists, 2), SETTING.lists, 'write')).toBe(true)
  })

  it('refuses at Own, at None and on another setting', async () => {
    expect(await mayManage(caller(false, SETTING.lists, 1), SETTING.lists, 'write')).toBe(false)
    forgetCallerContexts()
    expect(await mayManage(caller(false, SETTING.lists, 0), SETTING.lists, 'write')).toBe(false)
    forgetCallerContexts()
    expect(await mayManage(caller(false, SETTING.groups, 2), SETTING.lists, 'write')).toBe(false)
  })

  it('keeps delete apart from write', async () => {
    expect(await mayManage(caller(false, SETTING.templates, 2, 0), SETTING.templates, 'delete')).toBe(false)
    forgetCallerContexts()
    expect(await mayManage(caller(false, SETTING.templates, 2, 2), SETTING.templates, 'delete')).toBe(true)
  })
})
