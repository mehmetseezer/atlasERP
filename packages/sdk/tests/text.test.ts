import { describe, expect, it } from 'vitest'
import { foldTr } from '../src/text.ts'

describe('foldTr', () => {
  it('büyük/küçük harf ve noktalı/noktasız i farkını yok sayar', () => {
    expect(foldTr('TSHIRT')).toBe(foldTr('tshirt'))
    expect(foldTr('IŞIK')).toBe(foldTr('ışık'))
    expect(foldTr('İstanbul')).toBe(foldTr('istanbul'))
    expect(foldTr('ISPARTA').startsWith(foldTr('ısp'))).toBe(true)
  })
})
