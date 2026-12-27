/** Kalite · Ölçüm girişi ve muayenedeki malı karantinaya alma. Hata aynı ekranda gösterilir. */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { FillInspectionResults, GetInspection, GetInspectionLetterhead, GetInspectionSheet, GetPlan, HoldInspection, InspectionMachine, ListInstruments, SaveInspectionResults } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'
import { dmy, qty, rowFailure } from '../outside.ts'
import { limitsOf, shown } from './inspection-sheet.view.ts'
import { baseUserOptions, contactsPartnerOptions, productVariantOptions, showFailure } from './inspection.controller.ts'

const onInspection = (run: (ctx: HttpRequestContext, id: string) => Promise<unknown>) => async (ctx: HttpRequestContext): Promise<HttpResponse> => {
  const id = ctx.params.id!
  const page = Number(ctx.query.sheet) || 1
  try {
    await run(ctx, id)
    return respond.redirect(`${ctx.url('inspections.show', { id })}?saved=1${page > 1 ? `&sheet=${page}` : ''}`)
  } catch (error) {
    const failure = rowFailure(error)
    return showFailure(ctx, await ctx.queries.ask(GetInspection, { id }), failure, ctx.body)
  }
}

/** Alan adları r_<özellik>_<numune> ve tool_<özellik> biçimindedir. */
export const saveResults = onInspection(async (ctx, id) => {
  const names = Object.keys(ctx.body)
  await ctx.commands.dispatch(SaveInspectionResults, {
    id,
    results: names.flatMap((name) => {
      const [, characteristicId, sampleNo] = /^r_(\w+)_(\d+)$/.exec(name) ?? []
      return characteristicId ? [{ characteristicId, sampleNo: Number(sampleNo), value: str(ctx.body[name]).trim() }] : []
    }),
    instruments: names.flatMap((name) => (name.startsWith('tool_') ? [{ characteristicId: name.slice(5), ...(str(ctx.body[name]) ? { instrumentId: str(ctx.body[name]) } : {}) }] : [])),
  })
  if (str(ctx.body.action) === 'fill') await ctx.commands.dispatch(FillInspectionResults, { id })
})

export const hold = onInspection((ctx, id) => ctx.commands.dispatch(HoldInspection, { id }))

/** Muayene belgesi: karar, ölçüm limitleri ve bütün numuneler tek A4 çıktıda. */
export async function print(ctx: HttpRequestContext): Promise<HttpResponse> {
  const d = await ctx.queries.ask(GetInspection, { id: ctx.params.id! })
  const [company, first, products, partners, users, plan, instruments] = await Promise.all([
    ctx.queries.ask(GetInspectionLetterhead, {}),
    ctx.queries.ask(GetInspectionSheet, { id: d.id, page: 1 }),
    productVariantOptions(ctx),
    contactsPartnerOptions(ctx),
    baseUserOptions(ctx),
    ctx.can('quality.plan.read').then((ok) => (ok ? ctx.queries.ask(GetPlan, { id: d.planId }) : null)),
    ctx.can('quality.instrument.read').then((ok) => (ok ? ctx.queries.ask(ListInstruments, {}) : [])),
  ])
  const samples = [...first.samples]
  for (let page = 2; page <= first.pages; page++) samples.push(...(await ctx.queries.ask(GetInspectionSheet, { id: d.id, page })).samples)
  const name = (options: ReadonlyArray<{ readonly value: string; readonly label: string }>, id: string | null) => options.find((o) => o.value === id)?.label ?? ''
  const facts = (rows: ReadonlyArray<readonly [string, string]>) => rows.filter(([, value]) => value).map(([label, value]) => ({ label, value }))
  return respond.view('quality::inspections/print', {
    company,
    goods: facts([
      [__('Ürün'), name(products, d.variantId)],
      [__('Lot no'), d.lotNo],
      [__('Seri no'), d.serials],
      [__('Tedarikçi'), name(partners, d.supplierId)],
      [__('Kontrol planı'), plan ? `${plan.code} · ${plan.name}` : ''],
      [__('TSE belge no'), plan?.certificateNo ?? ''],
    ]),
    facts: facts([
      [__('Muayene no'), d.number],
      [__('Kaynak belge'), d.sourceNo],
      [__('Parti miktarı'), qty(d.qtyReceived)],
      [__('Numune'), String(first.sampleSize)],
      [__('Kabul sayısı'), String(first.acceptNumber)],
      [__('Uygun olmayan numune'), String(first.defects)],
      [__('Sonuç'), InspectionMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      [__('Karar tarihi'), dmy(d.decidedOn)],
      [__('Kabul edilen'), qty(d.qtyAccepted)],
      [__('Reddedilen'), qty(d.qtyRejected)],
      [__('Reddedilen seriler'), d.rejectedSerials],
    ]),
    characteristics: first.characteristics.map((c) => ({ name: c.critical ? `${c.name} (kritik)` : c.name, limits: limitsOf(c), instrument: instruments.find((i) => i.id === c.instrumentId)?.code ?? '' })),
    samples: samples.map((s) => ({ no: s.no, cells: s.cells.map((m, i) => ({ text: shown(first.characteristics[i]!, m), failed: m !== null && !m.passed })) })),
    note: d.decisionNote,
    inspector: name(users, d.inspectorId),
    back: ctx.url('inspections.show', { id: d.id }),
  })
}
