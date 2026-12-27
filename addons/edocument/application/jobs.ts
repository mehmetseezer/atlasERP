/**
 * Arka plan işleri: bütün ağ çağrıları buradadır ve transaction dışında çalışır. Sonuçlar komutlarla yazılır.
 */
import { __ } from '@atlas/kernel'
import type { JobContext, JobRegistration, ScheduleRegistration } from '@atlas/sdk'
import { ProviderError, type EDocumentProvider, type ProviderContext } from '../contracts/index.ts'
import type { EDocumentDeps } from './deps.ts'
import { despatchRoute } from './despatch-content.ts'
import {
  BeginSend,
  GetCancelRequest,
  PlanPolling,
  RecordCancel,
  RecordSend,
  RecordStatus,
  type PolledDocument,
  type SendRequest,
  type SendResult,
} from './documents.ts'
import {
  FinishInboxSync,
  GetInboxCursor,
  GetInboxResponse,
  ReceiveInbox,
  RecordInboxResponse,
  ReviewInboxDeadlines,
} from './inbox.ts'
import {
  CancelDocumentJob,
  CheckTaxpayerJob,
  PollDocumentsJob,
  RefreshTaxpayersJob,
  RespondInboxJob,
  SendDocumentJob,
  SyncInboxJob,
  TestConnectionJob,
} from './job-definitions.ts'
import { GetConnection, RecordConnectionTest, providerContext, providerFailure, type ProviderKey } from './providers.ts'
import { GetTaxpayerNumber, ListStaleTaxpayers, REFRESH_LIMIT, RecordTaxpayer } from './taxpayers.ts'

/** İşler tabloya doğrudan erişmez; bağlantıyı sorgudan, şifreleri kasadan alır. `via` verilmezse etkin entegratör. */
async function connect(ctx: JobContext, via?: ProviderKey): Promise<{ provider: EDocumentProvider; context: ProviderContext; via: ProviderKey }> {
  const c = await ctx.queries.ask(GetConnection, via ?? {})
  if (!c.provider)
    throw new ProviderError(__('"{providerCode}" entegratörünün modülü kurulu değil; Kurulum · Entegratör ekranından başka bir entegratör seçin.', { providerCode: c.providerCode }), {
      transient: false,
    })
  return { provider: c.provider, context: await providerContext(c, ctx.secrets), via: { providerCode: c.providerCode, environment: c.environment } }
}

export function jobHandlers(deps: EDocumentDeps) {
  async function deliver(request: SendRequest, ctx: JobContext): Promise<SendResult> {
    try {
      // İş kuralı 6: şemaya uymayan belge entegratöre hiç gitmez.
      const errors = await deps.validateXml(request.document.xml)
      if (errors.length)
        return {
          outcome: 'failed',
          transient: false,
          code: 'XSD',
          message: __('Belge UBL-TR şemasına uymuyor: {errors}', { errors: errors.slice(0, 3).join(' ') }),
        }
      const { provider, context } = await connect(ctx, request.via)
      let document = request.document
      if (request.recheckTaxpayer) {
        const info = await provider.queryTaxpayer(request.partyVkn, context)
        await ctx.commands.dispatch(RecordTaxpayer, { vkn: request.partyVkn, info })
        if (document.kind === 'eirsaliye') {
          const route = despatchRoute(request.partyVkn, info.despatch, request.issueDate)
          return { outcome: 'sent', ref: (await provider.send({ ...document, receiverVkn: route.vkn, receiverAlias: route.alias }, context)).ref }
        }
        const isUser = info.isEInvoiceUser && (!info.efaturaSince || info.efaturaSince <= request.issueDate)
        if (isUser !== (document.kind === 'efatura'))
          return {
            outcome: 'failed',
            transient: false,
            code: '',
            message: isUser
              ? __('Alıcı artık e-Fatura kullanıcısı; e-Arşiv fatura gönderilemez. Faturayı iptal edip yeniden düzenleyin.')
              : __('Alıcı e-Fatura kullanıcılığından çıkmış; e-Fatura gönderilemez. Faturayı iptal edip yeniden düzenleyin.'),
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
        const { provider, context } = await connect(ctx, request.via)
        await provider.cancel(request.ref, context)
      } catch (e) {
        error = providerFailure(e)
      }
      await ctx.commands.dispatch(RecordCancel, { id, ...(error ? { error } : {}) })
    },
  }
  async function pollGroup(documents: readonly PolledDocument[], ctx: JobContext): Promise<void> {
    const { provider, context } = await connect(ctx, documents[0]!.via)
    for (const d of documents) {
      try {
        const status = await provider.getStatus(d.ref, context)
        await ctx.commands.dispatch(RecordStatus, { id: d.id, status })
      } catch (error) {
        // Entegratöre ulaşılamıyorsa kalanlar da sorulmaz; sonraki taramada yeniden denenir.
        if (providerFailure(error).transient) throw error
      }
    }
  }
  const poll: JobRegistration<void> = {
    job: PollDocumentsJob,
    maxAttempts: 1,
    async handle(_payload, ctx) {
      const { documents } = await ctx.commands.dispatch(PlanPolling, {})
      const byProvider = new Map<string, PolledDocument[]>()
      for (const d of documents) {
        const key = `${d.via.providerCode}/${d.via.environment}`
        byProvider.set(key, [...(byProvider.get(key) ?? []), d])
      }
      let unreachable: unknown
      for (const group of byProvider.values())
        try {
          await pollGroup(group, ctx)
        } catch (error) {
          // Bir entegratöre ulaşılamaması diğerlerinin belgelerini bekletmez; modülü kaldırılan entegratör atlanır.
          if (providerFailure(error).transient) unreachable = error
        }
      if (unreachable) throw unreachable
    },
  }
  const check: JobRegistration<{ taxpayerId: string }> = {
    job: CheckTaxpayerJob,
    async handle({ taxpayerId }, ctx) {
      const vkn = await ctx.queries.ask(GetTaxpayerNumber, { id: taxpayerId })
      if (!vkn) return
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
      // Entegratör değişince önbelleğin tamamı eskir; kalanlar sonraki saati beklemez.
      if (stale.length === REFRESH_LIMIT) await ctx.jobs.enqueue(RefreshTaxpayersJob, undefined)
    },
  }
  const testConnection: JobRegistration<ProviderKey> = {
    job: TestConnectionJob,
    maxAttempts: 1,
    async handle(via, ctx) {
      let error = ''
      try {
        const { provider, context } = await connect(ctx, via)
        await provider.testConnection(context)
      } catch (e) {
        error = providerFailure(e).message || __('Bağlantı kurulamadı.')
      }
      await ctx.commands.dispatch(RecordConnectionTest, { ...via, error })
    },
  }
  const syncInbox: JobRegistration<void> = {
    job: SyncInboxJob,
    maxAttempts: 1,
    async handle(_payload, ctx) {
      await ctx.commands.dispatch(ReviewInboxDeadlines, {})
      const cursor = await ctx.queries.ask(GetInboxCursor, {})
      if (!cursor) return
      let received = 0
      const errors: string[] = []
      try {
        const { provider, context, via } = await connect(ctx)
        if (!provider.listInbox) throw new ProviderError(__('{name} gelen belgeleri iletmiyor.', { name: provider.name }), { transient: false })
        for (const document of await provider.listInbox(cursor, context)) {
          const result = await ctx.commands.dispatch(ReceiveInbox, { via, document })
          if (result.outcome === 'received') received++
          else if (result.outcome === 'unreadable') errors.push(`${document.ref}: ${result.reason}`)
        }
      } catch (error) {
        errors.push(providerFailure(error).message)
      }
      await ctx.commands.dispatch(FinishInboxSync, { received, error: errors.slice(0, 5).join(' ').slice(0, 1000) })
    },
  }
  const respondInbox: JobRegistration<{ inboxId: string }> = {
    job: RespondInboxJob,
    async handle({ inboxId: id }, ctx) {
      const request = await ctx.queries.ask(GetInboxResponse, { id })
      if (!request) return
      let error: ReturnType<typeof providerFailure> | undefined
      try {
        const { provider, context } = await connect(ctx, request.via)
        if (!provider.respond) throw new ProviderError(__('{name} yanıt iletmiyor; yanıtı entegratörün ekranından verin.', { name: provider.name }), { transient: false })
        await provider.respond(request.response, context)
      } catch (e) {
        error = providerFailure(e)
      }
      await ctx.commands.dispatch(RecordInboxResponse, { id, ...(error ? { error } : {}) })
    },
  }
  const schedules = (cron: { poll: string; refresh: string; inbox: string }): ScheduleRegistration[] => [
    { name: 'edocument.poll-documents', job: PollDocumentsJob, cron: cron.poll },
    { name: 'edocument.refresh-taxpayers', job: RefreshTaxpayersJob, cron: cron.refresh },
    { name: 'edocument.sync-inbox', job: SyncInboxJob, cron: cron.inbox },
  ]
  return { jobs: [send, cancel, poll, check, refresh, testConnection, syncInbox, respondInbox] as unknown[], schedules }
}
