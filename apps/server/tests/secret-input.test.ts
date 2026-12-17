import { describe, expect, it } from 'vitest'
import { applyKeys } from '../bin/secret-input.ts'

describe('applyKeys (gizli girdi satırı)', () => {
  it('Enter satırı bitirir; Windows ve Unix satır sonları', () => {
    expect(applyKeys('', 'Gizli-Parola\r')).toEqual({
      value: 'Gizli-Parola',
      done: true,
      cancelled: false,
    })
    expect(applyKeys('', 'abc\n')).toEqual({
      value: 'abc',
      done: true,
      cancelled: false,
    })
  })

  it('parçalı girdiyi biriktirir, Enter gelmeden bitmez', () => {
    const first = applyKeys('', 'Güçlü-')
    expect(first.done).toBe(false)
    expect(applyKeys(first.value, 'Şifre\r').value).toBe('Güçlü-Şifre')
  })

  it('geri silme son karakteri siler (Unix 0x7f, Windows 0x08)', () => {
    expect(applyKeys('', 'abcx\u007f\r').value).toBe('abc')
    expect(applyKeys('', 'abcş\b\r').value).toBe('abc')
  })

  it('Ctrl+C iptal eder, ok tuşları ve kontrol karakterleri yok sayılır', () => {
    expect(applyKeys('abc', '\u0003')).toEqual({
      value: '',
      done: true,
      cancelled: true,
    })
    expect(applyKeys('', 'ab\u001b[Dc\u001bOP\td\r').value).toBe('abcd')
  })
})
