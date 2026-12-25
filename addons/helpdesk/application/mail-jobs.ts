/**
 * E-posta ve SLA işleri. Dış bağlantı burada, transaction dışında kurulur; sonuç komutlarla yazılır.
 * Posta kutusu okuma iki, SLA denetimi beş dakikada birdir.
 */
import { isAtlasError } from '@atlas/kernel'
import { defineJob, type JobContext, type JobRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { ReceiveEmail, RunSweep } from '../contracts/index.ts'
import { FetchMailJob, ListMailboxSources, passwordKey, RecordMailboxCheck, type MailboxSource } from './mailbox-reading.ts'
import { GetOutgoingEmail, RecordDelivery } from './messages.ts'
import { SendMessageJob } from './outbox.ts'

const SEND_ATTEMPTS = 5
const TEXT_MAX = 90_000
const SweepJob = defineJob<void>('helpdesk.sweep')
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500)

export const sendMessage: JobRegistration<{ messageId: string }> = {
  job: SendMessageJob,
  maxAttempts: SEND_ATTEMPTS,
  timeoutMs: 60_000,
  validate(payload) {
    const messageId = (payload as { messageId?: unknown } | null)?.messageId
    if (typeof messageId !== 'string' || !messageId) throw new Error('messageId eksik')
    return { messageId }
  },
  async handle({ messageId }, ctx) {
    const mail = await ctx.queries.ask(GetOutgoingEmail, { messageId })
    if (!mail) return
    if (!ctx.mail.canSend) {
      await ctx.commands.dispatch(RecordDelivery, { messageId, error: 'Bu kurulumda e-posta gönderimi kapalı (ATLAS_MAIL_TRANSPORT).' })
      return
    }
    try {
      await ctx.mail.send(mail)
    } catch (error) {
      if (ctx.attempt >= SEND_ATTEMPTS) await ctx.commands.dispatch(RecordDelivery, { messageId, error: messageOf(error) })
      throw error
    }
    await ctx.commands.dispatch(RecordDelivery, { messageId })
  },
}

/** Bir kutunun yeni iletileri. Kalınan yer her iletiden sonra yazılır: yarıda kalan tur baştan başlamaz. */
async function readMailbox(box: MailboxSource, ctx: JobContext): Promise<void> {
  const password = await ctx.secrets.get(passwordKey(box.id))
  if (!password) throw new Error('Parola girilmemiş.')
  const { messages, cursor } = await ctx.mail.receive({ host: box.host, port: box.port, user: box.user, password }, box.cursor)
  for (const m of messages) {
    try {
      await ctx.commands.dispatch(ReceiveEmail, {
        mailboxId: box.id,
        messageId: m.messageId.slice(0, 1000) || `<${cursor.validity}.${m.uid}.${box.id.toLowerCase()}@posta-kutusu>`,
        inReplyTo: m.inReplyTo.slice(0, 1000),
        references: m.references,
        fromAddress: m.fromAddress,
        fromName: m.fromName.slice(0, 200),
        subject: m.subject.slice(0, 200),
        text: m.text.slice(0, TEXT_MAX),
        attachments: m.attachments,
        automatic: m.automatic,
      })
    } catch (error) {
      // Biçimi bozuk ileti kutuyu tıkamaz: atlanır. Başka hata sonraki turda yeniden denenir.
      if (!isAtlasError(error) || error.code !== 'VALIDATION_FAILED') throw error
    }
    await ctx.commands.dispatch(RecordMailboxCheck, { id: box.id, account: box.account, cursor: { validity: cursor.validity, uid: m.uid } })
  }
  await ctx.commands.dispatch(RecordMailboxCheck, { id: box.id, account: box.account, cursor })
}

export const fetchMail: JobRegistration<void> = {
  job: FetchMailJob,
  maxAttempts: 1,
  timeoutMs: 5 * 60_000,
  async handle(_payload, ctx) {
    for (const box of await ctx.queries.ask(ListMailboxSources, {})) {
      try {
        await readMailbox(box, ctx)
      } catch (error) {
        // Bir kutunun hatası öbürlerini durdurmaz; neden E-posta adresleri ekranında görünür.
        await ctx.commands.dispatch(RecordMailboxCheck, { id: box.id, account: box.account, error: messageOf(error) })
      }
    }
  },
}

export const sweep: JobRegistration<void> = {
  job: SweepJob,
  maxAttempts: 2,
  handle: async (_payload, ctx) => {
    await ctx.commands.dispatch(RunSweep, {})
  },
}

export const schedules: readonly ScheduleRegistration[] = [
  { name: 'helpdesk.fetch-mail', job: FetchMailJob, cron: process.env.ATLAS_HELPDESK_MAIL_CRON || '*/2 * * * *' },
  { name: 'helpdesk.sweep', job: SweepJob, cron: process.env.ATLAS_HELPDESK_SLA_CRON || '*/5 * * * *' },
]
