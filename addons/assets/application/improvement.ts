/**
 * Değer artışları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, Money, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateImprovement,
  DeleteImprovement,
  GetImprovement,
  ListImprovements,
  PageImprovements,
  UpdateImprovement,
  CompleteImprovement,
  ImprovementMachine,
  type ImprovementStatus,
  type ImprovementDto,
  type ImprovementInput,
} from '../contracts/index.ts'
import { CURRENCY, monthsSince, periodOf } from '../domain/depreciation.ts'
import type { ScheduleTables } from './rows.ts'
import { postedLines } from './schedule.ts'
import { assertCaughtUp, changeValue, invalid, openAsset } from './value-change.ts'

export type ImprovementRow = {
  id: string
  company_id: string
  number: string
  asset_id: string
  happened_on: string
  amount: string
  extra_life_months: number | null
  description: string
  vendor_bill_id: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'assets.improvement.read' } as const
const CREATE = { permission: 'assets.improvement.create' } as const
const UPDATE = { permission: 'assets.improvement.update' } as const
const DELETE = { permission: 'assets.improvement.delete' } as const
const RESOURCE = 'assets.improvement'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ImprovementSequence = translated({
  code: RESOURCE,
  pattern: 'DA-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Değer artışı',
} as const)
const DECIMAL = /^\d{1,13}([.,]\d{1,2})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toImprovement(r: ImprovementRow): ImprovementDto {
  return {
    id: r.id,
    number: r.number,
    assetId: r.asset_id,
    happenedOn: r.happened_on,
    amount: r.amount,
    extraLifeMonths: r.extra_life_months,
    description: r.description,
    vendorBillId: r.vendor_bill_id,
    notes: r.notes,
    status: r.status as ImprovementStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readImprovementInput(r: InputReader): ImprovementInput {
  const assetId = r.text('assetId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const happenedOn = r.text('happenedOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const amount = r.text('amount', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('eksi olmayan, en çok 2 ondalıklı tutar') })?.replace(',', '.') || undefined
  const extraLifeMonths = r.int('extraLifeMonths', { min: 0, max: 600 })
  const description = r.text('description', { required: true, max: 200 }) ?? ''
  const vendorBillId = r.text('vendorBillId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    assetId: assetId as string,
    happenedOn: happenedOn as string,
    amount: amount as string,
    ...(extraLifeMonths !== undefined ? { extraLifeMonths } : {}),
    description,
    ...(vendorBillId !== undefined ? { vendorBillId } : {}),
    notes,
  }
}

const columnsOf = (input: ImprovementInput) => ({
    asset_id: input.assetId,
    happened_on: input.happenedOn,
    amount: input.amount,
    extra_life_months: input.extraLifeMonths ?? null,
    description: input.description,
    vendor_bill_id: input.vendorBillId ?? null,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/improvement-refs.ts). */
export interface ImprovementRefs {
  assetId(id: string): Promise<unknown>
  vendorBillId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ImprovementRefs, input: ImprovementInput, before?: ImprovementRow) {
  const links = [
    { path: 'assetId', value: input.assetId, old: before?.asset_id, find: refs.assetId },
    { path: 'vendorBillId', value: input.vendorBillId, old: before?.vendor_bill_id, find: refs.vendorBillId },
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
export const improvementChanges = (before: ImprovementRow, after: ImprovementRow) =>
  auditDiff({ ...toImprovement(before) }, { ...toImprovement(after) }, ['assetId', 'happenedOn', 'amount', 'extraLifeMonths', 'description', 'vendorBillId', 'notes', 'status'])

const statusLabel = (id: string) => ImprovementMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: ImprovementRow) {
  if (row.status !== ImprovementMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(ImprovementMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

type ImprovementTables = ScheduleTables & { readonly improvements: ScopedTable<ImprovementRow> }

/** Tutarı kartın bedeline ekler ve kalan ömre yayar (iş kuralı 5). Amortismanı bitmiş kıymette ömür uzatılmalıdır. */
async function improve(t: ImprovementTables, ctx: HandlerContext, row: ImprovementRow) {
  const amount = Money.parse(row.amount, CURRENCY)
  if (amount.isZero()) throw invalid('amount', __('sıfırdan büyük olmalı'))
  const asset = await openAsset(t, ctx, row.asset_id, row.happened_on, 'happenedOn')
  const period = periodOf(row.happened_on)
  const posted = (await postedLines(t.depreciationLines, asset.id)).at(-1)
  if (posted && posted.period > period)
    throw invalid('happenedOn', __('{period} döneminin amortismanı kesinleşmiş; tarih bu aydan önce olamaz', { period: posted.period }))
  await assertCaughtUp(t, asset, period, false)
  const extra = row.extra_life_months ?? 0
  let life = asset.useful_life_months! + extra
  if (asset.status === 'fully_depreciated') {
    if (!extra) throw invalid('extraLifeMonths', __('amortismanı bitmiş kıymette zorunlu'))
    life = Math.max(monthsSince(asset.in_service_date!, period), monthsSince(asset.in_service_date!, posted!.period) + 1) + extra
    if (asset.method === 'declining') life = Math.ceil(life / 12) * 12
  }
  await changeValue(t, ctx, asset, { cost: amount, life }, { type: 'improvement', happened_on: row.happened_on, source_id: row.id, source_no: row.number, note: row.description })
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  t: ImprovementTables,
  command: CommandHandlerRegistration<{ id: string; version: number }, ImprovementDto>['command'],
  id: (typeof ImprovementMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, ImprovementDto> {
  const table = t.improvements
  const step = ImprovementMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `assets.improvement.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Değer artışı bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      await improve(t, ctx, before)
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ImprovementRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, improvementChanges(before, after))
      return toImprovement(after)
    },
  }
}

export function improvementQueryHandlers(table: ScopedTable<ImprovementRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ImprovementDto[]> = {
    query: ListImprovements,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toImprovement)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ImprovementDto>> = {
    query: PageImprovements,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(ImprovementMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', assetId: 'asset_id', description: 'description' }
      )
      return { ...found, rows: found.rows.map(toImprovement) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ImprovementDto> = {
    query: GetImprovement,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Değer artışı bulunamadı.'))
      return toImprovement(row)
    },
  }
  return [list, page, get]
}

export function improvementCommandHandlers(t: ImprovementTables, refs: ImprovementRefs) {
  const table = t.improvements
  const create: CommandHandlerRegistration<ImprovementInput, ImprovementDto> = {
    command: CreateImprovement,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readImprovementInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: ImprovementRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ImprovementSequence.code),
        ...columnsOf(input),
        status: ImprovementMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toImprovement(row)
    },
  }

  const update: CommandHandlerRegistration<ImprovementInput & { id: string; version: number }, ImprovementDto> = {
    command: UpdateImprovement,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readImprovementInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Değer artışı bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ImprovementRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, improvementChanges(before, after))
      return toImprovement(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteImprovement,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Değer artışı bulunamadı.'))
      assertEditable(row)
      try {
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

  return [create, update, remove, transition(t, CompleteImprovement, 'complete')]
}
