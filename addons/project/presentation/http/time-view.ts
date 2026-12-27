/** Zaman ekranlarının ortak okuma ve yazım yardımcıları. */
import { AuthorizationError, dateText, numberLocale } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import { ListProjects, ListTasks, ListTimesheetLinkChoices } from '../../contracts/index.ts'

export const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
export const hourText = (v: string | null, digits = 4) => (v === null || v === '' ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: digits }))
export const moneyText = (v: string | null, currency: string) =>
  v === null ? '' : `${Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`

/** Görme izni yoksa ad boş kalır; ekran yine açılır. */
async function names(load: () => Promise<ReadonlyArray<readonly [string, string]>>): Promise<(id: string | null) => string> {
  try {
    const map = new Map(await load())
    return (id) => map.get(id ?? '') ?? ''
  } catch (error) {
    if (error instanceof AuthorizationError) return () => ''
    throw error
  }
}
export const projectNames = (ctx: HttpRequestContext) =>
  names(async () => (await ctx.queries.ask(ListProjects, {})).map((p) => [p.id, `${p.code} · ${p.name}`] as const))
export const taskNames = (ctx: HttpRequestContext) =>
  names(async () => (await ctx.queries.ask(ListTasks, {})).map((t) => [t.id, `${t.number} ${t.name}`] as const))
export const personNames = (ctx: HttpRequestContext) =>
  names(async () => (await ctx.queries.ask(ListTimesheetLinkChoices, { source: 'baseUser' })).map((u) => [u.value, u.label] as const))

/** Seçim kutuları "pick_<kimlik>" adıyla gelir. */
export const picked = (ctx: HttpRequestContext): string[] =>
  Object.keys(ctx.body).filter((k) => k.startsWith('pick_')).map((k) => k.slice('pick_'.length))
