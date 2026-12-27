/** Belge serileri (iş kuralı 4): 3 karakterli önek, yıl başında 1'den başlayan sıra. */
import { ConflictError, DomainError, NotFoundError, __, translated } from '@atlas/kernel'
import { localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CreateSeries,
  DeleteSeries,
  ListSeries,
  SetDefaultSeries,
  type SeriesDto,
  type SeriesInput,
} from '../contracts/index.ts'
import { MAX_SEQUENCE, PREFIX, documentNumber, type Kind } from '../domain/document.ts'
import { SERIES_RESOURCE, failOn, readId, validator, type EDocumentDeps } from './deps.ts'
import type { SeriesRow } from './rows.ts'

const MANAGE = { permission: 'edocument.settings.manage' } as const
const KIND_LABEL: Record<Kind, string> = translated({ efatura: 'e-Fatura', earsiv: 'e-Arşiv', eirsaliye: 'e-İrsaliye' })

const isUsed = (s: SeriesRow) => s.next_no > s.start_no
const toSeries = (s: SeriesRow): SeriesDto => ({
  id: s.id,
  kind: s.kind,
  prefix: s.prefix,
  year: s.year,
  nextNo: s.next_no,
  preview: documentNumber(s.prefix, s.year, s.next_no),
  isDefault: s.is_default === 1,
  isUsed: isUsed(s),
})

/**
 * Türün varsayılan serisinden sıradaki numara. Yılın satırı yoksa önek aynı kalır, sıra 1'den başlar. Çağıran
 * transaction'ında çalışır: fatura kesinleşmezse numara tüketilmez.
 */
export async function nextNumber(
  deps: EDocumentDeps,
  ctx: Pick<HandlerContext, 'now' | 'newId' | 'companyId'>,
  kind: Kind,
  year: number
): Promise<string> {
  const defaults = await deps.t.series.find({ kind, is_default: 1 }, { orderBy: [['year', 'desc']] })
  const prefix = defaults[0]?.prefix
  if (!prefix)
    throw new DomainError(__('{kind} serisi tanımlı değil; e-Belge · Kurulum · Seriler ekranından ekleyin.', { kind: KIND_LABEL[kind] }))
  const now = ctx.now().toISOString()
  const row = await deps.t.series.findOne({ prefix, year })
  const no = row?.next_no ?? 1
  if (no > MAX_SEQUENCE) throw new DomainError(__('{prefix}{year} serisinin sırası doldu; yeni bir seri açın.', { prefix, year }))
  if (row) await deps.t.series.update({ id: row.id }, { next_no: no + 1, updated_at: now })
  else
    await deps.t.series.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      kind,
      prefix,
      year,
      start_no: 1,
      next_no: no + 1,
      is_default: 1,
      version: 1,
      created_at: now,
      updated_at: now,
    })
  return documentNumber(prefix, year, no)
}

export function seriesHandlers(deps: EDocumentDeps) {
  const { series } = deps.t
  const load = async (id: string) => {
    const row = await series.findOne({ id })
    if (!row) throw new NotFoundError(__('Seri bulunamadı.'))
    return row
  }
  const list: QueryHandlerRegistration<Record<string, never>, SeriesDto[]> = {
    query: ListSeries,
    access: MANAGE,
    async handle() {
      const rows = await series.find({}, { orderBy: [['kind', 'desc'], ['prefix', 'asc'], ['year', 'desc']] })
      return rows.map(toSeries)
    },
  }
  const create: CommandHandlerRegistration<SeriesInput, SeriesDto> = {
    command: CreateSeries,
    access: MANAGE,
    validate: validator((r) => {
      const kind = r.text('kind', { required: true }) ?? ''
      if (kind && !(kind in KIND_LABEL)) r.issues.push({ path: 'kind', message: __('geçersiz tür') })
      const year = r.int('year', { min: 2020, max: 2099 })
      const nextNo = r.int('nextNo', { min: 1, max: MAX_SEQUENCE })
      return {
        kind: kind as Kind,
        prefix: r.text('prefix', { required: true, pattern: PREFIX, patternMessage: __('3 büyük harf ya da rakam (Türkçe karakter olmadan)') }) ?? '',
        ...(year === undefined ? {} : { year }),
        ...(nextNo === undefined ? {} : { nextNo }),
      }
    }),
    async handle(input, ctx) {
      const year = input.year ?? Number(localDate(ctx.now()).slice(0, 4))
      const same = await series.find({ prefix: input.prefix })
      if (same.some((s) => s.kind !== input.kind))
        failOn([{ path: 'prefix', message: __('bu önek başka bir belge türünde kullanılıyor') }])
      if (same.some((s) => s.year === year))
        failOn([{ path: 'prefix', message: __('bu önek {year} yılında zaten tanımlı', { year }) }])
      const now = ctx.now().toISOString()
      const row: SeriesRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        kind: input.kind,
        prefix: input.prefix,
        year,
        start_no: input.nextNo ?? 1,
        next_no: input.nextNo ?? 1,
        // Türün ilk serisi varsayılandır; önek önceki yıldan sürüyorsa durumunu korur.
        is_default: same[0]?.is_default ?? ((await series.count({ kind: input.kind, is_default: 1 })) ? 0 : 1),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await series.insert(row)
      ctx.audit.resource(SERIES_RESOURCE, row.id, {
        kind: { after: row.kind },
        prefix: { after: row.prefix },
        year: { after: row.year },
        nextNo: { after: row.next_no },
      })
      return toSeries(row)
    },
  }
  const setDefault: CommandHandlerRegistration<{ id: string }, SeriesDto> = {
    command: SetDefaultSeries,
    access: MANAGE,
    validate: validator(readId),
    async handle({ id }, ctx) {
      const row = await load(id)
      const before = await series.findOne({ kind: row.kind, is_default: 1 })
      const updated_at = ctx.now().toISOString()
      await series.update({ kind: row.kind }, { is_default: 0, updated_at })
      await series.update({ kind: row.kind, prefix: row.prefix }, { is_default: 1, updated_at })
      ctx.audit.resource(SERIES_RESOURCE, row.id, { defaultPrefix: { before: before?.prefix ?? '', after: row.prefix } })
      return toSeries(await load(id))
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteSeries,
    access: MANAGE,
    validate: validator(readId),
    async handle({ id }, ctx) {
      const row = await load(id)
      if (isUsed(row)) throw new ConflictError(__('Belgede kullanılmış seri silinemez; başka bir seriyi varsayılan yapın.'))
      const others = await series.find({ kind: row.kind })
      if (row.is_default && others.some((s) => s.id !== id && !s.is_default) && !others.some((s) => s.id !== id && s.is_default))
        throw new ConflictError(__('Varsayılan seri silinemez; önce başka bir seriyi varsayılan yapın.'))
      await series.delete({ id })
      ctx.audit.resource(SERIES_RESOURCE, id, { prefix: { before: row.prefix }, year: { before: row.year } })
    },
  }
  return { queries: [list], commands: [create, setDefault, remove] }
}
