/**
 * Sayım satırları: sayım başlayınca kapsamdaki kıymetler listeye gelir; etiketi okutulan bulundu sayılır, listede
 * olmayan kıymet "beklenmeyen" olarak eklenir, sayım bitince okutulmayanlar eksik kalır.
 */
import { NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetCountLines, OpenCountTransfer, SaveCountLines, ScanCountAsset, type CountLineDto, type CountResult, type TransferDocumentInput } from '../contracts/index.ts'
import type { CountRow } from './value-rows.ts'
import type { AssetRow, ScheduleTables } from './rows.ts'
import { invalid } from './value-change.ts'

export type CountLineRow = {
  id: string
  company_id: string
  count_id: string
  asset_id: string
  expected_location_id: string | null
  result: string
  note: string
  scanned_at: string | null
}
export type CountTables = ScheduleTables & { readonly counts: ScopedTable<CountRow>; readonly countLines: ScopedTable<CountLineRow> }

const RESOURCE = 'assets.count'
const IN_USE = { in: ['in_service', 'fully_depreciated'] }

export async function openCountLines(t: CountTables, ctx: HandlerContext, count: CountRow): Promise<void> {
  const assets = await t.assets.select({ where: { status: IN_USE, ...(count.location_id ? { location_id: count.location_id } : {}) } })
  for (const asset of assets) await insertLine(t, ctx, count, asset, 'pending')
}

export async function closeCountLines(t: CountTables, count: CountRow): Promise<void> {
  if (!(await t.countLines.count({ count_id: count.id }))) throw new ValidationError(__('Sayılan kıymet yok; en az bir etiket okutun ya da sayımı iptal edin.'), [])
  await t.countLines.update({ count_id: count.id, result: 'pending' }, { result: 'missing' })
}

async function insertLine(t: CountTables, ctx: HandlerContext, count: CountRow, asset: AssetRow, result: CountResult): Promise<CountLineRow> {
  const row: CountLineRow = {
    id: ctx.newId(),
    company_id: count.company_id,
    count_id: count.id,
    asset_id: asset.id,
    expected_location_id: asset.location_id,
    result,
    note: '',
    scanned_at: result === 'pending' ? null : ctx.now().toISOString(),
  }
  await t.countLines.insert(row)
  return row
}

const toLine = (r: CountLineRow, asset: AssetRow): CountLineDto => ({
  id: r.id,
  assetId: asset.id,
  code: asset.code,
  name: asset.name,
  serialNo: asset.serial_no,
  barcode: asset.barcode,
  expectedLocationId: r.expected_location_id,
  result: r.result as CountResult,
  note: r.note,
})

export function countLineQueryHandlers(t: CountTables) {
  const lines: QueryHandlerRegistration<{ id: string }, CountLineDto[]> = {
    query: GetCountLines,
    access: { permission: 'assets.count.read' },
    validate: readId,
    async handle({ id }) {
      const rows = await t.countLines.find({ count_id: id })
      const assets = new Map((await t.assets.select({ where: { id: { in: rows.map((r) => r.asset_id) } } })).map((a) => [a.id, a]))
      return rows.map((r) => toLine(r, assets.get(r.asset_id)!)).sort((a, b) => a.code.localeCompare(b.code, 'tr'))
    },
  }
  return [lines]
}

function readId(input: unknown) {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

async function counting(t: CountTables, id: string): Promise<CountRow> {
  const count = await t.counts.lockForUpdate({ id })
  if (!count) throw new NotFoundError(__('Kıymet sayımı bulunamadı.'))
  if (count.status !== 'counting') throw new ValidationError(__('Kıymet yalnızca süren sayımda işaretlenir; önce sayımı başlatın.'), [])
  return count
}

/** `openTransfer`: transfer taslağını modülün kendi komutuyla açar, izni ve kuralları aynıdır. */
export function countLineCommandHandlers(t: CountTables, openTransfer: (input: TransferDocumentInput) => Promise<{ readonly id: string }>) {
  const scan: CommandHandlerRegistration<{ id: string; code: string }, CountLineDto> = {
    command: ScanCountAsset,
    access: { permission: 'assets.count.update' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const code = (r.text('code', { required: true, max: 200 }) ?? '').trim()
      r.done()
      return { id, code }
    },
    async handle({ id, code }, ctx) {
      const count = await counting(t, id)
      const serials = await t.assets.find({ serial_no: code })
      const asset = (await t.assets.findOne({ barcode: code })) ?? (await t.assets.findOne({ code: code.toUpperCase() })) ?? (serials.length === 1 ? serials[0] : undefined)
      if (!asset) throw invalid('code', serials.length ? __('"{code}" seri numarası birden çok kartta; kıymet kodunu yazın', { code }) : __('"{code}" etiketli kıymet yok', { code }))
      if (asset.status !== 'in_service' && asset.status !== 'fully_depreciated')
        throw invalid('code', `${asset.code} ${asset.status === 'draft' ? __('henüz kullanıma alınmamış') : __('elden çıkarılmış')}`)
      const line = await t.countLines.findOne({ count_id: id, asset_id: asset.id })
      if (!line) return toLine(await insertLine(t, ctx, count, asset, 'unexpected'), asset)
      if (line.result !== 'pending') return toLine(line, asset)
      const patch = { result: 'found', scanned_at: ctx.now().toISOString() }
      await t.countLines.update({ id: line.id }, patch)
      return toLine({ ...line, ...patch }, asset)
    },
  }

  const save: CommandHandlerRegistration<{ id: string; lines: ReadonlyArray<{ id: string; found: boolean; note?: string }> }, void> = {
    command: SaveCountLines,
    access: { permission: 'assets.count.update' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const raw = (input as { lines?: unknown } | null)?.lines
      if (!Array.isArray(raw) || raw.length > 5000) r.issues.push({ path: 'lines', message: __('en çok 5000 öğelik liste olmalı') })
      const lines = (Array.isArray(raw) ? raw.slice(0, 5000) : []).map((x, i) => {
        const lr = new InputReader(x ?? {})
        const line = { id: lr.text('id', { required: true, pattern: ID }) ?? '', found: lr.bool('found') ?? false, note: lr.text('note', { max: 500 }) ?? '' }
        r.absorb(`lines.${i}`, lr)
        return line
      })
      r.done()
      return { id, lines }
    },
    async handle(input, ctx) {
      const count = await counting(t, input.id)
      const rows = new Map((await t.countLines.find({ count_id: count.id })).map((r) => [r.id, r]))
      for (const [i, line] of input.lines.entries()) {
        const row = rows.get(line.id)
        if (!row) throw invalid(`lines.${i}.id`, __('bu sayımda olmayan satır'))
        // Beklenmeyen kıymetin işareti kalkarsa satır da kalkar.
        if (row.result === 'unexpected' && !line.found) {
          await t.countLines.delete({ id: row.id })
          continue
        }
        const result = row.result === 'unexpected' ? row.result : line.found ? 'found' : 'pending'
        if (result === row.result && line.note === row.note) continue
        await t.countLines.update({ id: row.id }, { result, note: line.note ?? '', scanned_at: result === 'pending' ? null : (row.scanned_at ?? ctx.now().toISOString()) })
      }
      ctx.audit.resource(RESOURCE, count.id)
    },
  }

  const transfer: CommandHandlerRegistration<{ id: string }, { transferId: string }> = {
    command: OpenCountTransfer,
    access: { permission: 'assets.transfer.create' },
    validate: readId,
    async handle({ id }, ctx) {
      const count = await t.counts.lockForUpdate({ id })
      if (!count) throw new NotFoundError(__('Kıymet sayımı bulunamadı.'))
      if (count.status !== 'done' || !count.location_id) throw new ValidationError(__('Yer farkı yalnızca biten ve tek yerde yapılan sayımdan transfere çevrilir.'), [])
      const lines = await t.countLines.find({ count_id: id, result: 'unexpected' })
      const assets = await t.assets.select({ where: { id: { in: lines.map((l) => l.asset_id) }, status: IN_USE, location_id: { not: count.location_id } } })
      const nowhere = await t.assets.select({ where: { id: { in: lines.map((l) => l.asset_id) }, status: IN_USE, location_id: null } })
      const misplaced = [...new Map([...assets, ...nowhere].map((a) => [a.id, a])).values()]
      if (!misplaced.length) throw new ValidationError(__('Yeri düzeltilecek kıymet kalmadı.'), [])
      const created = await openTransfer({
        happenedOn: count.counted_on,
        locationId: count.location_id,
        notes: sourceText('{number} sayımında bu yerde görüldü.', { number: count.number }),
        lines: misplaced.map((a) => ({ assetId: a.id })),
      })
      ctx.audit.resource(RESOURCE, id)
      return { transferId: created.id }
    },
  }
  return [scan, save, transfer]
}
