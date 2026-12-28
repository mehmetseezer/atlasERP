import { describe, expect, it } from 'vitest'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { acceptedBy, rejectionOf } from '../js/modules/file_drop.js'

const MB = 1024 * 1024
const file = (name: string, type: string, size = 1) => ({ name, type, size }) as File

describe('dosya yükleme alanı', () => {
  it('sınırı aşan dosyayı ve toplamı göndermeden bildirir', () => {
    expect(rejectionOf([file('a.pdf', '', 20 * MB)], 20)).toBe('')
    expect(rejectionOf([file('a.pdf', '', 1), file('b.pdf', '', 20 * MB + 1)], 20)).toContain('b.pdf çok büyük')
    expect(rejectionOf([1, 2, 3].map((n) => file(`${n}.pdf`, '', 15 * MB)), 20)).toContain('toplamı çok büyük')
  })

  it('sürüklenen dosyaları alanın kabul ettiği türlere göre süzer', () => {
    const files = [file('a.PNG', 'image/png'), file('b.pdf', 'application/pdf'), file('c.CSV', '')]
    const names = (accept: string) => acceptedBy(files, accept).map((f: File) => f.name)
    expect(names('')).toEqual(['a.PNG', 'b.pdf', 'c.CSV'])
    expect(names('image/png,image/jpeg')).toEqual(['a.PNG'])
    expect(names('image/*, .csv')).toEqual(['a.PNG', 'c.CSV'])
  })
})
