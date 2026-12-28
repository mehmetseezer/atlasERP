/** Kalite: girişte ve üretimde muayene, uygunsuzluk, düzeltici faaliyet, ölçüm aletleri ve müşteri şikâyeti. */
import * as quality from '@atlas/addon-quality/contracts'
import type { Demo } from '../demo.ts'

const WELD = { name: 'Kaynak dikişi', kind: 'pass_fail' } as const

export async function qualitySetup({ w, partners, catalog: { templates: p } }: Demo): Promise<void> {
  await w.at(-121, '10:00')
  await w.run(quality.LoadStandardAqlTables, {})
  await w.run(quality.LoadDefaultNcrTypes, {})
  const aqlTableId = (await w.ask(quality.ListAqlTables, {})).find((t) => t.code === 'AQL-25')!.id
  const inspectorId = w.user('kalite')
  const plan = (code: string, name: string, more: Partial<quality.PlanDocumentInput> & Pick<quality.PlanDocumentInput, 'lines' | 'trigger'>) => w.run(quality.CreatePlan, { code, name, sampling: 'fixed', sampleValue: '5', inspectorId, rejectNotifyId: w.user('satinalma'), active: true, ...more })
  await plan('GK-LEVHA', 'Levha giriş kontrolü', {
    trigger: 'receipt', productId: p.sunta, sampling: 'aql', aqlTableId,
    lines: [
      { name: 'Kalınlık', kind: 'measure', unit: 'mm', nominal: '18', lowerLimit: '17.7', upperLimit: '18.3' },
      { name: 'Nem oranı', kind: 'measure', unit: '%', nominal: '8', lowerLimit: '5', upperLimit: '11' },
      { name: 'Yüzey ve kenar hasarı yok', kind: 'pass_fail' },
    ],
  })
  await plan('GK-AYAK', 'Metal ayak giriş kontrolü', { trigger: 'receipt', productId: p.ayak, supplierId: partners.metal, lines: [WELD, { name: 'Ayak yüksekliği', kind: 'measure', unit: 'mm', nominal: '725', lowerLimit: '723.5', upperLimit: '726.5' }] })
  await plan('GK-RAY', 'Çekmece rayı giriş kontrolü', { trigger: 'receipt', productId: p.ray, sampleValue: '8', lines: [{ name: 'Açılma boyu', kind: 'measure', unit: 'mm', nominal: '450', lowerLimit: '448', upperLimit: '452' }, { name: 'Takılmadan kayıyor', kind: 'pass_fail' }] })
  for (const [code, product] of [['MASA', 'masa'], ['KESON', 'keson'], ['TOP', 'toplanti']] as const)
    await plan(`UK-${code}`, `Montaj sonu kontrol, ${code.toLocaleLowerCase('tr')}`, { trigger: 'operation', productId: p[product], sampleValue: '3', lines: [{ name: 'Terazide duruyor', kind: 'pass_fail', critical: true }, { name: 'Yüzey rengi', kind: 'select', choices: 'Eşit, Hafif fark, Lekeli', accepted: 'Eşit, Hafif fark' }] })

  for (const [code, name, serialNo, calibrated, interval] of [['KMP-01', 'Dijital kumpas 150 mm', 'DC-20814', -60, 365], ['NEM-01', 'Ahşap nem ölçer', 'NM-3307', -121, 100], ['MTR-02', 'Çelik şerit metre 5 m', 'SM-0291', -110, 180]] as const)
    await w.run(quality.CreateInstrument, { code, name, serialNo, location: 'Kalite odası', intervalDays: interval, calibratedOn: w.day(Math.max(calibrated, -121)), certificateNo: `DEMO-KAL-${code}`, responsibleId: inspectorId, active: true })
}

/**
 * Kaynağın (mal kabul ya da iş emri) bekleyen muayenelerini sonuçlandırır. Ölçümler nominal değerin çevresinde dağılır.
 * `reject` verilirse o kadar adet reddedilir; dönen değer açılan uygunsuzluğun kimliğidir.
 */
export async function inspect({ w }: Demo, sourceType: 'stock.transfer' | 'manufacturing.work-order', sourceId: string, reject = 0): Promise<string | undefined> {
  let ncrId: string | undefined
  for (const found of await w.ask(quality.GetInspectionStatusBySource, { sourceType, sourceId })) {
    if (found.status !== 'pending' && found.status !== 'in_progress') continue
    const id = found.id
    await w.step(quality.StartInspection, quality.GetInspection, id, {}, 'kalite')
    const sheet = await w.ask(quality.GetInspectionSheet, { id })
    const results: quality.ResultInput[] = []
    for (const [index, c] of sheet.characteristics.entries()) {
      if (c.kind === 'select') for (let sampleNo = 1; sampleNo <= sheet.sampleSize; sampleNo++) results.push({ characteristicId: c.id, sampleNo, value: 'Eşit' })
      if (c.kind !== 'measure') continue
      const [low, high] = [Number(c.lowerLimit), Number(c.upperLimit)]
      for (let sampleNo = 1; sampleNo <= sheet.sampleSize; sampleNo++) {
        const spread = Math.sin(sampleNo * 2.4 + index) * 0.32
        results.push({ characteristicId: c.id, sampleNo, value: ((low + high) / 2 + (high - low) * spread * 0.9).toFixed(2) })
      }
    }
    const visual = sheet.characteristics.find((c) => c.kind === 'pass_fail')
    if (reject && visual) results.push({ characteristicId: visual.id, sampleNo: 2, value: 'no', note: 'Dikişte gözenek' })
    if (results.length) await w.run(quality.SaveInspectionResults, { id, results }, 'kalite')
    await w.run(quality.FillInspectionResults, { id }, 'kalite')
    if (reject) {
      await w.step(quality.RejectInspection, quality.GetInspection, id, { qtyRejected: String(reject), decisionNote: 'Hatalı ayaklar ayrıldı, tedarikçiye bildirildi' }, 'kalite')
      ncrId = (await w.ask(quality.ListNcrs, {})).find((n) => n.inspectionId === id)?.id
    } else await w.step(quality.AcceptInspection, quality.GetInspection, id, {}, 'kalite')
  }
  return ncrId
}

/** Reddedilen maldan kapanan düzeltici faaliyete */
export async function supplierNcr({ w }: Demo, ncrId: string, offset: number): Promise<void> {
  await w.at(offset + 1)
  await w.step(quality.ReviewNcr, quality.GetNcr, ncrId, {}, 'kalite')
  await w.step(quality.DispositionNcr, quality.GetNcr, ncrId, { disposition: 'return', dispositionNote: 'Tedarikçi değişimi kabul etti' }, 'kalite')
  const { capaId } = await w.run(quality.OpenNcrCapa, { id: ncrId }, 'kalite')
  await w.step(quality.AnalyzeCapa, quality.GetCapa, capaId, {}, 'kalite')
  const capa = await w.ask(quality.GetCapa, { id: capaId })
  await w.act(quality.UpdateCapa, capa, {
    subject: 'Metal ayak kaynak kusurunun tekrarını önleme', type: 'corrective', ownerId: w.user('kalite'), dueOn: w.day(offset + 30), problem: capa.problem, analysisMethod: 'five_why',
    why1: 'Dikişte gözenek var', why2: 'Kaynak öncesi yüzey yağlı kalmış', why3: 'Temizlik adımı vardiya değişiminde atlanmış', rootCause: 'Tedarikçide kaynak öncesi temizlik kontrol listesinde yok',
  }, 'kalite')
  await w.step(quality.ActCapa, quality.GetCapa, capaId, {}, 'kalite')
  const action = await w.run(quality.CreateCapaAction, { subject: 'Tedarikçiden güncel kaynak talimatını al', capaId, ownerId: w.user('satinalma'), dueOn: w.day(offset + 14) }, 'kalite')
  await w.at(offset + 12)
  await w.act(quality.CompleteCapaAction, action, { evidence: 'Talimat rev. 3 dosyaya eklendi' }, 'kalite')
  await w.step(quality.VerifyCapa, quality.GetCapa, capaId, { checkOn: w.day(offset + 44) }, 'kalite')
  await w.step(quality.CloseNcr, quality.GetNcr, ncrId, { cost: '3500' }, 'kalite')
  await w.at(offset + 44)
  await w.step(quality.CloseCapa, quality.GetCapa, capaId, { checkNote: 'Sonraki partide kaynak kusuru çıkmadı' }, 'kalite')
}

/** Müşteri şikâyeti: aksiyonu geciken açık düzeltici faaliyet */
export async function customerComplaint({ w, partners, catalog }: Demo): Promise<void> {
  await w.at(-32)
  const type = (await w.ask(quality.ListNcrTypes, {})).find((t) => t.code === 'GORUNUM')
  const ncr = await w.run(quality.CreateNcr, { subject: 'Koltuk kolçağı taşımada kırıldı', sourceType: 'customer', sourceRef: 'Ege Yazılım iadesi', severity: 'major', variantId: catalog.variants.koltukGri, qty: '2', customerId: partners.ege, responsibleId: w.user('kalite'), description: 'Kolçak kutu içinde desteksiz duruyor; iki koltuk kırık çıktı.', ...(type ? { typeId: type.id } : {}) }, 'kalite')
  await w.at(-28)
  await w.step(quality.ReviewNcr, quality.GetNcr, ncr.id, {}, 'kalite')
  const { capaId } = await w.run(quality.OpenNcrCapa, { id: ncr.id }, 'kalite')
  await w.step(quality.AnalyzeCapa, quality.GetCapa, capaId, {}, 'kalite')
  const capa = await w.ask(quality.GetCapa, { id: capaId })
  await w.act(quality.UpdateCapa, capa, { subject: 'Koltuk ambalajında kolçak desteği', type: 'corrective', ownerId: w.user('kalite'), dueOn: w.day(14), problem: capa.problem, analysisMethod: 'fishbone', causeMethod: 'Ambalaj talimatı kolçağı anlatmıyor', causeMaterial: 'Köşe köpüğü ince', rootCause: 'Kutuda kolçağı tutan destek yok' }, 'kalite')
  await w.step(quality.ActCapa, quality.GetCapa, capaId, {}, 'kalite')
  const first = await w.run(quality.CreateCapaAction, { subject: 'Köpük destek numunesini dene', capaId, ownerId: w.user('depo'), dueOn: w.day(-12) }, 'kalite')
  await w.run(quality.CreateCapaAction, { subject: 'Tedarikçi ambalaj şartnamesini güncelle', capaId, ownerId: w.user('satinalma'), dueOn: w.day(-3) }, 'kalite')
  await w.at(-13)
  await w.act(quality.CompleteCapaAction, first, { evidence: 'Düşürme testi geçti' }, 'kalite')
  await w.at(-2)
  await w.run(quality.CreateNcr, { subject: 'Keson çekmecesi tam kapanmıyor', sourceType: 'internal', severity: 'minor', variantId: catalog.variants.keson, qty: '1', responsibleId: w.user('uretim'), description: 'Mağaza vitrinindeki ürünün rayı eğri.' }, 'kalite')
}
