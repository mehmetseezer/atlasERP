/**
 * Kıymet transferleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  localDate,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateTransfer,
  DeleteTransfer,
  GetTransfer,
  ListTransfers,
  PageTransfers,
  UpdateTransfer,
  CompleteTransfer,
  TransferMachine,
  type TransferStatus,
  type TransferDto,
  type TransferDetailDto,
  type TransferDocumentInput,
  type TransferInput,
  TransferredV1,
  type TransferredLine,
} from '../contracts/index.ts'
import type { ScheduleTables } from './rows.ts'
import { invalid, recordEvent } from './value-change.ts'
import { transferProblems } from '../domain/transfer.ts'
import {
  assertTransferLineRefs,
  findTransferLines,
  readTransferLines,
  saveTransferLines,
  type TransferLineRefs,
  type TransferLineRow,
} from './transfer-line.ts'

export type TransferRow = {
  id: string
  company_id: string
  number: string
  happened_on: string
  location_id: string | null
  custodian_user_id: string | null
  cost_center: string
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'assets.transfer.read' } as const
const CREATE = { permission: 'assets.transfer.create' } as const
const UPDATE = { permission: 'assets.transfer.update' } as const
const DELETE = { permission: 'assets.transfer.delete' } as const
const RESOURCE = 'assets.transfer'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const TransferSequence = translated({
  code: RESOURCE,
  pattern: 'KT-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Kıymet transferi',
} as const)
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toTransfer(r: TransferRow): TransferDto {
  return {
    id: r.id,
    number: r.number,
    happenedOn: r.happened_on,
    locationId: r.location_id,
    custodianUserId: r.custodian_user_id,
    costCenter: r.cost_center,
    notes: r.notes,
    status: r.status as TransferStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTransferInput(r: InputReader): TransferInput {
  const happenedOn = r.text('happenedOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const locationId = r.text('locationId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const custodianUserId = r.text('custodianUserId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const costCenter = r.text('costCenter', { max: 200 }) ?? ''
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    happenedOn: happenedOn as string,
    ...(locationId !== undefined ? { locationId } : {}),
    ...(custodianUserId !== undefined ? { custodianUserId } : {}),
    costCenter,
    notes,
  }
}

const columnsOf = (input: TransferInput) => ({
    happened_on: input.happenedOn,
    location_id: input.locationId ?? null,
    custodian_user_id: input.custodianUserId ?? null,
    cost_center: input.costCenter ?? '',
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/transfer-refs.ts). */
export interface TransferRefs {
  locationId(id: string): Promise<unknown>
  custodianUserId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: TransferRefs, input: TransferInput, before?: TransferRow) {
  const links = [
    { path: 'locationId', value: input.locationId, old: before?.location_id, find: refs.locationId },
    { path: 'custodianUserId', value: input.custodianUserId, old: before?.custodian_user_id, find: refs.custodianUserId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

/** Geçmişte görünen alan farkı */
export const transferChanges = (before: TransferRow, after: TransferRow) =>
  auditDiff({ ...toTransfer(before) }, { ...toTransfer(after) }, ['happenedOn', 'locationId', 'custodianUserId', 'costCenter', 'notes', 'status'])

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<TransferLineRow>, row: TransferRow): Promise<TransferDetailDto> {
  return { ...toTransfer(row), lines: await findTransferLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/transfer.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof transferProblems>[0]) {
  const problems = transferProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

const statusLabel = (id: string) => TransferMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: TransferRow) {
  if (row.status !== TransferMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(TransferMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

type TransferTables = ScheduleTables & {
  readonly transfers: ScopedTable<TransferRow>
  readonly transferLines: ScopedTable<TransferLineRow>
}

/** Belgede dolu olan yer, sorumlu ve masraf merkezini satırlardaki kıymetlere yazar; amortisman planı değişmez. */
async function move(t: TransferTables, ctx: HandlerContext, row: TransferRow) {
  if (!row.location_id && !row.custodian_user_id && !row.cost_center)
    throw new ValidationError(__('Yeni yer, yeni sorumlu ya da yeni masraf merkezi alanlarından en az birini doldurup kaydedin.'), [])
  if (row.happened_on > localDate(ctx.now())) throw invalid('happenedOn', 'gelecek tarih olamaz')
  const moved: TransferredLine[] = []
  for (const line of await findTransferLines(t.transferLines, row.id)) {
    const asset = (await t.assets.lockForUpdate({ id: line.assetId }))!
    const path = `lines.${line.sequence - 1}.assetId`
    if (asset.status === 'disposed') throw invalid(path, __('{code} elden çıkarılmış', { code: asset.code }))
    const patch = {
      ...(row.location_id && row.location_id !== asset.location_id ? { location_id: row.location_id } : {}),
      ...(row.custodian_user_id && row.custodian_user_id !== asset.custodian_user_id ? { custodian_user_id: row.custodian_user_id } : {}),
      ...(row.cost_center && row.cost_center !== asset.cost_center ? { cost_center: row.cost_center } : {}),
    }
    if (!Object.keys(patch).length) throw invalid(path, `${asset.code} zaten bu yer, sorumlu ve masraf merkezinde`)
    await t.assets.updateVersioned({ id: asset.id }, asset.version, { ...patch, updated_at: ctx.now().toISOString() })
    await recordEvent(t, ctx, asset, {
      type: 'transfer',
      happened_on: row.happened_on,
      source_id: row.id,
      source_no: row.number,
      note: line.note,
      ...(patch.location_id ? { from_location_id: asset.location_id, to_location_id: patch.location_id } : {}),
      ...(patch.custodian_user_id ? { from_custodian_id: asset.custodian_user_id, to_custodian_id: patch.custodian_user_id } : {}),
      ...(patch.cost_center ? { from_cost_center: asset.cost_center, to_cost_center: patch.cost_center } : {}),
    })
    moved.push({
      assetId: asset.id,
      ...(patch.location_id ? { ...(asset.location_id ? { fromLocationId: asset.location_id } : {}), toLocationId: patch.location_id } : {}),
      ...(patch.custodian_user_id ? { ...(asset.custodian_user_id ? { fromCustodianUserId: asset.custodian_user_id } : {}), toCustodianUserId: patch.custodian_user_id } : {}),
      ...(patch.cost_center ? { fromCostCenter: asset.cost_center, toCostCenter: patch.cost_center } : {}),
    })
  }
  ctx.publish(TransferredV1, { transferId: row.id, number: row.number, date: row.happened_on, lines: moved }, { aggregateId: row.id })
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: TransferTables,
  command: CommandHandlerRegistration<{ id: string; version: number }, TransferDetailDto>['command'],
  id: (typeof TransferMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, TransferDetailDto> {
  const { transfers: table, transferLines: lines } = t
  const step = TransferMachine.transitions.find((x) => x.id === id)!
  return {
    command: command,
    access: { permission: `assets.transfer.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kıymet transferi bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      if (step.requireLines) assertComplete(await findTransferLines(lines, before.id))
      await move(t, ctx, before)
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: TransferRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, transferChanges(before, after))
      return detail(lines, after)
    },
  }
}

export function transferQueryHandlers(table: ScopedTable<TransferRow>, lines: ScopedTable<TransferLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, TransferDto[]> = {
    query: ListTransfers,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toTransfer)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<TransferDto>> = {
    query: PageTransfers,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(TransferMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', locationId: 'location_id', custodianUserId: 'custodian_user_id', costCenter: 'cost_center' }
      )
      return { ...found, rows: found.rows.map(toTransfer) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TransferDetailDto> = {
    query: GetTransfer,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Kıymet transferi bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function transferCommandHandlers(t: TransferTables, refs: TransferRefs, lineRefs: TransferLineRefs) {
  const { transfers: table, transferLines: lines } = t
  const create: CommandHandlerRegistration<TransferDocumentInput, TransferDetailDto> = {
    command: CreateTransfer,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readTransferInput(r), lines: readTransferLines(input, r) }
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      await assertTransferLineRefs(lineRefs, input.lines)
      const now = ctx.now().toISOString()
      const row: TransferRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(TransferSequence.code),
        ...columnsOf(input),
        status: TransferMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await saveTransferLines(lines, ctx, row.id, input.lines)
      ctx.audit.resource(RESOURCE, row.id)
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<TransferDocumentInput & { id: string; version: number }, TransferDetailDto> = {
    command: UpdateTransfer,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = { ...readTransferInput(r), lines: readTransferLines(input, r) }
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kıymet transferi bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      await assertTransferLineRefs(lineRefs, input.lines, await lines.find({ transfer_id: before.id }))
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveTransferLines(lines, ctx, before.id, input.lines)
      const after: TransferRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, transferChanges(before, after))
      return detail(lines, after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTransfer,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Kıymet transferi bulunamadı.'))
      assertEditable(row)
      try {
        await lines.delete({ transfer_id: row.id })
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(t, CompleteTransfer, 'complete')]
}
