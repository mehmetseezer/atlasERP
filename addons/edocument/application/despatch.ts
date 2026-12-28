/**
 * Stok sevkinden e-İrsaliye (iş kuralı 11; ADR-0044). Sevk doğrulanınca düzenlenir; plaka ve sürücü eksikse belge
 * `error` olur, transferde tamamlanıp yeniden gönderilir. Alıcı kullanıcı değilse belge GİB sanal alıcısına iletilir.
 */
import { ConflictError, DomainError, NotFoundError, __ } from '@atlas/kernel'
import { defineCommand, ID, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { IssueDespatch, type EDocumentDto } from '../contracts/index.ts'
import { isActiveOn } from '../domain/document.ts'
import { RECORD, validator, type EDocumentDeps } from './deps.ts'
import type { DocumentLifecycle } from './documents.ts'
import { receiverParty } from './plan.ts'
import type { DespatchSource } from './ports/targets.ts'
import type { DocumentRow } from './rows.ts'
import { loadSettings } from './settings.ts'

export const TRANSFER_SOURCE = { source_module: 'stock', source_type: 'transfer' } as const
const OUTGOING = new Set(['delivery', 'return_out'])

/** Sevk tamamlanınca olay tüketicisinden; e-İrsaliye kapalıysa ya da serisi yoksa sessizce geçer. */
export const PrepareDespatch = defineCommand<{ transferId: string; actorId: string }, void>('edocument.prepare-despatch.v1')

export function despatchHandlers(deps: EDocumentDeps, lifecycle: DocumentLifecycle) {
  const sourceOf = (transferId: string) => ({ module: 'stock', type: 'transfer', id: transferId })

  async function issue(ctx: HandlerContext, t: DespatchSource, actorId: string): Promise<DocumentRow> {
    const receiver = await deps.receivers.get(t.partnerId!)
    if (!receiver) throw new NotFoundError(__('Alıcı carisi bulunamadı.'))
    const customer = receiverParty(receiver)
    const d = await lifecycle.open(ctx, {
      kind: 'eirsaliye',
      profile: 'TEMELIRSALIYE',
      invoice_type: 'SEVK',
      ...TRANSFER_SOURCE,
      source_id: t.id,
      source_kind: t.type,
      source_no: t.number,
      partner_id: t.partnerId!,
      receiver_name: customer.name,
      receiver_vkn: customer.taxId,
      receiver_alias: '',
      issue_date: t.doneDate,
      currency_code: 'TRY',
      total: '0.00',
      delivery_method: 'electronic',
      created_by: actorId || null,
    })
    await lifecycle.prepare(ctx, d)
    return d
  }

  const prepare: CommandHandlerRegistration<{ transferId: string; actorId: string }, void> = {
    command: PrepareDespatch,
    access: RECORD,
    async handle({ transferId, actorId }, ctx) {
      const { eirsaliyeSince } = await loadSettings(deps)
      if (!eirsaliyeSince || (await lifecycle.bySource(sourceOf(transferId)))) return
      const t = await deps.stock.despatch(transferId)
      // Carisiz çıkışın (sayım, fire) alıcısı yoktur; kasa satışında malı müşteri mağazadan alır, yolda taşınan mal yoktur.
      if (!t?.partnerId || t.sourceType.startsWith('pos.') || t.status !== 'done' || !OUTGOING.has(t.type) || !isActiveOn(eirsaliyeSince, t.doneDate) || !t.lines.length) return
      // Seri silinmiş olabilir; olay kuyruğu tıkanmaz, transfer ekranından elle düzenlenir.
      if (!(await deps.t.series.count({ kind: 'eirsaliye', is_default: 1 }))) return
      await issue(ctx, t, actorId)
    },
  }
  const manual: CommandHandlerRegistration<{ transferId: string }, EDocumentDto> = {
    command: IssueDespatch,
    access: { permission: 'edocument.document.send' },
    validate: validator((r) => ({ transferId: r.text('transferId', { required: true, pattern: ID }) ?? '' })),
    async handle({ transferId }, ctx) {
      if (!(await loadSettings(deps)).eirsaliyeSince)
        throw new ConflictError(__('e-İrsaliye kullanımı kapalı; e-Belge ayarlarından başlangıç tarihi girin.'))
      if (await lifecycle.bySource(sourceOf(transferId))) throw new ConflictError(__('Bu sevkin e-İrsaliyesi zaten düzenlenmiş.'))
      const t = await deps.stock.despatch(transferId)
      if (!t) throw new NotFoundError(__('Sevk bulunamadı.'))
      if (!OUTGOING.has(t.type) || t.status !== 'done') throw new DomainError(__('e-İrsaliye yalnızca tamamlanmış sevkten düzenlenir.'))
      if (!t.partnerId) throw new DomainError(__('Sevkin carisi yok; e-İrsaliye düzenlenemez.'))
      const d = await issue(ctx, t, ctx.principal?.userId ?? '')
      return lifecycle.dto((await deps.t.documents.findOne({ id: d.id }))!)
    },
  }
  return { commands: [prepare, manual] as unknown[] }
}
