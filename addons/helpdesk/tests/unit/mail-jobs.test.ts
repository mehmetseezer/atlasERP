import { describe, expect, it } from 'vitest'
import { ValidationError } from '@atlas/kernel'
import type { JobContext } from '@atlas/sdk'
import { fetchMail, sendMessage } from '../../application/mail-jobs.ts'

const BOX = { id: 'KUTU', host: 'imap.ornek.com', port: 993, user: 'destek', account: 'a', cursor: null }
const mail = (uid: number) => ({ uid, messageId: `<${uid}@x>`, inReplyTo: '', references: [], fromAddress: 'a@x.com', fromName: '', subject: `k${uid}`, text: 't', attachments: [], automatic: false })

function fake(over: { answers?: Record<string, unknown>; mail?: Partial<JobContext['mail']>; secret?: string; attempt?: number; fail?: (name: string, input: never) => Error | undefined }) {
  const sent: Array<{ name: string; input: Record<string, unknown> }> = []
  const ctx = {
    attempt: over.attempt ?? 1,
    queries: { ask: (q: { name: string }) => Promise.resolve(over.answers?.[q.name] ?? null) },
    commands: {
      dispatch(c: { name: string }, input: Record<string, unknown>) {
        sent.push({ name: c.name, input })
        const error = over.fail?.(c.name, input as never)
        return error ? Promise.reject(error) : Promise.resolve()
      },
    },
    secrets: { get: () => Promise.resolve(over.secret) },
    mail: { canSend: true, send: () => Promise.resolve(), ...over.mail },
  } as unknown as JobContext
  return { ctx, sent, of: (name: string) => sent.filter((x) => x.name === name).map((x) => x.input) }
}
const CHECK = 'helpdesk.record-mailbox-check.v1'
const RECEIVE = 'helpdesk.receive-email.v1'
const DELIVERY = 'helpdesk.record-delivery.v1'

describe('helpdesk · e-posta işleri', () => {
  const inbox = (...uids: number[]) => ({ receive: () => Promise.resolve({ messages: uids.map(mail), cursor: { validity: '7', uid: 9 } }) })
  const answers = { 'helpdesk.list-mailbox-sources.v1': [BOX] }

  it('iletiler sırayla işlenir, kalınan yer her iletiden sonra yazılır', async () => {
    const f = fake({ answers, secret: 'p', mail: inbox(3, 4) })
    await fetchMail.handle(undefined, f.ctx)
    expect(f.of(RECEIVE).map((x) => x.subject)).toEqual(['k3', 'k4'])
    expect(f.of(CHECK).map((x) => (x.cursor as { uid: number }).uid)).toEqual([3, 4, 9])
  })

  it('bozuk ileti atlanır; başka hatada okuma durur ve neden yazılır', async () => {
    const broken = fake({ answers, secret: 'p', mail: inbox(3, 4), fail: (n, i: { subject: string }) => (n === RECEIVE && i.subject === 'k3' ? new ValidationError('x', []) : undefined) })
    await fetchMail.handle(undefined, broken.ctx)
    expect(broken.of(CHECK).at(-1)).toMatchObject({ cursor: { uid: 9 } })
    const down = fake({ answers, secret: 'p', mail: inbox(3, 4), fail: (n) => (n === RECEIVE ? new Error('veritabanı kilitli') : undefined) })
    await fetchMail.handle(undefined, down.ctx)
    expect(down.of(CHECK)).toEqual([{ id: 'KUTU', account: 'a', error: 'veritabanı kilitli' }])
  })

  it('parolasız kutu hatayla işaretlenir', async () => {
    const f = fake({ answers })
    await fetchMail.handle(undefined, f.ctx)
    expect(f.of(CHECK)).toMatchObject([{ error: 'Parola girilmemiş.' }])
  })

  it('gönderim: başarı, kapalı e-posta ve son denemede hata kaydı', async () => {
    const out = { 'helpdesk.get-outgoing-email.v1': { to: 'a@x.com', subject: 's', text: 't' } }
    const ok = fake({ answers: out })
    await sendMessage.handle({ messageId: 'M' }, ok.ctx)
    expect(ok.of(DELIVERY)).toEqual([{ messageId: 'M' }])
    const off = fake({ answers: out, mail: { canSend: false } })
    await sendMessage.handle({ messageId: 'M' }, off.ctx)
    expect(off.of(DELIVERY)[0]!.error).toContain('gönderimi kapalı')
    const send = () => Promise.reject(new Error('550'))
    const early = fake({ answers: out, mail: { send } })
    await expect(sendMessage.handle({ messageId: 'M' }, early.ctx)).rejects.toThrow('550')
    expect(early.of(DELIVERY)).toEqual([])
    const last = fake({ answers: out, mail: { send }, attempt: 5 })
    await expect(sendMessage.handle({ messageId: 'M' }, last.ctx)).rejects.toThrow('550')
    expect(last.of(DELIVERY)).toEqual([{ messageId: 'M', error: '550' }])
  })
})
