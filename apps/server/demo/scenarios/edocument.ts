/** e-Belge: test entegratörüyle giden fatura, irsaliye ve gelen kutusu. Belge GİB'e gitmez. */
import * as edocument from '@atlas/addon-edocument/contracts'
import * as finance from '@atlas/addon-finance/contracts'
import * as stock from '@atlas/addon-stock/contracts'
import type { Demo } from '../demo.ts'
import { postInvoice, sell, invoiceSale, moveGoods } from '../trade.ts'

export async function edocuments(d: Demo): Promise<void> {
  const { w, partners, company } = d
  await w.at(-122, '08:30')
  for (const [kind, prefix] of [['efatura', 'KZY'], ['earsiv', 'KZA'], ['eirsaliye', 'KZI']] as const)
    for (const year of new Set([w.day(-122), w.day()].map((x) => Number(x.slice(0, 4))))) await w.run(edocument.CreateSeries, { kind, prefix, year })
  const settings = await w.ask(edocument.GetEDocumentSettings, {})
  await w.run(edocument.UpdateEDocumentSettings, {
    version: settings.version,
    efaturaSince: w.day(-122),
    earsivSince: w.day(-122),
    eirsaliyeSince: w.day(-122),
    defaultProfile: 'TICARIFATURA',
    autoSend: true,
    senderCity: 'İstanbul',
    senderDistrict: 'Tuzla',
    inboxUserIds: [w.user('finans'), w.user('muhasebe')],
  })
  await w.work()

  const service = async (partnerId: string, description: string, price: string, notes: string) => {
    const draft = await w.run(finance.CreateInvoice, { partnerId, invoiceDate: w.day(w.time.nowOffset), notes, lines: [{ description, qty: '1', unitPrice: price, taxIds: [company.vat20], accountRole: 'service' }] }, 'finans')
    return postInvoice(d, draft.id)
  }
  // Alıcının reddettiği ticari fatura
  await w.at(-9)
  await service(partners.akdeniz, 'Yıllık bakım anlaşması', '18000', 'Sözleşme no BK-14 [test:red]')
  // Entegratörün kabul etmediği belge: düzeltilip yeniden gönderilmeyi bekler
  await w.at(-3)
  await service(partners.bilim, 'Sınıf mobilyası keşif hizmeti', '7500', 'Keşif 12 [test:kalici-hata]')
  // Özel kişiye e-Arşiv
  await w.at(-13)
  const desk = await sell(d, partners.ayse, [['masa', 1], ['koltukGri', 1], ['lamba', 1]])
  await moveGoods(d, 'sales.order', desk.id)
  await invoiceSale(d, desk.id)
  // Aracı yazılmadan çıkan sevk: e-İrsaliyesi hatada bekler, plaka ve sürücü girilip yeniden gönderilir
  await w.at(-2, '15:00')
  const urgent = await sell(d, partners.bilim, [['lamba', 4]])
  for (const t of await w.ask(stock.ListTransfersBySource, { type: 'sales.order', id: urgent.id })) await w.run(stock.ValidateTransfer, { id: t.id }, 'depo')
  await w.work()
  // Durumlar entegratörden sorulur
  await w.at(-2, '18:00')
  await w.work('edocument.poll-documents')
  await w.at(0, '08:15')
  await w.work('edocument.sync-inbox')
}
