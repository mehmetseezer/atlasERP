/** Genel muhasebe · Kurulum · Açılış bakiyeleri: eski programın mizanını yapıştır ya da yükle, denetle, taslak fiş oluştur (ADR-0082). */
import { __ } from '@atlas/kernel'
import { decodeText, localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ImportOpeningBalances, ListFiscalYears, PreviewOpeningBalances, type OpeningPreviewDto } from '../../../contracts/index.ts'
import { formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'

interface Values {
  date: string
  content: string
}
const MAX_ROWS = 500
const amount = (v: string) => (Number(v) ? trMoney(v) : '')

async function page(ctx: HttpRequestContext, values: Values, extra: { failure?: FormFailure; preview?: OpeningPreviewDto } = {}): Promise<HttpResponse> {
  const p = extra.preview
  return respond.view(
    'accounting::opening/form',
    {
      values,
      ...(extra.failure ? { failure: extra.failure } : {}),
      ready: !!p && !p.problem && !p.problemCount,
      preview: p
        ? {
            problem: p.problem,
            problemCount: p.problemCount,
            balanced: p.isBalanced,
            totalDebit: trMoney(p.totalDebit),
            totalCredit: trMoney(p.totalCredit),
            more: Math.max(0, p.rows.length - MAX_ROWS),
            count: p.rows.length,
            // Sorunlu satırlar önce
            rows: [...p.rows].sort((a, b) => Number(!a.problem) - Number(!b.problem)).slice(0, MAX_ROWS).map((r) => ({
              line: r.line, code: r.code, name: r.name, debit: amount(r.debit), credit: amount(r.credit), account: r.accountCode, accountName: r.accountName, partner: r.partnerName, problem: r.problem,
            })),
          }
        : null,
      links: { action: ctx.url('opening.store'), index: ctx.url('accounts.index') },
    },
    extra.failure ? 422 : 200
  )
}

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const years = await ctx.queries.ask(ListFiscalYears, {})
  return page(ctx, { date: years.at(-1)?.startDate ?? `${localDate(new Date()).slice(0, 4)}-01-01`, content: '' })
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const file = ctx.files.file
  const values = { date: str(ctx.body.date), content: str(ctx.body.content) }
  if (file?.size) {
    if (/\.(xlsx?|pdf)$/i.test(file.name)) return page(ctx, values, { failure: { message: __('Excel dosyasını CSV olarak kaydedip yükleyin ya da hücreleri kopyalayıp yapıştırın.'), fields: { file: __('desteklenmeyen dosya') } } })
    values.content = decodeText(file.bytes)
  }
  try {
    if (str(ctx.body.intent) === 'import') {
      const entry = await ctx.commands.dispatch(ImportOpeningBalances, values)
      return respond.redirect(`${ctx.url('entries.show', { id: entry.id })}?saved=opening`)
    }
    return await page(ctx, values, { preview: await ctx.queries.ask(PreviewOpeningBalances, values) })
  } catch (error) {
    return page(ctx, values, { failure: formFailure(error) })
  }
}
