/**
 * Dışa aktarma ve liste raporları: tarih aralığı ve ölçütlerle süzülen, gruplanabilen, toplam veren rapor.
 *
 *   --export
 *   --reports '[{"id":"summary","label":"Servis özeti","date":"openedOn","groups":["partnerId","month"],"totals":["amountTotal"]}]'
 *
 * Verilmeyen ölçüt, gruplama ve toplam alanları kaydın uygun bütün alanlarından gelir. Vergi ya da maliyet gibi
 * hesaplanan ölçüler iş kuralıdır, üretilmez.
 */
import { checkLabel, FieldSpecError, isNumeric, openFields, type Field, type FieldType } from './fields.ts'
import type { Lines } from './lines.ts'
import type { Machine } from './machine.ts'
import { KEBAB } from './naming.ts'

export interface ReportInput {
  readonly id: string
  readonly label?: string
  /** Dönem süzgecinin baktığı tarih alanı; verilmezse kaydın açıldığı gün */
  readonly date?: string
  readonly filters?: readonly string[]
  readonly groups?: readonly string[]
  readonly totals?: readonly string[]
  /** Yalnızca bu durumlardaki kayıtlar sayılır; verilmezse hepsi */
  readonly states?: readonly string[]
}
/** Tanım dosyasındaki bölüm */
export interface OutputInput {
  readonly export?: boolean
  readonly reports?: readonly ReportInput[]
}

/** Kaydın açıldığı gün; tarih alanı yerine kullanılır. */
export const CREATED = 'createdAt'
export const MONTH = 'month'
export const STATUS = 'status'

export interface Dimension {
  readonly name: string
  readonly label: string
  readonly kind: 'text' | 'select' | 'relation' | 'bool' | 'status' | 'month'
  readonly field?: Field
}
export interface Report {
  readonly id: string
  readonly label: string
  readonly date: { readonly name: string; readonly label: string }
  readonly filters: readonly Dimension[]
  readonly groups: readonly Dimension[]
  readonly totals: ReadonlyArray<{ readonly name: string; readonly label: string; readonly type: FieldType }>
  readonly states?: readonly string[]
}
export interface Output {
  readonly export: boolean
  readonly reports: readonly Report[]
}
export const NO_OUTPUT: Output = { export: false, reports: [] }

interface Target {
  readonly label: string
  readonly fields: readonly Field[]
  readonly machine?: Machine | undefined
  readonly lines?: Lines | undefined
  /** Hesaplanan ölçüler (features.ts) */
  readonly measures?: ReadonlyArray<{ readonly name: string; readonly label: string; readonly type: FieldType }>
}

/** Kaydın raporda kullanılabilen alanları; arayüz de bu ayrımı kullanır. */
export function reportFields(t: Omit<Target, 'label'>) {
  const dimension = (f: Field): Dimension => ({ name: f.name, label: f.label, kind: f.type as Dimension['kind'], field: f })
  const fields = openFields(t.fields)
  const listed = fields.filter((f) => ['select', 'relation', 'bool'].includes(f.type)).map(dimension)
  const status: Dimension[] = t.machine ? [{ name: STATUS, label: 'Durum', kind: 'status' }] : []
  return {
    dates: [...fields.filter((f) => f.type === 'date').map(({ name, label }) => ({ name, label })), { name: CREATED, label: 'Açılış tarihi' }],
    filters: [...status, ...listed],
    groups: [...status, ...listed, ...fields.filter((f) => f.type === 'text').map(dimension), { name: MONTH, label: 'Ay', kind: 'month' as const }],
    totals: [
      ...(t.lines?.totals ?? []).map(({ name, label, type }) => ({ name, label, type })),
      ...fields.filter(isNumeric).map(({ name, label, type }) => ({ name, label, type })),
      ...(t.measures ?? []).map(({ name, label, type }) => ({ name, label, type })),
    ],
  }
}

/** Her satırda görünen değer metin alanıdır; istenmeden gruplama listesine girmez (açıklama, ad gibi). */
const byDefault = (d: Dimension) => d.kind !== 'text'

export function resolveOutput(input: OutputInput, t: Target): Output {
  const reports = input.reports ?? []
  if (!input.export && !reports.length) return NO_OUTPUT
  const taken = t.machine?.transitions.find((x) => x.id === 'export' || x.id === 'report' || x.id.startsWith('report-'))
  if (taken) throw new FieldSpecError(`"${taken.id}": rapor ve dışa aktarma bu adı kullanır; düğmenin kodunu değiştirin`)
  // Ayın adı "month" olduğundan aynı adlı alan gruplamada karışır.
  if (reports.length && t.fields.some((f) => f.name === MONTH)) throw new FieldSpecError(`"${MONTH}": raporlu kayıtta alan bu adı alamaz`)
  const known = reportFields(t)
  const seen = new Set<string>()
  return {
    export: true,
    reports: reports.map((r): Report => {
      const at = `"${r.id}" raporu`
      if (!KEBAB.test(r.id) || r.id.length > 40) throw new FieldSpecError(`${at}: kod küçük harf ve tire olmalı (örnek: summary)`)
      if (seen.has(r.id)) throw new FieldSpecError(`${at}: iki kez tanımlanmış`)
      seen.add(r.id)
      checkLabel(at, r.label)
      const pick = <T extends { readonly name: string }>(what: string, names: readonly string[] | undefined, from: readonly T[], all: readonly T[]) => {
        if (!names) return all
        const twice = names.find((n, i) => names.indexOf(n) !== i)
        if (twice) throw new FieldSpecError(`${at}: ${what} "${twice}" iki kez verilmiş`)
        return names.map((n) => {
          const found = from.find((x) => x.name === n)
          if (!found) throw new FieldSpecError(`${at}: "${n}" ${what} olamaz (kullanılabilen: ${from.map((x) => x.name).join(', ') || 'yok'})`)
          return found
        })
      }
      const badState = r.states?.find((s) => !t.machine?.states.some((x) => x.id === s))
      if (badState) throw new FieldSpecError(`${at}: "${badState}" durumu yok`)
      const [date] = pick('dönem tarihi', [r.date ?? CREATED], known.dates, [])
      return {
        id: r.id,
        label: r.label?.trim() || `${t.label} raporu`,
        date: date!,
        filters: pick('ölçüt', r.filters, known.filters, known.filters),
        groups: pick('gruplama', r.groups, known.groups, known.groups.filter(byDefault)),
        totals: pick('toplam', r.totals, known.totals, known.totals),
        ...(r.states?.length ? { states: r.states } : {}),
      }
    }),
  }
}

/** Çözülmüş hâli yazılır: kayda sonradan eklenen alan mevcut raporu kendiliğinden değiştirmez. */
export const outputInput = (o: Output): OutputInput => ({
  ...(o.export ? { export: true } : {}),
  ...(o.reports.length
    ? {
        reports: o.reports.map((r) => ({
          id: r.id,
          label: r.label,
          date: r.date.name,
          filters: r.filters.map((x) => x.name),
          groups: r.groups.map((x) => x.name),
          totals: r.totals.map((x) => x.name),
          ...(r.states ? { states: r.states } : {}),
        })),
      }
    : {}),
})

/** İzinler rollere verilmiş olabilir: tek tek raporlar değişir, bölümün tamamı kalkmaz. */
export function checkOutputChange(before: Output, after: Output): void {
  if (before.export && !after.export) throw new FieldSpecError('dışa aktarma sonradan kapatılamaz (izni rollere verilmiş olabilir)')
  if (before.reports.length && !after.reports.length) throw new FieldSpecError('raporların tümü sonradan kaldırılamaz (izni rollere verilmiş olabilir)')
}
