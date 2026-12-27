/** Kapatma satırlarının gösterimi (fatura, tahsilat/ödeme ve cari ekranları). */
import { __ } from '@atlas/kernel'
import type { InvoiceTypeDto, SettlementDto } from '../../contracts/index.ts'
import { dmy, trMoney } from './form-errors.ts'

/** Fatura kaydının adresi: iade, tarafının ekranındadır. */
export const invoiceHref = (id: string, type: InvoiceTypeDto | null) =>
  `/finance/${type && !type.startsWith('sale') ? 'bills' : 'invoices'}/${id}`

/** `ownId` verilirse yalnızca karşı belge gösterilir. */
export function settlementRows(rows: readonly SettlementDto[], ownId?: string) {
  return rows.map((s) => {
    const others = [s.debit, s.credit].filter((d) => d.docId !== ownId)
    return {
      id: s.id,
      docs: others.map((d) => d.docNo).join(' / '),
      date: dmy(s.date),
      amount: `${trMoney(s.amount)} ${s.currencyCode}`,
      fx: Number(s.fxDiff) ? `${trMoney(s.fxDiff)} TRY` : '',
      how: s.auto ? __('Otomatik') : __('Elle'),
    }
  })
}
