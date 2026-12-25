/** Muayene ekranının ölçüm tablosu ve karantina bölümü. */
import type { HttpRequestContext } from '@atlas/sdk'
import { GetInspectionSheet, ListInstruments, type CharacteristicDto, type InspectionDto, type MeasurementDto } from '../../../contracts/index.ts'
import { qty } from '../outside.ts'

const YES_NO = [
  { value: 'yes', label: 'Uygun' },
  { value: 'no', label: 'Uygun değil' },
]
const LABELS: Readonly<Record<string, string>> = { yes: 'Uygun', no: 'Uygun değil' }

export function limitsOf(c: CharacteristicDto): string {
  if (c.kind === 'pass_fail') return ''
  if (c.kind === 'select') return c.accepted.join(', ')
  const range = c.lowerLimit === null ? `en çok ${qty(c.upperLimit)}` : c.upperLimit === null ? `en az ${qty(c.lowerLimit)}` : `${qty(c.lowerLimit)} - ${qty(c.upperLimit)}`
  return [range, c.unit, c.nominal === null ? '' : `(hedef ${qty(c.nominal)})`].filter(Boolean).join(' ')
}

export const shown = (c: CharacteristicDto, m: MeasurementDto | null) => (!m ? '' : c.kind === 'measure' ? qty(m.value) : (LABELS[m.value] ?? m.value))

/** `typed`: kaydedilemeyen formdaki değerler; hata düzeltilirken yeniden yazılmasın. */
export async function sheetView(ctx: HttpRequestContext, record: InspectionDto, typed?: Readonly<Record<string, unknown>>) {
  const [sheet, canUpdate, instruments, canQuarantine] = await Promise.all([
    ctx.queries.ask(GetInspectionSheet, { id: record.id, page: Number(ctx.query.sheet) || 1 }),
    ctx.can('quality.inspection.update'),
    ctx.can('quality.instrument.read').then((ok) => (ok ? ctx.queries.ask(ListInstruments, {}) : [])),
    ctx.can('stock.quarantine.post'),
  ])
  const working = canUpdate && record.status === 'in_progress'
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
  const usable = (current: string | null) =>
    instruments.filter((i) => i.id === current || (i.active && i.nextDueOn !== null && i.nextDueOn >= today)).map((i) => ({ value: i.id, label: `${i.code} · ${i.name}` }))
  const typedText = (name: string, saved: string) => (typeof typed?.[name] === 'string' ? (typed[name] as string) : saved)
  const url = (name: string) => ctx.url(`inspections.${name}`, { id: record.id })
  const link = (page: number) => `${url('show')}?sheet=${page}#olcumler`
  const undecided = record.status === 'pending' || record.status === 'in_progress'
  return {
    working,
    pending: record.status === 'pending',
    characteristics: sheet.characteristics.map((c) => ({
      id: c.id,
      name: c.name,
      limits: limitsOf(c),
      critical: c.critical,
      instrumentId: typedText(`tool_${c.id}`, c.instrumentId ?? ''),
      instrument: instruments.find((i) => i.id === c.instrumentId)?.code ?? '',
      instruments: usable(c.instrumentId),
    })),
    hasInstruments: instruments.length > 0,
    samples: sheet.samples.map((s) => ({
      no: s.no,
      cells: s.cells.map((m, i) => {
        const c = sheet.characteristics[i]!
        const name = `r_${c.id}_${s.no}`
        return {
          name,
          title: `${c.name}, numune ${s.no}`,
          options: c.kind === 'pass_fail' ? YES_NO : c.kind === 'select' ? c.options.map((o) => ({ value: o, label: o })) : null,
          value: typedText(name, m?.value ?? ''),
          text: shown(c, m),
          failed: m !== null && !m.passed,
        }
      }),
    })),
    page: sheet.page,
    summary: [
      `Numune ${sheet.sampleSize}`,
      `kabul sayısı ${sheet.acceptNumber}`,
      `uygun olmayan ${sheet.defects}${sheet.criticalDefects ? ` (kritik ${sheet.criticalDefects})` : ''}`,
      sheet.missing ? `eksik ölçüm ${sheet.missing}` : 'ölçümler tamam',
    ].join(' · '),
    canFill: working && sheet.missing > 0 && sheet.characteristics.some((c) => c.kind === 'pass_fail'),
    pager: { text: sheet.pages > 1 ? `Sayfa ${sheet.page} / ${sheet.pages}` : '', prev: sheet.page > 1 ? link(sheet.page - 1) : '', next: sheet.page < sheet.pages ? link(sheet.page + 1) : '' },
    held: record.held,
    canHold: undecided && canUpdate && canQuarantine && !record.held && record.trigger !== 'delivery' && !!record.warehouseId,
    links: { results: `${url('results')}?sheet=${sheet.page}`, hold: url('hold') },
  }
}
