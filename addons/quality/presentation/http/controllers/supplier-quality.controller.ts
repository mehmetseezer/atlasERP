/** Kalite · Tedarikçi kalitesi: dönemdeki giriş muayenelerinin red oranı ve PPM değeri. */
import { AuthorizationError, __, numberLocale, decimalText } from '@atlas/kernel'
import { localDate, respond, toCsv, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListInspectionLinkChoices, RunSupplierQuality } from '../../../contracts/index.ts'
import { qty } from '../outside.ts'

const DAYS = 90

/** Dönem verilmezse son 90 gün; ters girilen dönem tek güne iner. */
function period(ctx: HttpRequestContext) {
  const date = (name: string) => (typeof ctx.query[name] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ctx.query[name]) ? ctx.query[name] : '')
  const to = date('to') || localDate(new Date())
  const from = date('from') || new Date(Date.parse(to) - DAYS * 86_400_000).toISOString().slice(0, 10)
  return { from: from <= to ? from : to, to }
}

/** Kişileri görme izni olmayan kullanıcıda ad yerine genel metin çıkar. */
export async function supplierNames(ctx: HttpRequestContext): Promise<(id: string) => string> {
  try {
    const names = new Map((await ctx.queries.ask(ListInspectionLinkChoices, { source: 'contactsPartner' })).map((o) => [o.value, o.label]))
    return (id) => names.get(id) ?? __('Listede olmayan tedarikçi')
  } catch (error) {
    if (error instanceof AuthorizationError) return () => __('Tedarikçi (görme izniniz yok)')
    throw error
  }
}

async function load(ctx: HttpRequestContext) {
  const values = period(ctx)
  const [rows, nameOf] = [await ctx.queries.ask(RunSupplierQuality, values), await supplierNames(ctx)]
  return { values, rows: rows.map((r) => ({ ...r, name: nameOf(r.supplierId) })) }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { values, rows } = await load(ctx)
  return respond.view('quality::inspections/suppliers', {
    values,
    rows: rows.map((r) => [r.name, String(r.inspections), qty(r.qtyInspected), qty(r.qtyRejected), `%${decimalText(r.rejectRate)}`, r.ppm.toLocaleString(numberLocale())]),
    canExport: await ctx.can('quality.inspection.export'),
    links: { action: ctx.url('inspections.suppliers'), export: `${ctx.url('inspections.suppliers-export')}?${new URLSearchParams(values)}` },
  })
}

export async function exportCsv(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { rows } = await load(ctx)
  const n = (v: string | number) => decimalText(String(v))
  return {
    kind: 'download',
    filename: `supplier-quality-${localDate(new Date())}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: toCsv([__('Tedarikçi'), __('Muayene'), __('Muayene edilen'), __('Reddedilen'), __('Red oranı (%)'), 'PPM'], rows.map((r) => [r.name, n(r.inspections), n(r.qtyInspected), n(r.qtyRejected), n(r.rejectRate), n(r.ppm)])),
  }
}
