/**
 * İade edilebilir miktar (Modül Kitapçığı finance, iş kuralı 5): asıl fatura satırının miktarından,
 * iptal edilmemiş iade faturalarındaki miktarlar düşülür. Taslak iade de miktarı ayırır; böylece iki
 * taslak birlikte asıl miktarı aşamaz.
 */
import { DomainError, ValidationError, type Quantity } from '@atlas/kernel'
import { InputReader, type InputIssue } from '@atlas/sdk'
import type { ReturnLineInput } from '../contracts/index.ts'
import { qty, qtyText } from '../domain/invoice.ts'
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
  if (!invoice) throw new DomainError('İadenin asıl faturası bulunamadı.')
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
    r.issues.push({ path: 'lines', message: 'liste olmalı' })
    return undefined
  }
  return raw.map((item, i) => {
    const l = new InputReader(item)
    const line = {
      lineId: l.text('lineId', { required: true, max: 64 }) ?? '',
      qty: (l.text('qty', { required: true, pattern: QTY, patternMessage: 'en çok 3 ondalıklı sayı' }) ?? '').replace(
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
      issues.push({ path: `lines.${i}.lineId`, message: max ? 'satır iki kez verildi' : 'asıl faturada böyle satır yok' })
      return
    }
    if (qty(w.qty).compare(max) > 0)
      issues.push({ path: `lines.${i}.qty`, message: `en çok ${qtyText(max)} iade edilebilir` })
    chosen.set(w.lineId, w.qty)
  })
  if (issues.length) throw new ValidationError('İade miktarları geçersiz.', issues)
  const out = origin.lines.flatMap((l) => {
    const q = chosen.get(l.id)
    return q && !qty(q).isZero() ? [{ ...lineInput(l), qty: q, returnOfLineId: l.id }] : []
  })
  if (out.length) return out
  if (input) throw new ValidationError('En az bir satırda iade miktarı girin.', [{ path: 'lines', message: 'boş' }])
  throw new DomainError('Faturanın tamamı için iade faturası açılmış; önce taslak iadeyi silin veya iadeyi iptal edin.')
}
