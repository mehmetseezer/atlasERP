import { describe, expect, it } from 'vitest'
import { expandAisles, shelfGrid } from '../../domain/shelf-grid.ts'

describe('raf düzeni', () => {
  it('koridor yazımı açılır, okunamayan yazım reddedilir', () => {
    expect(expandAisles('a-c, kuru, B')).toEqual(['A', 'B', 'C', 'KURU'])
    expect(expandAisles('')).toEqual([])
    expect(expandAisles('C-A')).toBeUndefined()
    expect(expandAisles('A/1')).toBeUndefined()
  })
  it('kodlar sıralanabilir; tek gözlü rafta göz yazılmaz', () => {
    expect(shelfGrid(['A'], 2, 2).map((c) => c.code)).toEqual(['A-01-1', 'A-01-2', 'A-02-1', 'A-02-2'])
    expect(shelfGrid([], 1, 1).map((c) => c.code)).toEqual(['01'])
    expect(shelfGrid(['A'], 100, 10)[0]!.code).toBe('A-001-01')
  })
})
