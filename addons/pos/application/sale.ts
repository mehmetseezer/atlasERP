/**
 * Kasada satış (Modül Kitapçığı pos, iş kuralları 1-5, 8). Bağlı ÖKC varsa satış iki adımdır: `BeginSale` denetler ve
 * taslağı yazar, cihaz fişi basınca `CompleteSale` tamamlar; cihaz çağrısı transaction dışındadır (application/checkout.ts).
 */
import { ConflictError, DomainError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import {
  BeginSale,
  CompleteSale,
  DiscardParked,
  FISCAL_EARCHIVE,
  FISCAL_MANUAL,
  FailSale,
  ParkSale,
  ReportLateSync,
  type CartLineInput,
  type CheckoutInput,
  type CheckoutResult,
  type EcrRequestDto,
  type ParkInput,
  type ReceiptDto,
} from '../contracts/index.ts'
import { money, sum, text } from '../domain/money.ts'
import { lineTotals } from '../domain/pricing.ts'
import { stationOf, useApproval, type Station } from './access.ts'
import { alert, managerAndTechnical, technical } from './alerts.ts'
import { INVOICE_LIMIT_PARAMETER, RECEIPT_RESOURCE, SELL, type PosDeps } from './deps.ts'
import { redeem } from './gift-cards.ts'
import { checkPayments, paymentDraft, tl } from './payments.ts'
import { linesOf, markPaid, openShiftOf, paymentsOf, requireReceipt, writeDraft, type LineDraft } from './receipt-store.ts'
import { toReceipt, type ReceiptRow } from './receipt.ts'
import type { RegisterRow } from './register.ts'
import { each, readCartLine, readCheckout, readRegister, readUuid } from './sale-input.ts'
import { loadSettings } from './settings.ts'

const FUTURE_TOLERANCE_MS = 5 * 60_000
const UNLIMITED = 'pos.terminal.discount'
export type FiscalMode = 'provider' | 'manual' | 'earchive'
export const fiscalMode = (r: Pick<RegisterRow, 'ecr_provider'>): FiscalMode =>
  r.ecr_provider === FISCAL_EARCHIVE ? 'earchive' : r.ecr_provider === FISCAL_MANUAL ? 'manual' : 'provider'

/** Satırları mağaza listesinden fiyatlar. Çevrim dışı satışta kasada tahsil edilen fiyat geçerlidir; farkı nota yazılır. */
export async function priceLines(deps: PosDeps, station: Station, lines: readonly CartLineInput[], date: string, offline: boolean): Promise<{ lines: LineDraft[]; notes: string[] }> {
  const notes: string[] = []
  const out: LineDraft[] = []
  for (const [i, l] of lines.entries()) {
    const item = await deps.s.price(l, station.store.pricelist_id, date)
    const given = text(money(l.unitPrice))
    if (item.unitPrice !== given) {
      if (!offline)
        throw new ConflictError(__('{name} fiyatı değişti: {unitPrice}. Sepet yeni fiyatla güncellenecek.', { name: item.name, unitPrice: tl(item.unitPrice) }))
      notes.push(`${item.name}: kasada ${tl(given)}, listede ${tl(item.unitPrice)}`)
    }
    const discountRate = l.discountRate ?? '0'
    const totals = lineTotals({ qty: l.qty, unitPrice: given, discountRate, taxRate: item.taxRate })
    if (money(totals.total).isZero() && discountRate !== '100') throw new ValidationError(__('Geçersiz girdi'), [{ path: `lines.${i}.unitPrice`, message: __('{name} için tutar sıfır', { name: item.name }) }])
    out.push({
      variant_id: item.variantId,
      barcode: l.barcode ?? '',
      code: item.code,
      name: item.name,
      qty: l.qty,
      uom_code: item.uomCode,
      unit_price: given,
      discount_rate: discountRate,
      discount: totals.discount,
      tax_id: item.taxId,
      tax_rate: item.taxRate,
      net: totals.net,
      tax: totals.tax,
      total: totals.total,
      original_line_id: '',
      lots: '[]',
    })
  }
  return { lines: out, notes }
}

/** Kasiyerin iskonto sınırı (iş kuralı 2) */
export async function discountLimitOf(deps: PosDeps, ctx: Pick<HandlerContext, 'can'>, station: Station): Promise<string> {
  if (station.member.role === 'manager' || (await ctx.can(UNLIMITED))) return '100'
  return station.member.discountLimit ?? (await loadSettings(deps.t.settings)).discountLimit
}

async function assertDiscount(deps: PosDeps, ctx: HandlerContext, station: Station, input: CheckoutInput): Promise<string> {
  const limit = await discountLimitOf(deps, ctx, station)
  const over = input.lines.find((l) => money(l.discountRate).compare(money(limit)) > 0)
  if (!over) return ''
  return useApproval(deps.t, ctx, station, 'discount', input.approvalId, __('%{discountRate} iskonto sınırınızı (%{limit}) aşıyor.', { discountRate: over.discountRate, limit }))
}

/** Stok düşümü anındaysa mal hemen çıkar (iş kuralı 3). `deferred`: kayıt depoda tamamlanmak üzere açılır. */
async function deliver(deps: PosDeps, station: Station, row: ReceiptRow, deferred: boolean): Promise<Partial<ReceiptRow>> {
  const settings = await loadSettings(deps.t.settings)
  if (settings.stockTiming !== 'immediate') return {}
  const lots = await deps.s.deliver({
    source: { type: 'pos.receipt', id: row.id, no: row.number },
    warehouseId: station.store.warehouse_id,
    partnerId: row.partner_id ?? station.store.customer_id,
    date: row.sold_on!,
    // Bağlantı kesikken mal müşteriye verilmiştir; stok yetmese de kayıt tutulur.
    allowNegative: settings.allowNegativeStock || row.offline === 1,
    complete: !deferred,
    lines: (await linesOf(deps.t, row.id)).map((l) => ({ id: l.id, variantId: l.variant_id, qty: l.qty, uomCode: l.uom_code })),
  })
  for (const [id, own] of lots) if (own.length) await deps.t.receiptLines.update({ id }, { lots: JSON.stringify(own) })
  return { stock_moved: 1 }
}

async function issueEArchive(deps: PosDeps, station: Station, row: ReceiptRow, input: CheckoutInput): Promise<string> {
  const service = deps.s.earchive()
  if (!service) throw new DomainError(__('Bu kasada yazar kasa tanımlı değil ve e-Belge modülü kurulu değil; satışa mali belge düzenlenemez.'))
  return service.issue({
    receiptId: row.id,
    number: row.number,
    partnerId: row.partner_id ?? station.store.customer_id,
    date: row.sold_on!,
    ...(input.buyer ? { buyer: input.buyer } : {}),
    lines: (await linesOf(deps.t, row.id)).map((l) => ({ code: l.code, name: l.name, qty: l.qty, uomCode: l.uom_code, discountRate: l.discount_rate, taxRate: l.tax_rate, net: l.net, tax: l.tax })),
  })
}

async function ecrRequest(deps: PosDeps, register: RegisterRow, row: ReceiptRow): Promise<EcrRequestDto> {
  const [lines, payments] = await Promise.all([linesOf(deps.t, row.id), paymentsOf(deps.t, row.id)])
  return {
    providerCode: register.ecr_provider,
    deviceId: register.ecr_device_id,
    model: register.ecr_model,
    sale: {
      receiptId: row.id,
      total: row.total!,
      lines: lines.map((l) => ({ name: l.name, qty: l.qty, uomCode: l.uom_code, total: l.total, taxRate: l.tax_rate })),
      payments: payments.map((p) => ({ method: p.method, amount: p.amount })),
    },
  }
}

export function saleCommandHandlers(deps: PosDeps) {
  const { t } = deps
  const begin: CommandHandlerRegistration<CheckoutInput & { deferStock?: boolean }, CheckoutResult> = {
    command: BeginSale,
    access: SELL,
    validate: readCheckout,
    async handle(input, ctx) {
      const station = await stationOf(t, ctx, input.registerId)
      const existing = await t.receipts.lockForUpdate({ offline_uuid: input.uuid })
      if (existing && existing.register_id !== station.register.id) throw new ConflictError(__('Bu satış başka bir kasada açılmış.'))
      const recorded = existing && (existing.status !== 'draft' || existing.ecr_status === 'pending')
      if (recorded && text(sum(input.payments.map((p) => p.amount))) !== existing.total)
        throw new ConflictError(__('Bu satış {total} olarak kaydedilmiş ({number}); farklı tutarla yeniden kaydedilemez.', { total: tl(existing.total!), number: existing.number || __('fiş bekliyor') }))
      if (existing && existing.status !== 'draft') return { receipt: toReceipt(existing) }
      // Cihazdan yanıt alınamadıysa fiş basılmış olabilir: aynı içerik yeniden sorulur, sepet değiştirilemez.
      if (existing?.ecr_status === 'pending') return { receipt: toReceipt(existing), ecr: await ecrRequest(deps, station.register, existing) }

      const shift = await openShiftOf(t, ctx, station)
      const offline = !!input.offlineAt
      const at = offline ? new Date(input.offlineAt!) : ctx.now()
      if (at.getTime() > ctx.now().getTime() + FUTURE_TOLERANCE_MS) throw new ValidationError(__('Satış saati ileride; kasa bilgisayarının saatini düzeltin.'))
      const date = localDate(at)
      const priced = await priceLines(deps, station, input.lines, date, offline)
      const notes = [...priced.notes]
      // Çevrim dışı satış gerçekleşmiştir: sınır aşımı reddedilmez, kontrol için işaretlenir.
      let approvedBy = ''
      if (!offline) approvedBy = await assertDiscount(deps, ctx, station, input)
      else if (input.lines.some((l) => Number(l.discountRate ?? 0) > 0)) {
        const limit = await discountLimitOf(deps, ctx, station)
        if (input.lines.some((l) => money(l.discountRate).compare(money(limit)) > 0)) notes.push(sourceText('İskonto kasiyer sınırını (%{limit}) aşıyor', { limit }))
      }
      const total = text(sum(priced.lines.map((l) => l.total)))
      checkPayments(input.payments, total, station.register.card_account_id)

      const mode = fiscalMode(station.register)
      const typedNo = input.ecrReceiptNo ?? ''
      const limit = await ctx.parameters.require<string | number>(INVOICE_LIMIT_PARAMETER, date)
      if (!input.buyer && money(total).compare(money(String(limit))) >= 0) {
        const message = __('{limit} ve üstü satışta fatura zorunlu; alıcının VKN/TCKN, ad ve adresini girin.', { limit: tl(String(limit)) })
        if (!offline) throw new ValidationError(message, [{ path: 'buyer', message: __('alıcı bilgisi zorunlu') }])
        notes.push(sourceText('Fatura sınırının üstünde, alıcı bilgisi yok'))
      }
      const earchive = !!input.buyer || mode === 'earchive'
      if (!earchive && !typedNo && (mode === 'manual' || offline)) {
        if (!offline) throw new ValidationError(__('Yazar kasanın bastığı fişin numarasını girin.'), [{ path: 'ecrReceiptNo', message: __('zorunlu') }])
        notes.push(sourceText('Yazar kasa fiş numarası girilmedi'))
      }
      const askDevice = !earchive && mode === 'provider' && !typedNo && !offline

      const gifts = await Promise.all(input.payments.map(async (p) => (p.method === 'gift' ? redeem.check(t, date, p.giftCode!, p.amount) : undefined)))
      const row = await writeDraft(
        t,
        ctx,
        { uuid: input.uuid, kind: 'sale', station, shift, at, partnerId: input.partnerId },
        priced.lines,
        input.payments.map((p, i) => paymentDraft(p, gifts[i]?.id)),
        { offline: offline ? 1 : 0, approved_by_id: approvedBy, buyer: input.buyer?.name ?? '', review_note: notes.join('. '), ecr_status: askDevice ? 'pending' : '', ecr_receipt_no: earchive ? '' : typedNo }
      )
      if (askDevice) return { receipt: toReceipt(row), ecr: await ecrRequest(deps, station.register, row) }
      await redeem.apply(t, ctx, await paymentsOf(t, row.id))
      const stock = await deliver(deps, station, row, input.deferStock === true)
      const earchiveNo = earchive ? await issueEArchive(deps, station, row, input) : ''
      const deferred = input.deferStock ? { review_note: [...notes, sourceText('Stok çıkışı depoda tamamlanacak')].join('. ') } : {}
      return { receipt: toReceipt(await markPaid(t, ctx, row, { ...stock, ...deferred, earchive_no: earchiveNo })) }
    },
  }

  const readId = (r: InputReader) => r.text('id', { required: true, pattern: ID }) ?? ''
  const pending = async (ctx: HandlerContext, id: string) => {
    const row = await requireReceipt(t, id)
    const station = await stationOf(t, ctx, row.register_id!)
    return { row, station }
  }
  const complete: CommandHandlerRegistration<{ id: string; ecrReceiptNo: string }, ReceiptDto> = {
    command: CompleteSale,
    access: SELL,
    validate(input) {
      const r = new InputReader(input)
      const value = { id: readId(r), ecrReceiptNo: r.text('ecrReceiptNo', { required: true, max: 30 }) ?? '' }
      r.done()
      return value
    },
    async handle({ id, ecrReceiptNo }, ctx) {
      const { row, station } = await pending(ctx, id)
      if (row.status !== 'draft') return toReceipt(row)
      if (row.ecr_status !== 'pending') throw new ConflictError(__('Bu satış cihaz yanıtı beklemiyor.'))
      await redeem.apply(t, ctx, await paymentsOf(t, row.id))
      const stock = await deliver(deps, station, row, false)
      return toReceipt(await markPaid(t, ctx, row, { ...stock, ecr_receipt_no: ecrReceiptNo, ecr_status: 'printed', review_note: '' }))
    },
  }
  const fail: CommandHandlerRegistration<{ id: string; message: string; uncertain?: boolean }, void> = {
    command: FailSale,
    access: SELL,
    validate(input) {
      const r = new InputReader(input)
      const value = { id: readId(r), message: r.text('message', { required: true, max: 500 }) ?? '', uncertain: r.bool('uncertain') ?? false }
      r.done()
      return value
    },
    async handle({ id, message, uncertain }, ctx) {
      const { row, station } = await pending(ctx, id)
      if (row.status !== 'draft') return
      const ecr_status = uncertain ? 'pending' : 'failed'
      await t.receipts.update({ id }, { ecr_status, review_note: message, updated_at: ctx.now().toISOString() })
      ctx.audit.resource(RECEIPT_RESOURCE, id, { ecrStatus: { before: row.ecr_status, after: ecr_status } })
      await alert(ctx, managerAndTechnical(station.store), {
        kind: 'pos.ecr-failed',
        title: sourceText('{name}: yazar kasa fişi basılamadı', { name: station.register.name }),
        body: sourceText('{message} {number} numaralı satış tamamlanmadı.', { message, number: row.number }),
        link: `/pos/registers/${station.register.id}`,
      })
    },
  }

  const park: CommandHandlerRegistration<ParkInput, ReceiptDto> = {
    command: ParkSale,
    access: SELL,
    validate(input) {
      const r = new InputReader(input)
      const partnerId = r.text('partnerId', { pattern: ID })
      const note = r.text('note', { max: 200 })
      const value = { uuid: readUuid(r), registerId: readRegister(r), lines: each(r, input, 'lines', readCartLine), ...(partnerId ? { partnerId } : {}), ...(note ? { note } : {}) }
      r.done()
      return value
    },
    async handle(input, ctx) {
      const station = await stationOf(t, ctx, input.registerId)
      const shift = await openShiftOf(t, ctx, station)
      const existing = await t.receipts.findOne({ offline_uuid: input.uuid })
      if (existing?.ecr_status === 'pending') throw new ConflictError(__('Satış yazar kasanın yanıtını bekliyor; önce ödemeyi yeniden deneyin.'))
      const { lines } = await priceLines(deps, station, input.lines, localDate(ctx.now()), true)
      return toReceipt(await writeDraft(t, ctx, { uuid: input.uuid, kind: 'sale', station, shift, at: ctx.now(), partnerId: input.partnerId }, lines, [], { notes: input.note ?? '' }))
    },
  }
  const discard: CommandHandlerRegistration<{ id: string }, void> = {
    command: DiscardParked,
    access: SELL,
    validate(input) {
      const r = new InputReader(input)
      const id = readId(r)
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const { row } = await pending(ctx, id)
      if (row.status !== 'draft') throw new ConflictError(__('Yalnızca askıdaki satış silinir.'))
      if (row.ecr_status === 'pending') throw new ConflictError(__('Satış yazar kasanın yanıtını bekliyor; cihazda fiş basılmış olabilir. Önce ödemeyi yeniden deneyin.'))
      await t.receiptLines.delete({ receipt_id: id })
      await t.payments.delete({ receipt_id: id })
      await ctx.customFields.remove(RECEIPT_RESOURCE, id)
      await t.receipts.delete({ id })
      ctx.audit.resource(RECEIPT_RESOURCE, id, { status: { before: 'draft', after: 'deleted' } })
    },
  }
  const late: CommandHandlerRegistration<{ registerId: string; count: number; oldest: string }, void> = {
    command: ReportLateSync,
    access: SELL,
    validate(input) {
      const r = new InputReader(input)
      const value = { registerId: readRegister(r), count: r.int('count', { required: true, min: 1 }) ?? 0, oldest: r.text('oldest', { required: true, pattern: /^\d{4}-\d{2}-\d{2}T/ }) ?? '' }
      r.done()
      return value
    },
    async handle({ registerId, count, oldest }, ctx) {
      const { register, store } = await stationOf(t, ctx, registerId)
      const at = new Date(oldest)
      if (Number.isNaN(at.getTime())) throw new NotFoundError(__('Satış saati okunamadı.'))
      await alert(ctx, technical(store), {
        kind: 'pos.late-sync',
        title: sourceText('{name}: çevrim dışı satışlar geç aktarıldı', { name: register.name }),
        body: sourceText('{count} satış bir saatten uzun bekledi; en eskisi {reverse} {at}. Kasanın bağlantısını kontrol edin.', { count, reverse: localDate(at).split('-').reverse().join('.'), at: clockText(at) }),
        link: `/pos/registers/${register.id}`,
      })
    },
  }
  return [begin, complete, fail, park, discard, late]
}
const clockText = (at: Date) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', timeStyle: 'short' }).format(at)
