import { describe, expect, it } from 'vitest'
import { ConflictError, ValidationError } from '@atlas/kernel'
import { TEXT_FORMATS, withInputLabels } from '../src/input.ts'

describe('withInputLabels', () => {
  const fail = (error: Error) => withInputLabels({ taxNumber: 'Vergi no', 'lines[].qty': 'Satır: Miktar' }, async () => { throw error })

  it('alan hatalarını çağıranın alan adlarıyla söyler', async () => {
    const error = new ValidationError('Geçersiz girdi', [
      { path: 'taxNumber', message: 'zorunlu' },
      { path: 'lines[0].qty', message: 'sıfırdan büyük olmalı' },
      { path: 'lines.1.qty', message: 'sıfırdan büyük olmalı' },
      { path: 'city', message: 'listede yok' },
    ])
    await expect(fail(error)).rejects.toThrow('Vergi no: zorunlu; Satır: Miktar: sıfırdan büyük olmalı; city: listede yok.')
  })

  it('alan hatası olmayan hatayı ve sonucu değiştirmez', async () => {
    await expect(fail(new ConflictError('Kayıt değişti'))).rejects.toThrow('Kayıt değişti')
    await expect(withInputLabels({}, async () => 5)).resolves.toBe(5)
  })
})

describe('metin biçimleri', () => {
  it.each([
    ['email', 'ad@ornek.com', 'ad@ornek'],
    ['phone', '+90 212 555 00 00', '0212-abc'],
    ['url', 'https://ornek.com/a', 'javascript:alert(1)'],
    ['time', '09:30', '24:00'],
  ] as const)('%s', (format, valid, invalid) => {
    expect(TEXT_FORMATS[format].pattern.test(valid)).toBe(true)
    expect(TEXT_FORMATS[format].pattern.test(invalid)).toBe(false)
  })
})
