/** Perakende satış · Fişler: liste, fiş ayrıntısı, iptal ve çıktı. Fişi kasa ekranı açar; burada not ve ek bilgiler değişir. */
import { __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetReceipt,
  GetReceiptCustomFields,
  GetReceiptDetail,
  PageReceipts,
  PaymentMethodOptions,
  ReceiptKindOptions,
  ReceiptStatusOptions,
  UpdateReceipt,
  type ReceiptDetailDto,
  type ReceiptStatus,
} from '../../../contracts/index.ts'
import { voidReceipt } from '../../../application/checkout.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { dmy, labelOf, money, qty, rate } from '../format.ts'
import { posNames } from '../names.ts'

const PREFIX = 'receipts'
const BADGE: Readonly<Record<ReceiptStatus, string>> = { draft: 'warning', paid: 'success', returned: 'info', voided: 'danger' }
const badge = (status: ReceiptStatus | null) => ({ text: labelOf(ReceiptStatusOptions, status), variant: status ? BADGE[status] : 'neutral' })

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetReceiptCustomFields, {})
  if (!definitions.length) return undefined
  const body = ctx.body.custom && typeof ctx.body.custom === 'object' ? (ctx.body.custom as Record<string, unknown>) : {}
  return Object.fromEntries(
    definitions.map((d) => {
      const raw = body[d.code]
      if (d.type === 'multiselect') return [d.code, Array.isArray(raw) ? raw : raw ? [raw] : []]
      return [d.code, Array.isArray(raw) ? raw.at(-1) : (raw ?? null)]
    })
  )
}

async function customSection(ctx: HttpRequestContext, id: string | undefined, given: Record<string, unknown> | undefined, failure: FormFailure | undefined) {
  const { definitions, values } = await ctx.queries.ask(GetReceiptCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [names, canExport] = await Promise.all([posNames(ctx), ctx.can('pos.receipt.export')])
  const fields = [
    { value: 'number', label: __('Fiş no') },
    { value: 'kind', label: __('Tür'), options: [...ReceiptKindOptions] },
    { value: 'status', label: __('Durum'), options: [...ReceiptStatusOptions] },
    { value: 'registerId', label: __('Kasa'), options: [...names.registers] },
    { value: 'storeId', label: __('Mağaza'), options: [...names.stores] },
    { value: 'cashierId', label: __('Kasiyer'), options: [...names.cashiers] },
    { value: 'soldOn', label: __('Tarih') },
    { value: 'shift', label: __('Vardiya no') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageReceipts, { grid })
  return respond.view('pos::receipts/index', {
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      status: badge(d.status),
      cells: [d.number, labelOf(ReceiptKindOptions, d.kind), `${dmy(d.soldOn)} ${d.soldAt.slice(0, 5)}`.trim(), labelOf(names.registers, d.registerId), labelOf(names.stores, d.storeId), labelOf(names.cashiers, d.cashierId), money(d.total)],
    })),
    links: { export: canExport ? ctx.url(`${PREFIX}.export`) : '', show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

const linesOf = (d: ReceiptDetailDto) =>
  d.lines.map((l) => ({ name: l.name, qty: `${qty(l.qty)} ${l.uomCode}`, unitPrice: money(l.unitPrice), discount: Number(l.discount) ? `${money(l.discount)} (%${qty(l.discountRate)})` : '', tax: rate(l.taxRate), total: money(l.total) }))
const paymentsOf = (d: ReceiptDetailDto) =>
  d.payments.map((p) => ({
    method: labelOf(PaymentMethodOptions, p.method),
    amount: money(p.amount),
    detail: [p.tendered && Number(p.tendered) > Number(p.amount) ? __('Alınan {tendered}, para üstü {amount}', { tendered: money(p.tendered), amount: money(String(Number(p.tendered) - Number(p.amount))) }) : '', p.cardLast4 && __('Kart sonu {cardLast4}', { cardLast4: p.cardLast4 }), p.authCode && __('Onay {authCode}', { authCode: p.authCode })].filter(Boolean).join(' · '),
  }))
const totalsOf = (d: ReceiptDetailDto) => [
  { label: __('Matrah (TL)'), value: money(d.subtotal) },
  ...(Number(d.discountTotal) ? [{ label: __('İskonto (TL)'), value: money(d.discountTotal) }] : []),
  { label: __('KDV (TL)'), value: money(d.taxTotal) },
  { label: __('Toplam (TL)'), value: money(d.total) },
]

async function render(ctx: HttpRequestContext, extra: { failure?: FormFailure; saved?: string; notes?: string; custom?: Record<string, unknown> | undefined }, status?: number): Promise<HttpResponse> {
  const d = await ctx.queries.ask(GetReceiptDetail, { id: ctx.params.id! })
  const [names, canUpdate, canVoid, canShift] = await Promise.all([posNames(ctx), ctx.can('pos.receipt.update'), ctx.can('pos.terminal.void'), ctx.can('pos.shift.read')])
  const show = (id: string) => ctx.url(`${PREFIX}.show`, { id })
  return respond.view(
    'pos::receipts/show',
    {
      record: d,
      status: badge(d.status),
      kind: labelOf(ReceiptKindOptions, d.kind),
      facts: [
        { label: __('Tarih'), value: `${dmy(d.soldOn)} ${d.soldAt.slice(0, 5)}` },
        { label: __('Mağaza'), value: d.storeName },
        { label: __('Kasa'), value: d.registerName },
        { label: __('Kasiyer'), value: d.cashierName },
        ...(d.partnerName ? [{ label: __('Müşteri'), value: d.partnerName }] : []),
        ...(d.approvedById ? [{ label: __('Onaylayan'), value: labelOf(names.cashiers, d.approvedById) || __('Mağaza müdürü') }] : []),
      ],
      fiscal: [
        ...(d.ecrReceiptNo ? [{ label: __('Yazar kasa fiş no'), value: d.ecrReceiptNo }] : []),
        ...(d.earchiveNo ? [{ label: __('e-Arşiv no'), value: d.earchiveNo }] : []),
        ...(d.buyer ? [{ label: __('Fatura alıcısı'), value: d.buyer }] : []),
        ...(d.offline ? [{ label: __('Bağlantı kesikken satıldı'), value: 'Evet' }] : []),
      ],
      totals: totalsOf(d),
      lines: linesOf(d),
      payments: paymentsOf(d),
      notes: extra.notes ?? d.notes,
      editable: canUpdate,
      customFields: await customSection(ctx, d.id, extra.custom, extra.failure),
      failure: extra.failure,
      saved: extra.saved,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: ctx.url(`${PREFIX}.update`, { id: d.id }),
        print: ctx.url(`${PREFIX}.print`, { id: d.id }),
        cancel: d.voidable && canVoid ? ctx.url(`${PREFIX}.void`, { id: d.id }) : '',
        related: [
          ...(d.originalId ? [{ label: __('Asıl fiş {originalNumber}', { originalNumber: d.originalNumber }), href: show(d.originalId) }] : []),
          ...d.returns.map((r) => ({ label: __('İade {number} ({total} TL)', { number: r.number, total: money(r.total) }), href: show(r.id) })),
          ...(d.shiftId && canShift ? [{ label: __('Vardiya'), href: ctx.url('shifts.show', { id: d.shiftId }) }] : []),
        ],
      },
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => render(ctx, ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : ctx.query.voided === '1' ? { saved: __('Fiş iptal edildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetReceipt, { id: ctx.params.id! })
  const notes = str(ctx.body.notes)
  const custom = await customInput(ctx)
  try {
    await ctx.commands.dispatch(UpdateReceipt, { id: record.id, version: Number(ctx.body.version) || record.version, notes, ...(custom ? { custom } : {}) })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return render(ctx, { failure: formFailure(error), notes, custom }, 422)
  }
}

export async function voidIt(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    await voidReceipt(ctx, { id, reason: str(ctx.body.reason) })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id })}?voided=1`)
  } catch (error) {
    return render(ctx, { failure: formFailure(error) }, 422)
  }
}

/** Müşteriye verilen bilgi fişi; mali belge yazar kasa fişi ya da e-Arşiv faturadır. */
export async function print(ctx: HttpRequestContext): Promise<HttpResponse> {
  const d = await ctx.queries.ask(GetReceiptDetail, { id: ctx.params.id! })
  return respond.view('pos::receipts/print', {
    record: d,
    title: labelOf(ReceiptKindOptions, d.kind),
    when: `${dmy(d.soldOn)} ${d.soldAt.slice(0, 5)}`,
    lines: linesOf(d),
    payments: paymentsOf(d),
    totals: totalsOf(d),
    back: ctx.url(`${PREFIX}.show`, { id: d.id }),
  })
}
