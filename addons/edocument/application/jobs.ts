/**
 * Arka plan işleri: bütün ağ çağrıları buradadır ve transaction dışında çalışır. Sonuçlar komutlarla yazılır.
 */
import { defineQuery, type JobContext, type JobRegistration, type QueryHandlerRegistration, type ScheduleRegistration } from '@atlas/sdk'
import { RECORD, type EDocumentDeps } from './deps.ts'
import {
  BeginSend,
  GetCancelRequest,
  PlanPolling,
  RecordCancel,
  RecordSend,
  RecordStatus,
  type SendRequest,
  type SendResult,
} from './documents.ts'
import {
  CancelDocumentJob,
  CheckTaxpayerJob,
  PollDocumentsJob,
  RefreshTaxpayersJob,
  SendDocumentJob,
} from './job-definitions.ts'
import { providerFailure, type EDocumentProvider, type ProviderContext } from './ports/provider.ts'
import { activeProvider } from './settings.ts'
import { ListStaleTaxpayers, RecordTaxpayer } from './taxpayers.ts'

type Connection = { code: string; environment: 'test' | 'live'; senderAlias: string; credentialsRef: string }
/** İşler tabloya doğrudan erişmez; etkin entegratörü bu sorgudan öğrenir. */
const GetConnection = defineQuery<Record<string, never>, Connection>('edocument.get-connection.v1')

export function jobHandlers(deps: EDocumentDeps) {
  const connection: QueryHandlerRegistration<Record<string, never>, Connection> = {
    query: GetConnection,
    access: RECORD,
    async handle() {
      const { provider, context, credentialsRef } = await activeProvider(deps)
      return { code: provider.code, ...context, credentialsRef }
    },
  }
  async function connect(ctx: JobContext): Promise<{ provider: EDocumentProvider; context: ProviderContext }> {
    const c = await ctx.queries.ask(GetConnection, {})
    return {
      provider: deps.providers.find((p) => p.code === c.code)!,
      context: {
        environment: c.environment,
        senderAlias: c.senderAlias,
        credentials: c.credentialsRef ? await ctx.secrets.get(c.credentialsRef) : undefined,
      },
    }
  }

  async function deliver(request: SendRequest, ctx: JobContext): Promise<SendResult> {
    try {
      // İş kuralı 6: şemaya uymayan belge entegratöre hiç gitmez.
      const errors = await deps.validateXml(request.document.xml)
      if (errors.length)
        return {
          outcome: 'failed',
          transient: false,
          code: 'XSD',
          message: `Belge UBL-TR şemasına uymuyor: ${errors.slice(0, 3).join(' ')}`,
        }
      const { provider, context } = await connect(ctx)
      let document = request.document
      if (request.recheckTaxpayer) {
        const info = await provider.queryTaxpayer(document.receiverVkn, context)
        await ctx.commands.dispatch(RecordTaxpayer, { vkn: document.receiverVkn, info })
        const isUser = info.isEInvoiceUser && (!info.efaturaSince || info.efaturaSince <= request.issueDate)
        if (isUser !== (document.kind === 'efatura'))
          return {
            outcome: 'failed',
            transient: false,
            code: '',
            message: isUser
              ? 'Alıcı artık e-Fatura kullanıcısı; e-Arşiv fatura gönderilemez. Faturayı iptal edip yeniden düzenleyin.'
              : 'Alıcı e-Fatura kullanıcılığından çıkmış; e-Fatura gönderilemez. Faturayı iptal edip yeniden düzenleyin.',
          }
        if (document.kind === 'efatura') document = { ...document, receiverAlias: info.aliases[0] ?? document.receiverAlias }
      }
      return { outcome: 'sent', ref: (await provider.send(document, context)).ref }
    } catch (error) {
      return { outcome: 'failed', ...providerFailure(error) }
    }
  }
  const send: JobRegistration<{ documentId: string }> = {
    job: SendDocumentJob,
    async handle({ documentId: id }, ctx) {
      const request = await ctx.commands.dispatch(BeginSend, { id })
      if (request) await ctx.commands.dispatch(RecordSend, { id, result: await deliver(request, ctx) })
    },
  }
  const cancel: JobRegistration<{ documentId: string }> = {
    job: CancelDocumentJob,
    async handle({ documentId: id }, ctx) {
      const request = await ctx.queries.ask(GetCancelRequest, { id })
      if (!request) return
      let error: ReturnType<typeof providerFailure> | undefined
      try {
        const { provider, context } = await connect(ctx)
        await provider.cancel(request.ref, context)
      } catch (e) {
        error = providerFailure(e)
      }
      await ctx.commands.dispatch(RecordCancel, { id, ...(error ? { error } : {}) })
    },
  }
  const poll: JobRegistration<void> = {
    job: PollDocumentsJob,
    maxAttempts: 1,
    async handle(_payload, ctx) {
      const { documents } = await ctx.commands.dispatch(PlanPolling, {})
      if (!documents.length) return
      const { provider, context } = await connect(ctx)
      for (const d of documents) {
        try {
          const status = await provider.getStatus(d.ref, context)
          await ctx.commands.dispatch(RecordStatus, { id: d.id, status })
        } catch (error) {
          // Entegratöre ulaşılamıyorsa kalanlar da sorulmaz; sonraki taramada yeniden denenir.
          if (providerFailure(error).transient) throw error
        }
      }
    },
  }
  const check: JobRegistration<{ vkn: string }> = {
    job: CheckTaxpayerJob,
    async handle({ vkn }, ctx) {
      const { provider, context } = await connect(ctx)
      const info = await provider.queryTaxpayer(vkn, context)
      await ctx.commands.dispatch(RecordTaxpayer, { vkn, info })
    },
  }
  const refresh: JobRegistration<void> = {
    job: RefreshTaxpayersJob,
    async handle(_payload, ctx) {
      const stale = await ctx.queries.ask(ListStaleTaxpayers, {})
      if (!stale.length) return
      const { provider, context } = await connect(ctx)
      for (const vkn of stale)
        await ctx.commands.dispatch(RecordTaxpayer, { vkn, info: await provider.queryTaxpayer(vkn, context) })
    },
  }
  const schedules = (cron: { poll: string; refresh: string }): ScheduleRegistration[] => [
    { name: 'edocument.poll-documents', job: PollDocumentsJob, cron: cron.poll },
    { name: 'edocument.refresh-taxpayers', job: RefreshTaxpayersJob, cron: cron.refresh },
  ]
  return { jobs: [send, cancel, poll, check, refresh] as unknown[], schedules, queries: [connection] }
}
