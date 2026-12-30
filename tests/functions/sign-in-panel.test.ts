import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SIGN_IN,
  MAX_IMAGE_BYTES,
  imageHash,
  parseSignIn,
  parseSignInImage,
  storedSignIn,
} from '../../supabase/functions/_shared/sign-in-panel.ts'

const HASH = 'a'.repeat(64)

// A PNG's signature and header chunk, with its width and height.
function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(40)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(b.buffer).setUint32(16, width)
  new DataView(b.buffer).setUint32(20, height)
  return b
}

// A JPEG with an app segment before its frame header.
function jpeg(width: number, height: number): Uint8Array {
  const b = new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x06, 1, 2, 3, 4,
    0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ])
  return b
}

const base64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))

describe('storedSignIn', () => {
  it('is the monster for anything odd', () => {
    expect(storedSignIn(null)).toEqual(DEFAULT_SIGN_IN)
    expect(storedSignIn({ panel: 'banner' })).toEqual(DEFAULT_SIGN_IN)
    expect(storedSignIn({ panel: 'none', x: 9, zoom: 'big' })).toEqual({ ...DEFAULT_SIGN_IN, panel: 'none' })
  })

  it('keeps an image only with its hash', () => {
    expect(storedSignIn({ panel: 'image', image: 'nope' }).panel).toBe('monster')
    expect(storedSignIn({ panel: 'image', image: HASH, x: 0.2, y: 0.8, zoom: 2 })).toEqual({ panel: 'image', x: 0.2, y: 0.8, zoom: 2, image: HASH })
  })
})

describe('parseSignIn', () => {
  it('takes each panel', () => {
    expect(parseSignIn({ panel: 'none' }, null)).toEqual({ ok: true, signIn: { panel: 'none', x: 0.5, y: 0.5, zoom: 1, image: null } })
    expect(parseSignIn({ panel: 'image', x: 0, y: 1, zoom: 0.5 }, HASH)).toEqual({ ok: true, signIn: { panel: 'image', x: 0, y: 1, zoom: 0.5, image: HASH } })
  })

  it('refuses an image panel with no image, and values out of range', () => {
    expect(parseSignIn({ panel: 'image' }, null).ok).toBe(false)
    expect(parseSignIn({ panel: 'poster' }, HASH).ok).toBe(false)
    expect(parseSignIn({ panel: 'image', x: 1.5 }, HASH).ok).toBe(false)
    expect(parseSignIn({ panel: 'image', zoom: 9 }, HASH).ok).toBe(false)
    expect(parseSignIn({ panel: 'image', zoom: Number.NaN }, HASH).ok).toBe(false)
    expect(parseSignIn('image', HASH).ok).toBe(false)
  })
})

describe('parseSignInImage', () => {
  it('reads a PNG and a JPEG by their own bytes', () => {
    expect(parseSignInImage(base64(png(800, 600)))).toMatchObject({ ok: true, mime: 'image/png', width: 800, height: 600 })
    expect(parseSignInImage(base64(jpeg(1200, 900)))).toMatchObject({ ok: true, mime: 'image/jpeg', width: 1200, height: 900 })
  })

  it('refuses anything else, too large, or of silly size', () => {
    expect(parseSignInImage(base64(new TextEncoder().encode('<svg onload="x()"></svg>'))).ok).toBe(false)
    expect(parseSignInImage('not base64!').ok).toBe(false)
    expect(parseSignInImage(42).ok).toBe(false)
    expect(parseSignInImage(base64(png(8, 8))).ok).toBe(false)
    expect(parseSignInImage(base64(png(5000, 100))).ok).toBe(false)
    expect(parseSignInImage('A'.repeat(Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 8)).ok).toBe(false)
  })
})

describe('imageHash', () => {
  it('is lower-case hex SHA-256', async () => {
    expect(await imageHash(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})
