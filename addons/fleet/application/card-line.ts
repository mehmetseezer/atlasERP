/**
 * Yakıt kartı ekstresi: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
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
  CreateCardLine,
  DeleteCardLine,
  GetCardLine,
  ListCardLines,
  PageCardLines,
  UpdateCardLine,
  PostCardLine,
  IgnoreCardLine,
  ReopenCardLine,
  CardLineMachine,
  type CardLineStatus,
  type CardLineDto,
  type CardLineInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type CardLineRow = {
  id: string
  company_id: string
  plate: string
  vehicle_id: string | null
  fueled_on: string
  liters: string
  amount: string
  odometer: number | null
  station: string
  card_no: string
  receipt_no: string
  problem: string
  statement: string
  fuel_log_id: string | null
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'fleet.card-line.read' } as const
const CREATE = { permission: 'fleet.card-line.create' } as const
const UPDATE = { permission: 'fleet.card-line.update' } as const
const DELETE = { permission: 'fleet.card-line.delete' } as const
const RESOURCE = 'fleet.card-line'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toCardLine(r: CardLineRow): CardLineDto {
  return {
    id: r.id,
    plate: r.plate,
    vehicleId: r.vehicle_id,
    fueledOn: r.fueled_on,
    liters: r.liters,
    amount: r.amount,
    odometer: r.odometer,
    station: r.station,
    cardNo: r.card_no,
    receiptNo: r.receipt_no,
    problem: r.problem,
    statement: r.statement,
    fuelLogId: r.fuel_log_id,
    status: r.status as CardLineStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readCardLineInput(r: InputReader): CardLineInput {
  const plate = r.text('plate', { required: true, max: 200 }) ?? ''
  const vehicleId = r.text('vehicleId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const fueledOn = r.text('fueledOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const liters = r.text('liters', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('liters', liters, { min: '0.001' })
  const amount = r.text('amount', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0' })
  const odometer = r.int('odometer', { min: 0 })
  const station = r.text('station', { max: 200 }) ?? ''
  const cardNo = r.text('cardNo', { max: 200 }) ?? ''
  const receiptNo = r.text('receiptNo', { max: 200 }) ?? ''
  return {
    plate,
    ...(vehicleId !== undefined ? { vehicleId } : {}),
    fueledOn: fueledOn as string,
    liters: liters as string,
    amount: amount as string,
    ...(odometer !== undefined ? { odometer } : {}),
    station,
    cardNo,
    receiptNo,
  }
}

const columnsOf = (input: CardLineInput) => ({
    plate: input.plate,
    vehicle_id: input.vehicleId ?? null,
    fueled_on: input.fueledOn,
    liters: input.liters,
    amount: input.amount,
    odometer: input.odometer ?? null,
    station: input.station ?? '',
    card_no: input.cardNo ?? '',
    receipt_no: input.receiptNo ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/card-line-refs.ts). */
export interface CardLineRefs {
  vehicleId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: CardLineRefs, input: Partial<Record<'vehicleId', string | null>>, before?: CardLineRow) {
  const links = [
    { path: 'vehicleId', value: input.vehicleId, old: before?.vehicle_id, find: refs.vehicleId },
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

const statusLabel = (id: string) => CardLineMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: CardLineRow) {
  if (row.status !== CardLineMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(CardLineMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof CardLineMachine.transitions)[number]['id'], (r: InputReader) => Partial<CardLineRow>>> = {
  'post': (r) => {
    const vehicleId = r.text('vehicleId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
    return {
      vehicle_id: vehicleId as string,
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<CardLineRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
/** Satırdan yakıt kaydı açar; kaydın kimliğini döner. */
export type PostLine = (ctx: HandlerContext, line: CardLineRow, vehicleId: string) => Promise<string>
function transition(
  table: ScopedTable<CardLineRow>,
  refs: CardLineRefs,
  command: CommandHandlerRegistration<StepInput, CardLineDto>['command'],
  id: (typeof CardLineMachine.transitions)[number]['id'],
  post?: PostLine
): CommandHandlerRegistration<StepInput, CardLineDto> {
  const step = CardLineMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `fleet.card-line.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const asked = ASKED[id]?.(r)
      r.done()
      return { id: recordId, version, ...(asked ? { asked } : {}) }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Yakıt kartı satırı bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      await assertRefs(refs, { vehicleId: input.asked?.vehicle_id ?? null }, before)
      const posted = post ? { fuel_log_id: await post(ctx, before, input.asked!.vehicle_id!), problem: '' } : {}
      const patch = { ...input.asked, ...posted, status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toCardLine({ ...before, ...patch, version })
    },
  }
}

export function cardLineQueryHandlers(table: ScopedTable<CardLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, CardLineDto[]> = {
    query: ListCardLines,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['fueled_on', 'desc'], ['created_at', 'desc']] })).map(toCardLine)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<CardLineDto>> = {
    query: PageCardLines,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(CardLineMachine) } }] }, orderBy: [['fueled_on', 'desc'], ['created_at', 'desc']] },
        grid,
        { plate: 'plate', vehicleId: 'vehicle_id' }
      )
      return { ...found, rows: found.rows.map(toCardLine) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CardLineDto> = {
    query: GetCardLine,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Yakıt kartı satırı bulunamadı.'))
      return toCardLine(row)
    },
  }
  return [list, page, get]
}

export function cardLineCommandHandlers(table: ScopedTable<CardLineRow>, refs: CardLineRefs, rules: RecordRules<CardLineInput, CardLineRow>, post: PostLine) {
  const create: CommandHandlerRegistration<CardLineInput, CardLineDto> = {
    command: CreateCardLine,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readCardLineInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: CardLineRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        problem: '',
        statement: '',
        fuel_log_id: null,
        ...derived,
        status: CardLineMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toCardLine(row)
    },
  }

  const update: CommandHandlerRegistration<CardLineInput & { id: string; version: number }, CardLineDto> = {
    command: UpdateCardLine,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readCardLineInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Yakıt kartı satırı bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toCardLine({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCardLine,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Yakıt kartı satırı bulunamadı.'))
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

  return [create, update, remove, transition(table, refs, PostCardLine, 'post', post), transition(table, refs, IgnoreCardLine, 'ignore'), transition(table, refs, ReopenCardLine, 'reopen')]
}
