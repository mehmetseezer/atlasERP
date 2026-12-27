/**
 * İade edilebilir miktar (Modül Kitapçığı finance, iş kuralı 5): asıl fatura satırının miktarından,
 * iptal edilmemiş iade faturalarındaki miktarlar düşülür. Taslak iade de miktarı ayırır; böylece iki
 * taslak birlikte asıl miktarı aşamaz.
 */
import { DomainError, ValidationError, type Quantity, __ } from '@atlas/kernel'
import { InputReader, type InputIssue } from '@atlas/sdk'
import type { ReturnLineInput, SourceReturnInput } from '../contracts/index.ts'
import { qty, qtyText, type InvoiceType } from '../domain/invoice.ts'
import type { FinanceDeps } from './deps.ts'
import { QTY, lineInput, type BuildLineInput } from './lines.ts'
import type { InvoiceLineRow, InvoiceRow } from './rows.ts'

/** Asıl fatura ve satırları. */
export interface ReturnOrigin {
  readonly invoice: InvoiceRow
  readonly lines: readonly InvoiceLineRow[]
}

export async function loadOrigin(deps: FinanceDeps, invoiceId: string, lock = false): Promise<ReturnOrigin> {
  const invoice = lock
    ? await deps.t.invoices.lockForUpdate({ id: invoiceId })
    : await deps.t.invoices.findOne({ id: invoiceId })
  if (!invoice) throw new DomainError(__('İadenin asıl faturası bulunamadı.'))
  const lines = await deps.t.invoiceLines.find({ invoice_id: invoiceId }, { orderBy: [['sequence', 'asc']] })
  return { invoice, lines }
}

/** Faturanın iptal edilmemiş iadeleri. */
export const activeReturns = async (deps: FinanceDeps, invoiceId: string) =>
  (
    await deps.t.invoices.find(
      { return_of_invoice_id: invoiceId },
      {
        orderBy: [
          ['invoice_date', 'asc'],
          ['created_at', 'asc'],
        ],
      }
    )
  ).filter((r) => r.status !== 'cancelled')

/** Asıl satır başına kalan miktar; `excludeId` düzenlenen iadenin kendisidir. */
export async function returnableQty(
  deps: FinanceDeps,
  origin: ReturnOrigin,
  excludeId?: string
): Promise<Map<string, Quantity>> {
  const left = new Map(origin.lines.map((l) => [l.id, qty(l.qty)]))
  for (const r of await activeReturns(deps, origin.invoice.id)) {
    if (r.id === excludeId) continue
    for (const l of await deps.t.invoiceLines.find({ invoice_id: r.id })) {
      const before = l.return_of_line_id ? left.get(l.return_of_line_id) : undefined
      if (before) left.set(l.return_of_line_id!, before.subtract(qty(l.qty)))
    }
  }
  return left
}

/** `[{ lineId, qty }]`; sıfır miktarlı satır iadeye girmez. */
export function readReturnLines(r: InputReader, raw: unknown): ReturnLineInput[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) {
    r.issues.push({ path: 'lines', message: __('liste olmalı') })
    return undefined
  }
  return raw.map((item, i) => {
    const l = new InputReader(item)
    const line = {
      lineId: l.text('lineId', { required: true, max: 64 }) ?? '',
      qty: (l.text('qty', { required: true, pattern: QTY, patternMessage: __('en çok 3 ondalıklı sayı') }) ?? '').replace(
        ',',
        '.'
      ),
    }
    r.absorb(`lines.${i}`, l)
    return line
  })
}

/**
 * İade satırlarını asıl satırlardan kurar: fiyat, iskonto, vergi, tevkifat ve kaynak bağı asıl
 * faturadaki gibidir, yalnızca miktar seçilir. Miktar verilmezse kalanın tamamı iade edilir.
 */
export async function buildReturnLines(
  deps: FinanceDeps,
  origin: ReturnOrigin,
  input: readonly ReturnLineInput[] | undefined,
  excludeId?: string
): Promise<BuildLineInput[]> {
  const left = await returnableQty(deps, origin, excludeId)
  const wanted = input ?? origin.lines.map((l) => ({ lineId: l.id, qty: qtyText(left.get(l.id)!) }))
  const issues: InputIssue[] = []
  const chosen = new Map<string, string>()
  wanted.forEach((w, i) => {
    const max = left.get(w.lineId)
    if (!max || chosen.has(w.lineId)) {
      issues.push({ path: `lines.${i}.lineId`, message: max ? __('satır iki kez verildi') : __('asıl faturada böyle satır yok') })
      return
    }
    if (qty(w.qty).compare(max) > 0)
      issues.push({ path: `lines.${i}.qty`, message: __('en çok {max} iade edilebilir', { max: qtyText(max) }) })
    chosen.set(w.lineId, w.qty)
  })
  if (issues.length) throw new ValidationError(__('İade miktarları geçersiz.'), issues)
  const out = origin.lines.flatMap((l) => {
    const q = chosen.get(l.id)
    return q && !qty(q).isZero() ? [{ ...lineInput(l), qty: q, returnOfLineId: l.id }] : []
  })
  if (out.length) return out
  if (input) throw new ValidationError(__('En az bir satırda iade miktarı girin.'), [{ path: 'lines', message: __('boş') }])
  throw new DomainError(__('Faturanın tamamı için iade faturası açılmış; önce taslak iadeyi silin veya iadeyi iptal edin.'))
}

/** Kaynak iade belgesinin dağıtımı: asıl fatura başına iade edilecek satırlar. */
export interface SourceReturnPlan {
  /** İade belgesinden açılmış iade faturaları (iptal dahil) */
  readonly invoices: readonly InvoiceRow[]
  readonly parts: ReadonlyArray<{ readonly origin: ReturnOrigin; readonly lines: readonly ReturnLineInput[] }>
  /** İade miktarının faturası açılmamış kısmı var mı */
  readonly pending: boolean
}

const minQty = (a: Quantity, b: Quantity) => (a.compare(b) <= 0 ? a : b)

/**
 * İade belgesinin miktarını siparişin kesinleşmiş faturalarına en eskisinden başlayarak dağıtır.
 * Doğrudan faturadan (iade belgesiz) açılmış iadeler de siparişin iadelerinden düşülür; böylece aynı
 * iade iki kez faturalanmaz. `lock`: asıl faturalar kilitlenip miktarlar kilit altında okunur.
 */
export async function planSourceReturn(
  deps: FinanceDeps,
  types: { readonly type: InvoiceType; readonly returnType: InvoiceType },
  input: SourceReturnInput,
  lock = false
): Promise<SourceReturnPlan> {
  const bySource = { source_module: input.order.module, source_type: input.order.type, source_id: input.order.id }
  const load = async (type: InvoiceType) => {
    const ids = new Set((await deps.t.invoiceLines.find(bySource)).map((l) => l.invoice_id))
    const rows = await Promise.all([...ids].map((id) => deps.t.invoices.findOne({ id })))
    return rows
      .filter((r): r is InvoiceRow => r?.type === type)
      .sort((a, b) => `${a.invoice_date} ${a.created_at} ${a.id}`.localeCompare(`${b.invoice_date} ${b.created_at} ${b.id}`))
  }
  const origins: ReturnOrigin[] = []
  for (const r of await load(types.type)) {
    const origin = await loadOrigin(deps, r.id, lock)
    if (origin.invoice.status === 'posted') origins.push(origin)
  }
  const invoices = (
    await deps.t.invoices.find(
      { source_module: input.source.module, source_type: input.source.type, source_id: input.source.id },
      { orderBy: [['created_at', 'asc']] }
    )
  ).filter((r) => r.type === types.returnType)

  const own = new Map<string, Quantity>()
  const all = new Map<string, Quantity>()
  const add = (m: Map<string, Quantity>, l: InvoiceLineRow) =>
    m.set(l.source_line_id, (m.get(l.source_line_id) ?? qty('0')).add(qty(l.qty)))
  const ownIds = new Set(invoices.map((r) => r.id))
  for (const r of await load(types.returnType)) {
    if (r.status === 'cancelled') continue
    for (const l of await deps.t.invoiceLines.find({ ...bySource, invoice_id: r.id })) {
      add(all, l)
      if (ownIds.has(r.id)) add(own, l)
    }
  }

  const need = new Map<string, Quantity>()
  for (const l of input.lines) {
    const left = minQty(
      qty(l.qty).subtract(own.get(l.lineId) ?? qty('0')),
      qty(l.returnedQty).subtract(all.get(l.lineId) ?? qty('0'))
    )
    if (!left.isNegative() && !left.isZero()) need.set(l.lineId, left)
  }
  const pending = need.size > 0
  const uom = new Map(input.lines.map((l) => [l.lineId, l.uomCode ?? '']))
  const parts: Array<{ origin: ReturnOrigin; lines: ReturnLineInput[] }> = []
  for (const origin of origins) {
    const left = await returnableQty(deps, origin)
    const lines: ReturnLineInput[] = []
    for (const l of origin.lines) {
      if (l.source_type !== input.order.type || l.source_id !== input.order.id) continue
      const wanted = need.get(l.source_line_id)
      const unit = uom.get(l.source_line_id)
      if (!wanted || (unit && unit !== l.uom_code)) continue
      const take = minQty(wanted, left.get(l.id)!)
      if (take.isNegative() || take.isZero()) continue
      lines.push({ lineId: l.id, qty: qtyText(take) })
      need.set(l.source_line_id, wanted.subtract(take))
    }
    if (lines.length) parts.push({ origin, lines })
  }
  return { invoices, parts, pending }
}

/** `[{ lineId, qty, returnedQty, uomCode }]`: kaynak iade belgesinin satırları. */
export function readSourceReturnLines(r: InputReader, raw: unknown): SourceReturnInput['lines'] {
  if (!Array.isArray(raw) || !raw.length) {
    r.issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
    return []
  }
  const seen = new Set<string>()
  return raw.map((item, i) => {
    const l = new InputReader(item)
    const amount = (key: string) =>
      l.text(key, { required: true, pattern: QTY, patternMessage: __('en çok 3 ondalıklı sayı') }) ?? ''
    const lineId = l.text('lineId', { required: true, max: 64 }) ?? ''
    const uomCode = l.text('uomCode', { max: 10 })
    const line = {
      lineId,
      qty: amount('qty').replace(',', '.'),
      returnedQty: amount('returnedQty').replace(',', '.'),
      ...(uomCode ? { uomCode } : {}),
    }
    if (seen.has(lineId)) l.issues.push({ path: 'lineId', message: __('satır iki kez verildi') })
    seen.add(lineId)
    r.absorb(`lines.${i}`, l)
    return line
  })
}
