/**
 * Uygunsuzluklar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateNcr,
  DeleteNcr,
  GetNcr,
  ListNcrs,
  PageNcrs,
  UpdateNcr,
  ReviewNcr,
  DispositionNcr,
  CloseNcr,
  NcrMachine,
  type NcrStatus,
  type NcrSourceType,
  type NcrSeverity,
  type NcrDisposition,
  type NcrDto,
  type NcrInput,
} from '../contracts/index.ts'
import { signalNcr } from './ncr-signals.ts'
import type { QualityDeps } from './deps.ts'
import { applyNcrStep, assertSameGoods, holdNcrHandler } from './ncr-flow.ts'
import type { NcrRow } from './rows.ts'

const READ = { permission: 'quality.ncr.read' } as const
const CREATE = { permission: 'quality.ncr.create' } as const
const UPDATE = { permission: 'quality.ncr.update' } as const
const DELETE = { permission: 'quality.ncr.delete' } as const
const RESOURCE = 'quality.ncr'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const NcrSequence = translated({
  code: RESOURCE,
  pattern: 'UYG-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Uygunsuzluk',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

export function toNcr(r: NcrRow): NcrDto {
  return {
    id: r.id,
    number: r.number,
    subject: r.subject,
    sourceType: r.source_type as NcrSourceType,
    sourceRef: r.source_ref,
    typeId: r.type_id,
    severity: r.severity as NcrSeverity,
    variantId: r.variant_id,
    lotNo: r.lot_no,
    qty: r.qty,
    supplierId: r.supplier_id,
    customerId: r.customer_id,
    responsibleId: r.responsible_id,
    capaId: r.capa_id,
    description: r.description,
    inspectionId: r.inspection_id,
    warehouseId: r.warehouse_id,
    held: r.held === 1,
    serials: r.serials,
    disposition: r.disposition as NcrDisposition | null,
    dispositionNote: r.disposition_note,
    cost: r.cost,
    closedOn: r.closed_on,
    status: r.status as NcrStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readNcrInput(r: InputReader): NcrInput {
  const subject = r.text('subject', { required: true, max: 200 }) ?? ''
  const sourceType = r.text('sourceType', { required: true, pattern: /^(supplier|production|customer|internal)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const sourceRef = r.text('sourceRef', { max: 200 }) ?? ''
  const typeId = r.text('typeId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const severity = r.text('severity', { required: true, pattern: /^(minor|major|critical)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const variantId = r.text('variantId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const lotNo = r.text('lotNo', { max: 200 }) ?? ''
  const qty = r.text('qty', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('qty', qty, { min: '0.001' })
  const supplierId = r.text('supplierId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const customerId = r.text('customerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const responsibleId = r.text('responsibleId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const capaId = r.text('capaId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const description = r.text('description', { max: 2000 }) ?? ''
  return {
    subject,
    sourceType: sourceType as NcrSourceType,
    sourceRef,
    ...(typeId !== undefined ? { typeId } : {}),
    severity: severity as NcrSeverity,
    ...(variantId !== undefined ? { variantId } : {}),
    lotNo,
    ...(qty !== undefined ? { qty } : {}),
    ...(supplierId !== undefined ? { supplierId } : {}),
    ...(customerId !== undefined ? { customerId } : {}),
    ...(responsibleId !== undefined ? { responsibleId } : {}),
    ...(capaId !== undefined ? { capaId } : {}),
    description,
  }
}

const columnsOf = (input: NcrInput) => ({
    subject: input.subject,
    source_type: input.sourceType,
    source_ref: input.sourceRef ?? '',
    type_id: input.typeId ?? null,
    severity: input.severity,
    variant_id: input.variantId ?? null,
    lot_no: input.lotNo ?? '',
    qty: input.qty ?? null,
    supplier_id: input.supplierId ?? null,
    customer_id: input.customerId ?? null,
    responsible_id: input.responsibleId ?? null,
    capa_id: input.capaId ?? null,
    description: input.description ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends NcrInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/ncr-refs.ts). */
export interface NcrRefs {
  typeId(id: string): Promise<unknown>
  variantId(id: string): Promise<unknown>
  supplierId(id: string): Promise<unknown>
  customerId(id: string): Promise<unknown>
  responsibleId(id: string): Promise<unknown>
  capaId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: NcrRefs, input: NcrInput, before?: NcrRow) {
  const links = [
    { path: 'typeId', value: input.typeId, old: before?.type_id, find: refs.typeId },
    { path: 'variantId', value: input.variantId, old: before?.variant_id, find: refs.variantId },
    { path: 'supplierId', value: input.supplierId, old: before?.supplier_id, find: refs.supplierId },
    { path: 'customerId', value: input.customerId, old: before?.customer_id, find: refs.customerId },
    { path: 'responsibleId', value: input.responsibleId, old: before?.responsible_id, find: refs.responsibleId },
    { path: 'capaId', value: input.capaId, old: before?.capa_id, find: refs.capaId },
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
export const ncrChanges = (before: NcrRow, after: NcrRow) =>
  auditDiff({ ...toNcr(before) }, { ...toNcr(after) }, ['subject', 'sourceType', 'sourceRef', 'typeId', 'severity', 'variantId', 'lotNo', 'qty', 'supplierId', 'customerId', 'responsibleId', 'capaId', 'description', 'inspectionId', 'warehouseId', 'held', 'serials', 'disposition', 'dispositionNote', 'cost', 'closedOn', 'status'])

const statusLabel = (id: string) => NcrMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: NcrRow) {
  if (!(NcrMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: NcrRow) {
  if (row.status !== NcrMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(NcrMachine.initial), status: statusLabel(row.status) }), [])
}

/** Düğmenin sorduğu bilgiler; durumla birlikte kayda yazılır. Verilmeyen isteğe bağlı bilgi değişmez. */
const ASKED: Partial<Record<(typeof NcrMachine.transitions)[number]['id'], (r: InputReader) => Partial<NcrRow>>> = {
  'disposition': (r) => {
    const disposition = r.text('disposition', { required: true, pattern: /^(return|rework|scrap|use_as_is)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
    const dispositionNote = r.text('dispositionNote', { max: 2000 }) ?? ''
    return {
      disposition: disposition as string,
      ...(r.has('dispositionNote') ? { disposition_note: dispositionNote } : {}),
    }
  },
  'close': (r) => {
    const cost = r.text('cost', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
    r.range('cost', cost, { min: '0' })
    return {
      ...(r.has('cost') ? { cost: cost ?? null } : {}),
    }
  },
}
/** Durum geçişi girdisi; `asked` doğrulanmış kolon değerleridir. */
interface StepInput {
  readonly id: string
  readonly version: number
  readonly asked?: Partial<NcrRow>
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  deps: QualityDeps,
  command: CommandHandlerRegistration<StepInput, NcrDto>['command'],
  id: (typeof NcrMachine.transitions)[number]['id']
): CommandHandlerRegistration<StepInput, NcrDto> {
  const table = deps.t.ncrs
  const step = NcrMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `quality.ncr.${id}` },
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
      if (!before) throw new NotFoundError(__('Uygunsuzluk bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const effects = await applyNcrStep(deps, ctx, id, { ...before, ...input.asked })
      const patch = { ...input.asked, ...effects, status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: NcrRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, ncrChanges(before, after))
      await signalNcr(ctx, id, toNcr(after), toNcr(before))
      return toNcr(after)
    },
  }
}

export function ncrQueryHandlers(table: ScopedTable<NcrRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, NcrDto[]> = {
    query: ListNcrs,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toNcr)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<NcrDto>> = {
    query: PageNcrs,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(NcrMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', subject: 'subject', sourceRef: 'source_ref', typeId: 'type_id' }
      )
      return { ...found, rows: found.rows.map(toNcr) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, NcrDto> = {
    query: GetNcr,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Uygunsuzluk bulunamadı.'))
      return toNcr(row)
    },
  }
  return [list, page, get]
}

type NewNcr = Pick<NcrRow, 'subject' | 'source_type' | 'severity'> & Partial<Omit<NcrRow, 'id' | 'company_id' | 'number' | 'status' | 'version' | 'created_at' | 'updated_at'>>

/** Elle ve muayene reddinden açılan uygunsuzluk aynı yoldan geçer. */
export async function openNcr(deps: QualityDeps, ctx: HandlerContext, values: NewNcr): Promise<NcrRow> {
  const now = ctx.now().toISOString()
  const row: NcrRow = {
    source_ref: '',
    type_id: null,
    variant_id: null,
    lot_no: '',
    qty: null,
    supplier_id: null,
    customer_id: null,
    responsible_id: null,
    capa_id: null,
    description: '',
    inspection_id: null,
    warehouse_id: '',
    held: 0,
    serials: '',
    disposition: null,
    disposition_note: '',
    cost: null,
    closed_on: null,
    ...values,
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: await ctx.sequences.next(NcrSequence.code),
    status: NcrMachine.initial,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.ncrs.insert(row)
  await signalNcr(ctx, 'create', toNcr(row))
  return row
}

export function ncrCommandHandlers(deps: QualityDeps, refs: NcrRefs) {
  const table = deps.t.ncrs
  const create: CommandHandlerRegistration<NcrInput, NcrDto> = {
    command: CreateNcr,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readNcrInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const row = await openNcr(deps, ctx, columnsOf(input))
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toNcr(row)
    },
  }

  const update: CommandHandlerRegistration<NcrInput & { id: string; version: number }, NcrDto> = {
    command: UpdateNcr,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readNcrInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Uygunsuzluk bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      assertSameGoods(before, columnsOf(input))
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: NcrRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, ncrChanges(before, after))
      await signalNcr(ctx, 'update', toNcr(after), toNcr(before))
      return toNcr(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteNcr,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Uygunsuzluk bulunamadı.'))
      assertDeletable(row)
      if (row.inspection_id || row.held === 1) throw new ConflictError(__('Muayeneden açılan ya da malı karantinada olan uygunsuzluk silinemez.'))
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(deps, ReviewNcr, 'review'), transition(deps, DispositionNcr, 'disposition'), transition(deps, CloseNcr, 'close'), holdNcrHandler(deps, toNcr)]
}
