/** IMAP okuyucusu, gerçek bağlantıyla: küçük bir IMAP sunucusuna karşı çalışır. */
import { createServer, type Server } from 'node:net'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { ImapMailboxReader, parseIncoming } from '../start/mailbox.ts'

const eml = (headers: string[], body = 'Merhaba') => Buffer.from([...headers, '', body].join('\r\n'))
const letter = (n: number, extra: string[] = []) =>
  eml([`Message-ID: <m${n}@musteri.test>`, 'From: Ayse Demir <Ayse@Musteri.test>', 'To: destek@acme.test', `Subject: Konu ${n}`, ...extra], `Govde ${n}`)

/** Komutlara yetecek kadar IMAP: giriş, salt okunur açma, UID arama ve getirme. */
function imap(box: { validity: number; mails: Map<number, Buffer>; log: string[] }): Promise<Server> {
  const server = createServer((socket) => {
    socket.write('* OK [CAPABILITY IMAP4rev1] hazir\r\n')
    let buffer = ''
    socket.on('error', () => {})
    socket.on('data', (chunk) => {
      buffer += chunk.toString()
      for (let end = buffer.indexOf('\r\n'); end >= 0; end = buffer.indexOf('\r\n')) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        const [tag = '', ...rest] = line.split(' ')
        const command = rest.join(' ')
        const name = (rest[0] === 'UID' ? `UID ${rest[1]}` : (rest[0] ?? '')).toUpperCase()
        box.log.push(name)
        const ok = (text = 'tamam') => socket.write(`${tag} OK ${text}\r\n`)
        const uids = [...box.mails.keys()].sort((a, b) => a - b)
        if (name === 'CAPABILITY') socket.write('* CAPABILITY IMAP4rev1\r\n')
        if (name === 'LOGIN' && !command.includes('dogru')) {
          socket.write(`${tag} NO [AUTHENTICATIONFAILED] olmadi\r\n`)
          continue
        }
        if (name === 'LIST' || name === 'LSUB') socket.write(`* ${name} () "/" "INBOX"\r\n`)
        if (name === 'SELECT' || name === 'EXAMINE') {
          socket.write(`* ${uids.length} EXISTS\r\n* 0 RECENT\r\n* FLAGS (\\Seen)\r\n* OK [UIDVALIDITY ${box.validity}] ok\r\n* OK [UIDNEXT ${(uids.at(-1) ?? 0) + 1}] ok\r\n`)
          ok(name === 'EXAMINE' ? '[READ-ONLY] acildi' : 'acildi')
          continue
        }
        if (name === 'UID SEARCH') {
          const from = Number(/(\d+):\*/.exec(command)?.[1] ?? 1)
          // RFC 3501: "n:*" her zaman son iletiyi de kapsar
          socket.write(`* SEARCH ${uids.filter((u) => u >= from || u === uids.at(-1)).join(' ')}\r\n`)
        }
        if (name === 'UID FETCH') {
          const wanted = new Set(
            (rest[2] ?? '').split(',').flatMap((part) => {
              const [a = 0, b = a] = part.split(':').map(Number)
              return Array.from({ length: b - a + 1 }, (_, i) => a + i)
            })
          )
          uids.forEach((uid, i) => {
            if (!wanted.has(uid)) return
            const source = box.mails.get(uid)!
            socket.write(`* ${i + 1} FETCH (UID ${uid} BODY[]<0> {${source.length}}\r\n`)
            socket.write(source)
            socket.write(')\r\n')
          })
        }
        if (name === 'LOGOUT') socket.write('* BYE gorusuruz\r\n')
        ok()
        if (name === 'LOGOUT') socket.end()
      }
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

describe('ImapMailboxReader', () => {
  let server: Server | undefined
  afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())))
  const reader = new ImapMailboxReader({ insecure: true })
  const account = (password = 'dogru') => ({ host: '127.0.0.1', port: (server!.address() as AddressInfo).port, user: 'destek', password })

  it('ilk okuma eski iletileri almaz; sonra yalnızca yeni gelenler okunur ve kutu değişmez', async () => {
    const box = { validity: 7, mails: new Map([[1, letter(1)], [2, letter(2)]]), log: [] as string[] }
    server = await imap(box)
    const first = await reader.read(account())
    expect(first).toEqual({ messages: [], cursor: { validity: '7', uid: 2 } })
    expect(await reader.read(account(), first.cursor)).toEqual(first)

    box.mails.set(5, letter(5)).set(4, letter(4))
    const next = await reader.read(account(), first.cursor)
    expect(next.messages.map((m) => [m.uid, m.messageId, m.fromAddress, m.text])).toEqual([
      [4, '<m4@musteri.test>', 'ayse@musteri.test', 'Govde 4'],
      [5, '<m5@musteri.test>', 'ayse@musteri.test', 'Govde 5'],
    ])
    expect(next.cursor).toEqual({ validity: '7', uid: 5 })
    expect(box.log).toContain('EXAMINE')
    expect(box.log).not.toContain('SELECT')
    expect(box.log).not.toContain('UID STORE')
  })

  it('sunucu iletileri yeniden numaraladıysa eski iletiler yeniden alınmaz', async () => {
    server = await imap({ validity: 8, mails: new Map([[1, letter(1)]]), log: [] })
    expect(await reader.read(account(), { validity: '7', uid: 0 })).toEqual({ messages: [], cursor: { validity: '8', uid: 1 } })
  })

  it('yanlış parola ve kapalı sunucu anlaşılır bir nedenle döner', async () => {
    server = await imap({ validity: 1, mails: new Map(), log: [] })
    await expect(reader.read(account('yanlis'))).rejects.toThrow(/parolayı kabul etmedi/)
    await expect(reader.read({ ...account(), port: 1 })).rejects.toThrow(/ulaşılamadı/)
  })
})

describe('parseIncoming', () => {
  it('Türkçe konu ve HTML gövde metne çevrilir; yanıt zinciri ve ek adları okunur', async () => {
    const mail = await parseIncoming(
      3,
      eml(
        [
          'Message-ID: <a@x.test>',
          'In-Reply-To: <b@acme.test>',
          'References: <c@acme.test> <b@acme.test>',
          'From: "Demir, Ayse" <ayse@musteri.test>',
          'Subject: =?utf-8?Q?Yn=3A_Yaz=C4=B1c=C4=B1_ar=C4=B1zas=C4=B1?=',
          'MIME-Version: 1.0',
          'Content-Type: multipart/mixed; boundary=s',
        ],
        ['--s', 'Content-Type: text/html; charset=utf-8', '', '<p>Yazıcı <b>çalışmıyor</b></p><script>alert(1)</script>', '--s', 'Content-Type: image/png; name=ekran.png', 'Content-Disposition: attachment; filename=ekran.png', 'Content-Transfer-Encoding: base64', '', 'AAAA', '--s--'].join('\r\n')
      )
    )
    expect(mail).toMatchObject({ inReplyTo: '<b@acme.test>', references: ['<c@acme.test>', '<b@acme.test>'], subject: 'Yn: Yazıcı arızası', attachments: ['ekran.png'], automatic: false })
    expect(mail.text).toContain('Yazıcı çalışmıyor')
    expect(mail.text).not.toContain('alert')
  })

  it('otomatik yanıt ve teslim bildirimi tanınır; posta grubundan gelen ileti otomatik sayılmaz', async () => {
    const automatic = async (...headers: string[]) => (await parseIncoming(1, letter(1, headers))).automatic
    expect(await automatic('Auto-Submitted: auto-replied')).toBe(true)
    expect(await automatic('Precedence: bulk')).toBe(true)
    expect(await automatic('Auto-Submitted: no')).toBe(false)
    expect(await automatic('Precedence: list', 'List-ID: <destek.acme.test>')).toBe(false)
    expect((await parseIncoming(1, eml(['From: MAILER-DAEMON@acme.test']))).automatic).toBe(true)
  })

  it('yalnız HTML ileti ve kırpılmış ek okunur', async () => {
    const html = await parseIncoming(1, letter(1, ['Content-Type: text/html; charset=utf-8']))
    expect(html.text).toBe('Govde 1')
    const cut = await parseIncoming(1, eml(['From: a@x.test', 'Content-Type: multipart/mixed; boundary=s'], '--s\r\nContent-Type: text/plain\r\n\r\nmetin\r\n--s\r\nContent-Type: application/pdf; name=a.pdf\r\nContent-Disposition: attachment; filename=a.pdf\r\nContent-Transfer-Encoding: base64\r\n\r\nAAAA'))
    expect(cut).toMatchObject({ text: 'metin', attachments: ['a.pdf'] })
  })

  it('aşırı iç içe ileti okumayı durdurmaz; başlıkları alınır', async () => {
    const depth = 400
    const nested = Array.from({ length: depth }, (_, i) => `--b${i}\r\nContent-Type: multipart/mixed; boundary=b${i + 1}\r\n\r\n`).join('')
    const mail = await parseIncoming(1, letter(9, ['Content-Type: multipart/mixed; boundary=b0', '', nested]))
    expect(mail).toMatchObject({ messageId: '<m9@musteri.test>', fromAddress: 'ayse@musteri.test', subject: 'Konu 9', text: '(ileti okunamadı; posta kutusunda açın)' })
  })

  it('kötü niyetli iç içe HTML makul sürede okunur', async () => {
    const started = Date.now()
    await parseIncoming(1, eml(['From: a@x.test', 'Content-Type: text/html'], '<div>'.repeat(200_000)))
    expect(Date.now() - started).toBeLessThan(3000)
  })
})
