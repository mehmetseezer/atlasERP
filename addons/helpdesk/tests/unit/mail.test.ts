import { describe, expect, it } from 'vitest'
import { bareSubject, fillTemplate, isReply, numbersIn, replySubject } from '../../domain/mail.ts'

describe('helpdesk · e-posta eşleme', () => {
  it('yanıt ve iletme önekleri ile numara başlıktan ayıklanır', () => {
    expect(bareSubject('YNT: Re: FW: Yazıcı  çalışmıyor [DST-2026-00012]')).toBe('yazıcı çalışmıyor')
    expect(bareSubject('Rekor satış')).toBe('rekor satış')
    expect([isReply('Re: x'), isReply('YNT: x'), isReply('Fwd: x'), isReply('Rekor')]).toEqual([true, true, false, false])
  })

  it('gönderilen başlıktaki numara geri okunur', () => {
    expect(numbersIn(replySubject('Yazıcı', 'DST-2026-00012'))).toEqual(['DST-2026-00012'])
    expect(numbersIn('[acil] yazıcı')).toEqual(['acil'])
  })

  it('şablon alanları dolar; bilinmeyen alan ve değerdeki $ işareti olduğu gibi kalır', () => {
    expect(fillTemplate('Sayın {musteri}, {bilet} / {konu} {x}', { musteri: 'A$&B', bilet: 'D-1', konu: 'k' })).toBe('Sayın A$&B, D-1 / k {x}')
  })
})
