/** Sabit kıymet: faturadan karta, amortisman, zimmet, bakımla uzayan ömür, sayım ve satış. */
import * as assets from '@atlas/addon-assets/contracts'
import type { Demo } from '../demo.ts'
import { expenseBill, settle } from '../trade.ts'

export async function assetLife(d: Demo): Promise<void> {
  const { w } = d
  await w.at(-121, '15:00')
  await w.run(assets.LoadDefaultClasses, {})
  const classes = new Map((await w.ask(assets.ListClasses, {})).map((c) => [c.code, c.id]))
  const places: Record<string, string> = {}
  for (const [code, name] of [['FBR', 'Fabrika'], ['OFS', 'Merkez ofis'], ['MGZ', 'Kadıköy mağazası']] as const) places[code] = (await w.run(assets.CreateLocation, { code, name })).id

  const card = async (code: string, name: string, type: string, cost: string, place: string, user: string, more: Partial<assets.AssetInput> = {}) => {
    const date = w.day(w.time.nowOffset)
    const asset = await w.run(assets.CreateAsset, { code, name, classId: classes.get(type)!, acquisitionDate: date, inServiceDate: date, acquisitionCost: cost, locationId: places[place]!, custodianUserId: w.user(user), costCenter: place === 'FBR' ? 'URT' : place === 'MGZ' ? 'STS' : 'YNT', barcode: `DMB-${code}`, ...more })
    await w.act(assets.CommissionAsset, asset)
    return asset.id
  }
  await card('SK-001', 'Panel ebatlama makinesi', 'MAKINE', '1450000', 'FBR', 'uretim', { serialNo: 'PE32-1187' })
  await card('SK-002', 'Kamyonet 34 DMO 101', 'KAMYONET', '1180000', 'FBR', 'surucu', { prorata: true })
  const laptop = await card('SK-003', 'Dizüstü bilgisayar NB-0418', 'BILGISAYAR', '46000', 'OFS', 'temsilci', { serialNo: 'NB-0418' })
  await card('SK-004', 'Mağaza teşhir rafları', 'MOBILYA', '96000', 'MGZ', 'magaza')

  await card('SK-006', 'Barkod okuyucu el terminali', 'BILGISAYAR', '21000', 'FBR', 'depo')

  // Alış faturasından gelen kıymet: fatura satırı kart açılmasını bekler
  await w.at(-77, '11:00')
  const machine = await expenseBill(d, 'makine', 'Kenar bantlama makinesi KB-500', 640_000, 'asset')
  const waiting = async (text: string) => (await w.ask(assets.ListPendingAcquisitions, {})).find((p) => p.description.includes(text) && p.status === 'pending')!
  await w.at(-76)
  const carded = await w.act(assets.CardPendingAcquisition, await waiting('Kenar bantlama'), { classId: classes.get('MAKINE')!, code: 'SK-005', name: 'Kenar bantlama makinesi', count: 1 })
  const bander = await w.ask(assets.GetAsset, { id: carded.assetId! })
  await w.act(assets.UpdateAsset, bander, { code: bander.code, name: bander.name, classId: bander.classId, acquisitionDate: bander.acquisitionDate, acquisitionCost: bander.acquisitionCost, inServiceDate: w.day(-76), locationId: places.FBR!, custodianUserId: w.user('uretim'), costCenter: 'URT', vendorBillId: machine.id, serialNo: 'KB5-0642' })
  await w.step(assets.CommissionAsset, assets.GetAsset, bander.id)
  await w.at(-66, '11:00')
  await settle(d, 'out', machine, '300000')

  await w.at(-40, '14:00')
  const move = await w.run(assets.CreateTransfer, { happenedOn: w.day(-40), locationId: places.OFS!, custodianUserId: w.user('proje'), costCenter: 'STS', notes: 'Proje ekibine devredildi', lines: [{ assetId: laptop }] })
  await w.act(assets.CompleteTransfer, move)

  await w.at(-35, '14:00')
  const count = await w.run(assets.CreateCount, { countedOn: w.day(-35), counterUserId: w.user('muhasebe'), notes: 'Yıl sonu öncesi sayım' })
  await w.act(assets.StartCount, count)
  for (const code of ['SK-001', 'SK-002', 'SK-003', 'SK-005']) await w.run(assets.ScanCountAsset, { id: count.id, code })
  // Kullanımdan kalkan kıymet
  await w.at(-13, '16:00')
  const old = (await w.ask(assets.ListAssets, {})).find((a) => a.code === 'SK-006')!
  const scrap = await w.run(assets.CreateDisposal, { assetId: old.id, kind: 'scrap', disposedOn: w.day(-13), notes: 'Ekranı kırıldı, onarımı ekonomik değil' })
  await w.act(assets.CompleteDisposal, scrap)
  // Karta dönüştürülmemiş fatura satırı
  await w.at(-6, '11:30')
  await expenseBill(d, 'makine', 'Toz toplama ünitesi TT-2', 185_000, 'asset')
}

/** Biten her ayın amortismanı; ömrü uzatan bakım ilk ayın amortismanından sonra işlenir. */
export async function depreciation({ w }: Demo): Promise<void> {
  for (const [index, { month, end }] of w.time.finishedMonths(-121).entries()) {
    if (end + 2 > 0) continue
    await w.at(Math.max(end + 2, -120), '17:00')
    await w.act(assets.PostDepreciationRun, await w.run(assets.CreateDepreciationRun, { period: month }))
    if (index !== 1) continue
    await w.at(end + 10, '14:00')
    const saw = (await w.ask(assets.ListAssets, {})).find((a) => a.code === 'SK-001')!
    const improvement = await w.run(assets.CreateImprovement, { assetId: saw.id, happenedOn: w.day(end + 10), amount: '68000', extraLifeMonths: 12, description: 'Yeni kesim ünitesi takıldı' })
    await w.act(assets.CompleteImprovement, improvement)
  }
}
