/**
 * Stok sevkinden e-İrsaliye (iş kuralı 11; ADR-0043). Sevk doğrulanınca düzenlenir; plaka ve sürücü eksikse belge
 * `error` olur, transferde tamamlanıp yeniden gönderilir. Alıcı kullanıcı değilse belge GİB sanal alıcısına iletilir.
 */
import { ConflictError, DomainError, NotFoundError } from '@atlas/kernel'
import { defineCommand, ID, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { IssueDespatch, type EDocumentDto, type TaxpayerInfo } from '../contracts/index.ts'
import { VIRTUAL_RECEIVER_VKN, despatchIssues, type UblDespatch } from '../domain/despatch.ts'
import { isActiveOn } from '../domain/document.ts'
import { RECORD, validator, type EDocumentDeps } from './deps.ts'
import type { DocumentLifecycle } from './documents.ts'
import { receiverParty } from './plan.ts'
import type { DespatchSource } from './ports/targets.ts'
import type { DocumentRow } from './rows.ts'
import { loadSettings, senderIssues, senderParty } from './settings.ts'

export const TRANSFER_SOURCE = { source_module: 'stock', source_type: 'transfer' } as const
const OUTGOING = new Set(['delivery', 'return_out'])

/** Sevk tamamlanınca olay tüketicisinden; e-İrsaliye kapalıysa ya da serisi yoksa sessizce geçer. */
export const PrepareDespatch = defineCommand<{ transferId: string; actorId: string }, void>('edocument.prepare-despatch.v1')

/** e-İrsaliyenin iletileceği adres; içinde her zaman gerçek alıcı yazar. */
export function despatchRoute(receiverVkn: string, despatch: TaxpayerInfo['despatch'], date: string): { vkn: string; alias: string } {
  const isUser = !!despatch?.isUser && (!despatch.since || despatch.since <= date)
  return isUser ? { vkn: receiverVkn, alias: despatch.aliases[0] ?? '' } : { vkn: VIRTUAL_RECEIVER_VKN, alias: '' }
}

/** Belgenin güncel verisi; `issues` doluysa gönderilemez. */
export async function despatchContent(deps: EDocumentDeps, doc: DocumentRow, t: DespatchSource): Promise<{ data: UblDespatch; issues: string[] }> {
  const supplier = await senderParty(deps, await loadSettings(deps))
  const receiver = await deps.receivers.get(doc.partner_id)
  if (!receiver) throw new NotFoundError('Alıcı carisi bulunamadı.')
  const data: UblDespatch = {
    number: doc.document_no,
    uuid: doc.uuid,
    issueDate: doc.issue_date,
    issueTime: doc.issue_time,
    despatchDate: doc.issue_date,
    despatchTime: doc.issue_time,
    notes: [
      `Sevk no: ${t.number}`,
      ...(t.sourceNo ? [`Sipariş no: ${t.sourceNo}`] : []),
      ...t.notes.split(/\r?\n/).filter((n) => n.trim()),
    ],
    supplier,
    customer: receiverParty(receiver),
    deliveryAddress: t.deliveryAddress.trim(),
    plate: t.plate,
    trailer: t.trailer,
    driver: t.driver,
    carrier: t.carrier,
    lines: t.lines,
  }
  return { data, issues: [...senderIssues(supplier), ...despatchIssues(data)] }
}

export function despatchHandlers(deps: EDocumentDeps, lifecycle: DocumentLifecycle) {
  const sourceOf = (transferId: string) => ({ module: 'stock', type: 'transfer', id: transferId })

  async function issue(ctx: HandlerContext, t: DespatchSource, actorId: string): Promise<DocumentRow> {
    const receiver = await deps.receivers.get(t.partnerId!)
    if (!receiver) throw new NotFoundError('Alıcı carisi bulunamadı.')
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
      // Carisiz çıkışın (mağaza satışı, sayım) alıcısı yoktur; irsaliye düzenlenmez.
      if (!t?.partnerId || t.status !== 'done' || !OUTGOING.has(t.type) || !isActiveOn(eirsaliyeSince, t.doneDate) || !t.lines.length) return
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
        throw new ConflictError('e-İrsaliye kullanımı kapalı; e-Belge ayarlarından başlangıç tarihi girin.')
      if (await lifecycle.bySource(sourceOf(transferId))) throw new ConflictError('Bu sevkin e-İrsaliyesi zaten düzenlenmiş.')
      const t = await deps.stock.despatch(transferId)
      if (!t) throw new NotFoundError('Sevk bulunamadı.')
      if (!OUTGOING.has(t.type) || t.status !== 'done') throw new DomainError('e-İrsaliye yalnızca tamamlanmış sevkten düzenlenir.')
      if (!t.partnerId) throw new DomainError('Sevkin carisi yok; e-İrsaliye düzenlenemez.')
      const d = await issue(ctx, t, ctx.principal?.userId ?? '')
      return lifecycle.dto((await deps.t.documents.findOne({ id: d.id }))!)
    },
  }
  return { commands: [prepare, manual] as unknown[] }
}
