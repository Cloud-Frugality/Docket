import { describe, expect, it } from 'vitest'
import { typicalFold } from '@/hooks/use-card-density'

// The add-card slot folds with the page: it takes the rung most of the
// cards on screen are at.
describe('typicalFold', () => {
  it('takes the most common rung', () => {
    expect(typicalFold(['minimal', 'compact', 'minimal'], 'full')).toBe('minimal')
  })

  it('breaks a tie toward the fuller rung', () => {
    expect(typicalFold(['minimal', 'full'], 'compact')).toBe('full')
    expect(typicalFold(['minimal', 'compact'], 'full')).toBe('compact')
  })

  it('falls back with no cards on screen', () => {
    expect(typicalFold([], 'minimal')).toBe('minimal')
  })
})
