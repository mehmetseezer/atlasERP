/** Başka modüllerin seçim listeleri. Modül kurulu değilse alan ekranda görünmez. */
import { __ } from '@atlas/kernel'
import type { HttpRequestContext } from '@atlas/sdk'
import { ListOutsideChoices, type OutsideSource } from '../../contracts/index.ts'

export interface Option {
  readonly value: string
  readonly label: string
}

/** Kurulu değilse null. Kayıtlı değer listede yoksa kaybolmasın diye eklenir. */
export async function outsideOptions(ctx: HttpRequestContext, source: OutsideSource, current?: string): Promise<Option[] | null> {
  if (!(await ctx.can('maintenance.equipment.read'))) return null
  const { installed, options } = await ctx.queries.ask(ListOutsideChoices, { source })
  if (!installed) return null
  return !current || options.some((o) => o.value === current) ? [...options] : [...options, { value: current, label: __('Listede olmayan kayıt') }]
}

export const moment = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
/** 135 → "2 sa 15 dk" */
export const duration = (minutes: number | null) => {
  if (minutes === null) return ''
  const [h, m] = [Math.floor(minutes / 60), minutes % 60]
  return [h ? `${h.toLocaleString('tr-TR')} sa` : '', m || !h ? `${m} dk` : ''].filter(Boolean).join(' ')
}
export const qty = (v: string) => Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 4 })
export const money = (v: string) => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
