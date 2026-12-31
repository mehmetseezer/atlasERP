/** Açılış: sermaye, kasa ve ilk stok. Demo, dönemin başında çalışan bir şirketi devralır. */
import * as accounting from '@atlas/addon-accounting/contracts'
import * as finance from '@atlas/addon-finance/contracts'
import * as stock from '@atlas/addon-stock/contracts'
import type { Demo } from '../demo.ts'
import type { ProductKey } from '../setup/catalog.ts'

const STOCK: ReadonlyArray<readonly [ProductKey, qty: number, cost: number]> = [
  ['sunta', 180, 1120], ['ayak', 90, 900], ['vida', 400, 62], ['ray', 220, 175], ['kenar', 1500, 8.5],
  ['masa', 34, 2650], ['toplanti', 6, 6300], ['keson', 40, 1920], ['dolap', 18, 3450],
  ['koltukSiyah', 45, 4150], ['koltukGri', 20, 4150], ['lamba', 60, 630], ['organizer', 150, 138], ['bicak', 4, 2050], ['rulman', 12, 300],
]

const CLEANER = { old: { qty: 40, cost: 55 }, fresh: { qty: 120, cost: 58 } }

export async function opening({ w, company, catalog }: Demo): Promise<void> {
  await w.at(-122, '09:00')
  const cash = async (amount: string, description: string, target: Partial<finance.CashEntryInput>) => {
    const entry = await w.run(finance.CreateCashEntry, { type: 'in', date: w.day(-122), amount, description, purpose: 'capital', ...target }, 'finans')
    await w.act(finance.PostCashEntry, entry, {}, 'finans')
  }
  await cash('9500000', 'Açılış bakiyesi, banka', { bankAccountId: company.bank })
  await cash('60000', 'Açılış bakiyesi, merkez kasa', { cashboxId: company.cashbox })
  await cash('15000', 'Açılış bakiyesi, mağaza kasası', { cashboxId: company.storeCashbox })

  const receive = async (warehouseId: string, lines: stock.TransferLineInput[], lot?: { code: string; expiryDate: string }) => {
    const t = await w.run(stock.CreateTransfer, { type: 'receipt', warehouseId, scheduledDate: w.day(-122), notes: 'Açılış stoku', lines })
    const confirmed = await w.run(stock.ConfirmTransfer, { id: t.id })
    await w.run(stock.ValidateTransfer, { id: t.id, ...(lot ? { lines: confirmed.lines.map((l) => ({ lineId: l.id, qtyDone: l.qtyDemand, lots: [{ ...lot, qty: l.qtyDemand }] })) } : {}) })
  }
  await receive(catalog.warehouses.main, STOCK.map(([key, qty, cost]) => ({ variantId: catalog.variants[key], qty: String(qty), unitCost: String(cost) })))
  // Son kullanma tarihi yaklaşan lot: stok uyarısı ve "önce süresi dolan çıkar" kuralı burada görülür
  await receive(catalog.warehouses.store, [{ variantId: catalog.variants.temizleyici, qty: String(CLEANER.old.qty), unitCost: String(CLEANER.old.cost) }], { code: 'TMZ-ESKI', expiryDate: w.day(35) })
  await receive(catalog.warehouses.store, [{ variantId: catalog.variants.temizleyici, qty: String(CLEANER.fresh.qty), unitCost: String(CLEANER.fresh.cost) }], { code: 'TMZ-YENI', expiryDate: w.day(420) })

  // Banka ve kasa fişleri 501'e yazıldı; devralınan stok, makine, araç ve demirbaş da sermayeye karşılıktır.
  // Açılış stoku kendiliğinden fişe dönmez (ADR-0034): 153'e stok değeri kadar burada yazılır.
  const goods = [...STOCK.map(([, qty, cost]) => qty * cost), ...Object.values(CLEANER).map((c) => c.qty * c.cost)].reduce((a, b) => a + b, 0)
  const [cashIn, machines, vehicles, fixtures] = [9_575_000, 1_450_000, 1_180_000, 163_000]
  const entry = await w.run(accounting.CreateJournalEntry, {
    type: 'opening',
    date: w.day(-122),
    description: 'Ortakların koyduğu sermaye',
    lines: [
      { accountCode: '501', debit: String(cashIn) },
      { accountCode: '153', debit: goods.toFixed(2) },
      { accountCode: '253', debit: String(machines) },
      { accountCode: '254', debit: String(vehicles) },
      { accountCode: '255', debit: String(fixtures) },
      { accountCode: '500', credit: (cashIn + goods + machines + vehicles + fixtures).toFixed(2) },
    ],
  }, 'muhasebe')
  await w.act(accounting.PostJournalEntry, entry, {}, 'muhasebe')
}
