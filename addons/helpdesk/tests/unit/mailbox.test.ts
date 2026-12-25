/** E-posta adresleri girdi doğrulaması (üreten: atlas make:entity). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readMailboxInput } from '../../application/mailbox.ts'

const VALID = { address: 'destek@ornek.com', displayName: 'Örnek gönderen adı', teamId: 'kayit-1', imapHost: 'imap.ornek.com', imapPort: 993, imapUser: 'Örnek ıMAP kullanıcısı', signature: 'Örnek imza', active: true }

const read = (input: unknown) => {
  const r = new InputReader(input)
  const value = readMailboxInput(r)
  return { value, issues: r.issues }
}

describe('helpdesk · E-posta adresi girdisi', () => {
  it('geçerli girdiyi kabul eder', () => {
    const { issues } = read(VALID)
    expect(issues).toEqual([])
  })

  it('zorunlu alanlar boşsa hata verir', () => {
    const { issues } = read({})
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['address', 'imapHost', 'imapPort', 'imapUser']))
  })

  it('adres ve sunucu adı biçimi denetlenir', () => {
    expect(read({ ...VALID, address: 'destek', imapHost: 'https://imap.ornek.com' }).issues.map((i) => i.path)).toEqual(['address', 'imapHost'])
  })
})
