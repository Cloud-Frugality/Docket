import { describe, expect, it } from 'vitest'
import { MAX_CRASH_MESSAGE, MAX_CRASH_STACK, parseCrash } from '../../supabase/functions/_shared/crash-report.ts'

describe('parseCrash', () => {
  it('reads what the app sends today apart', () => {
    expect(parseCrash({
      message: 'NullReferenceException: Object reference not set to an instance of an object.',
      route: 'Docket for Windows',
      stack: '   at Docket.Views.ShellPage.OnLoaded()',
      browser: 'Other',
      userAgent: 'Docket for Windows 1.4.0+abc; Microsoft Windows NT 10.0.26200.0',
    })).toEqual({
      value: {
        errorType: 'NullReferenceException',
        message: 'Object reference not set to an instance of an object.',
        stack: 'at Docket.Views.ShellPage.OnLoaded()',
        appVersion: '1.4.0+abc',
        windowsVersion: 'Microsoft Windows NT 10.0.26200.0',
      },
    })
  })

  it('takes the type and versions when they are sent on their own', () => {
    expect(parseCrash({ message: 'It broke: twice', type: 'System.IO.IOException', appVersion: '2.0', windowsVersion: 'Windows 11' })).toEqual({
      value: { errorType: 'System.IO.IOException', message: 'It broke: twice', stack: '', appVersion: '2.0', windowsVersion: 'Windows 11' },
    })
  })

  it('keeps a message with no type as it is', () => {
    expect(parseCrash({ message: 'Something went wrong' })).toEqual({
      value: { errorType: '', message: 'Something went wrong', stack: '', appVersion: '', windowsVersion: '' },
    })
  })

  it('refuses a crash with no message and cuts long ones', () => {
    expect(parseCrash({ message: '  ' })).toEqual({ error: 'message is required.' })
    const long = parseCrash({ message: 'x'.repeat(5000), stack: 'y'.repeat(9000) })
    expect('value' in long && long.value.message.length).toBe(MAX_CRASH_MESSAGE)
    expect('value' in long && long.value.stack.length).toBe(MAX_CRASH_STACK)
  })
})
