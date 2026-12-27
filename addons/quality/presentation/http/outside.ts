/** Başka modüllerin seçim listeleri. Modül kurulu değilse alan ekranda görünmez. */
import { __, dateText, numberLocale } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import { ListOutsideChoices, type OutsideSource } from '../../contracts/index.ts'
import { formFailure, type FormFailure } from './form-errors.ts'

export interface Option {
  readonly value: string
  readonly label: string
}

/** Kurulu değilse null. Kayıtlı değer listede yoksa kaybolmasın diye eklenir. */
export async function outsideOptions(ctx: HttpRequestContext, source: OutsideSource, current?: string): Promise<Option[] | null> {
  if (!(await ctx.can('quality.workspace.read'))) return null
  const { installed, options } = await ctx.queries.ask(ListOutsideChoices, { source })
  if (!installed) return null
  return !current || options.some((o) => o.value === current) ? [...options] : [...options, { value: current, label: __('Listede olmayan kayıt') }]
}

export const qty = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 4 }))
export const dmy = (iso: string | null) => (iso ? dateText(iso) : '')

/** Tablo hücrelerinin ayrı hata yeri yok: metinleri mesajda birleşir. */
export function rowFailure(error: unknown): FormFailure {
  const { message, fields } = formFailure(error)
  const texts = [...new Set(Object.values(fields))]
  return { message: texts.length ? `${texts.join('; ')}.` : message, fields: {} }
}
