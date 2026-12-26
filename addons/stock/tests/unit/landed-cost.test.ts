import { describe, expect, it } from 'vitest'
import { landed, split } from '../../domain/landed-cost.ts'

describe('alış masrafının maliyete eklenmesi', () => {
  it('kuruş kaybetmeden böler; eksi tutarda da toplam tutar', () => {
    expect(split(10_000n, [1n, 1n, 1n])).toEqual([3_333n, 3_334n, 3_333n])
    expect(split(-10_000n, [1n, 1n, 1n]).reduce((a, b) => a + b, 0n)).toBe(-10_000n)
    expect(split(500n, [0n, 5n])).toEqual([0n, 500n])
  })
  it('ortalamada eldeki kısım stoka, tüketilmiş kısım farka yazılır', () => {
    // 100 girdi, 40 çıktı, 60 elde (birim 10,00); 100,00 masraf → 60,00 stok, birim 11,00
    expect(landed('average', { qty: 60_000n, unitCost: 100_000n }, 100_000n, 60_000n, 10_000n)).toEqual({ delta: 10_000n, unitCost: 110_000n, inventory: 6_000n, variance: 4_000n })
  })
  it('FIFO’da ortalama değişmez; mal bittiyse tamamı farktır', () => {
    expect(landed('fifo', { qty: 90_000n, unitCost: 100_000n }, 100_000n, 50_000n, 10_000n)).toMatchObject({ unitCost: 100_000n, inventory: 5_000n, variance: 5_000n })
    expect(landed('average', { qty: 0n, unitCost: 100_000n }, 100_000n, 0n, 10_000n)).toMatchObject({ unitCost: 100_000n, inventory: 0n, variance: 10_000n })
  })
})
