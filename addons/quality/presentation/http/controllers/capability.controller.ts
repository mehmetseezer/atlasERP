/** Kalite · Süreç yeterliliği: ürün ve ölçüm özelliği başına Cp, Cpk ve Ppk. */
import { __, decimalText } from '@atlas/kernel'
import { localDate, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { RunCapability } from '../../../contracts/index.ts'
import { qty } from '../outside.ts'
import { productVariantOptions } from './inspection.controller.ts'

const DAYS = 90

/** Dönem verilmezse son 90 gün; ters girilen dönem tek güne iner. */
function criteria(ctx: HttpRequestContext) {
  const text = (name: string, pattern: RegExp) => (typeof ctx.query[name] === 'string' && pattern.test(ctx.query[name]) ? ctx.query[name] : '')
  const date = (name: string) => {
    const value = text(name, /^\d{4}-\d{2}-\d{2}$/)
    return Number.isNaN(Date.parse(value)) ? '' : value
  }
  const to = date('to') || localDate(new Date())
  const from = date('from') || new Date(Date.parse(to) - DAYS * 86_400_000).toISOString().slice(0, 10)
  const variantId = text('variantId', /^[0-9a-f-]{36}$/i)
  return { from: from <= to ? from : to, to, ...(variantId ? { variantId } : {}) }
}

async function load(ctx: HttpRequestContext) {
  const input = criteria(ctx)
  const [rows, products] = await Promise.all([ctx.queries.ask(RunCapability, input), productVariantOptions(ctx)])
  const names = new Map(products.map((p) => [p.value, p.label]))
  return { input, products, rows: rows.map((r) => ({ ...r, product: names.get(r.variantId) ?? __('Listede olmayan ürün') })) }
}

/** Yaygın kabul: 1,33 ve üstü yeterli, 1,00 altı yetersiz */
const tone = (v: string | null) => (v === null ? 'neutral' : Number(v) >= 1.33 ? 'success' : Number(v) >= 1 ? 'warning' : 'danger')
const comma = (v: string | number | null) => decimalText(String(v ?? ''))

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { input, products, rows } = await load(ctx)
  return respond.view('quality::inspections/capability', {
    values: { variantId: '', ...input },
    products,
    rows: rows.map((r) => ({
      texts: [r.product, r.unit ? `${r.characteristic} (${r.unit})` : r.characteristic],
      cpk: r.cpk === null ? __('Veri yok') : comma(r.cpk),
      tone: tone(r.cpk),
      numbers: [comma(r.cp), comma(r.ppk), qty(r.lowerLimit), qty(r.upperLimit), qty(r.mean), comma(r.deviation), qty(r.min), qty(r.max), String(r.count), String(r.inspections), String(r.outside)],
    })),
    canExport: await ctx.can('quality.inspection.export'),
    links: { action: ctx.url('inspections.capability'), export: `${ctx.url('inspections.capability-export')}?${new URLSearchParams({ ...input })}` },
  })
}

export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { rows } = await load(ctx)
  return {
    kind: 'download',
    filename: `process-capability-${localDate(new Date())}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv(
      [__('Ürün'), __('Özellik'), __('Birim'), __('Alt limit'), __('Üst limit'), __('Muayene'), __('Ölçüm'), __('Ortalama'), __('En küçük'), __('En büyük'), __('Standart sapma'), __('Cp'), __('Cpk'), __('Ppk'), __('Limit dışı')],
      rows.map((r) => [r.product, r.characteristic, r.unit, ...[r.lowerLimit, r.upperLimit, r.inspections, r.count, r.mean, r.min, r.max, r.deviation, r.cp, r.cpk, r.ppk, r.outside].map(comma)])
    ),
  }
}
