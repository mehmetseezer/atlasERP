/**
 * Ürün reçeteleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateBom,
  DeleteBom,
  GetBom,
  ListBoms,
  PageBoms,
  UpdateBom,
  ActivateBom,
  ReviseBom,
  ArchiveBom,
  BomMachine,
  type BomStatus,
  type BomKind,
  type BomDto,
  type BomDetailDto,
  type BomDocumentInput,
  type BomInput,
} from '../contracts/index.ts'
import type { BomRow } from './rows.ts'
import { bomProblems } from '../domain/bom.ts'
import { assertBomRules } from './bom-rules.ts'
import type { ProductionDeps } from './ports.ts'
import {
  assertBomLineRefs,
  findBomLines,
  readBomLines,
  saveBomLines,
  type BomLineRefs,
  type BomLineRow,
} from './bom-line.ts'

export type { BomRow }

const READ = { permission: 'manufacturing.bom.read' } as const
const CREATE = { permission: 'manufacturing.bom.create' } as const
const UPDATE = { permission: 'manufacturing.bom.update' } as const
const DELETE = { permission: 'manufacturing.bom.delete' } as const
const RESOURCE = 'manufacturing.bom'
const CODE = /^[A-Z0-9_-]+$/
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toBom(r: BomRow): BomDto {
  return {
    id: r.id,
    code: r.code,
    variantId: r.variant_id,
    revision: r.revision,
    kind: r.kind as BomKind,
    qty: r.qty,
    routingId: r.routing_id,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    isDefault: r.is_default === 1,
    notes: r.notes,
    status: r.status as BomStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readBomInput(r: InputReader): BomInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const variantId = r.text('variantId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const revision = r.text('revision', { required: true, max: 200 }) ?? ''
  const kind = r.text('kind', { required: true, pattern: /^(normal|phantom)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const qty = r.text('qty', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const routingId = r.text('routingId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const validFrom = r.text('validFrom', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const validTo = r.text('validTo', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  if (Number(qty) <= 0) r.issues.push({ path: 'qty', message: __('sıfırdan büyük olmalı') })
  if (validFrom && validTo && validTo < validFrom) r.issues.push({ path: 'validTo', message: __('başlangıçtan önce olamaz') })
  const isDefault = r.bool('isDefault') ?? true
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    code,
    variantId: variantId as string,
    revision,
    kind: kind as BomKind,
    qty: qty as string,
    ...(routingId !== undefined ? { routingId } : {}),
    ...(validFrom !== undefined ? { validFrom } : {}),
    ...(validTo !== undefined ? { validTo } : {}),
    isDefault,
    notes,
  }
}

const columnsOf = (input: BomInput) => ({
    code: input.code,
    variant_id: input.variantId,
    revision: input.revision,
    kind: input.kind,
    qty: input.qty,
    routing_id: input.routingId ?? null,
    valid_from: input.validFrom ?? null,
    valid_to: input.validTo ?? null,
    is_default: input.isDefault ? 1 : 0,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends BomInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Reçete kodu şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<BomRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/bom-refs.ts). */
export interface BomRefs {
  variantId(id: string): Promise<unknown>
  routingId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: BomRefs, input: BomInput, before?: BomRow) {
  const links = [
    { path: 'variantId', value: input.variantId, old: before?.variant_id, find: refs.variantId },
    { path: 'routingId', value: input.routingId, old: before?.routing_id, find: refs.routingId },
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
export const bomChanges = (before: BomRow, after: BomRow) =>
  auditDiff({ ...toBom(before) }, { ...toBom(after) }, ['code', 'variantId', 'revision', 'kind', 'qty', 'routingId', 'validFrom', 'validTo', 'isDefault', 'notes', 'status'])

/** Kayıt ve satırları */
async function detail(lines: ScopedTable<BomLineRow>, row: BomRow): Promise<BomDetailDto> {
  return { ...toBom(row), lines: await findBomLines(lines, row.id) }
}

/** Belge kesinleşmeden önceki denetim: en az bir satır ve domain/bom.ts içindeki kurallar. */
function assertComplete(items: Parameters<typeof bomProblems>[0]) {
  const problems = bomProblems(items)
  if (problems.length) throw new ValidationError(problems.join(' '), [])
}

const statusLabel = (id: string) => BomMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: BomRow) {
  if (row.status !== BomMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(BomMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

/** Kayıtlı reçeteyi kural denetiminin girdisine çevirir. */
const toDocument = (d: BomDetailDto) => ({
  variantId: d.variantId,
  kind: d.kind,
  qty: d.qty,
  ...(d.routingId ? { routingId: d.routingId } : {}),
  lines: d.lines.map(({ operationNo, ...l }) => ({ ...l, ...(operationNo ? { operationNo } : {}) })),
})

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  deps: ProductionDeps,
  table: ScopedTable<BomRow>,
  lines: ScopedTable<BomLineRow>,
  command: CommandHandlerRegistration<{ id: string; version: number }, BomDetailDto>['command'],
  id: (typeof BomMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, BomDetailDto> {
  const step = BomMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `manufacturing.bom.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Ürün reçetesi bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      if (step.requireLines) {
        const record = await detail(lines, before)
        assertComplete(record.lines)
        await assertBomRules(deps, toDocument(record), before.id)
      }
      // Bir ürünün kullanımda tek varsayılan reçetesi olur.
      if (id === 'activate' && before.is_default === 1) await table.update({ variant_id: before.variant_id, status: 'active', is_default: 1 }, { is_default: 0 })
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: BomRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, bomChanges(before, after))
      return detail(lines, after)
    },
  }
}

export function bomQueryHandlers(table: ScopedTable<BomRow>, lines: ScopedTable<BomLineRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, BomDto[]> = {
    query: ListBoms,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toBom)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<BomDto>> = {
    query: PageBoms,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(BomMachine) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', variantId: 'variant_id', revision: 'revision', routingId: 'routing_id' }
      )
      return { ...found, rows: found.rows.map(toBom) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, BomDetailDto> = {
    query: GetBom,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Ürün reçetesi bulunamadı.'))
      return detail(lines, row)
    },
  }
  return [list, page, get]
}

export function bomCommandHandlers(table: ScopedTable<BomRow>, lines: ScopedTable<BomLineRow>, refs: BomRefs, lineRefs: BomLineRefs, deps: ProductionDeps) {
  const create: CommandHandlerRegistration<BomDocumentInput, BomDetailDto> = {
    command: CreateBom,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom({ ...readBomInput(r), lines: readBomLines(input, r) }, input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      await assertRefs(refs, input)
      await assertBomLineRefs(lineRefs, input.lines)
      await assertBomRules(deps, input)
      const now = ctx.now().toISOString()
      const row: BomRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        status: BomMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      await saveBomLines(lines, ctx, row.id, input.lines)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return detail(lines, row)
    },
  }

  const update: CommandHandlerRegistration<BomDocumentInput & { id: string; version: number }, BomDetailDto> = {
    command: UpdateBom,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom({ ...readBomInput(r), lines: readBomLines(input, r) }, input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Ürün reçetesi bulunamadı.'))
      assertEditable(before)
      await assertUnique(table, input.code, before.id)
      await assertRefs(refs, input, before)
      await assertBomLineRefs(lineRefs, input.lines, await lines.find({ bom_id: before.id }))
      await assertBomRules(deps, input, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      await saveBomLines(lines, ctx, before.id, input.lines)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: BomRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, bomChanges(before, after))
      return detail(lines, after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteBom,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Ürün reçetesi bulunamadı.'))
      assertEditable(row)
      try {
        await lines.delete({ bom_id: row.id })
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

  return [create, update, remove, transition(deps, table, lines, ActivateBom, 'activate'), transition(deps, table, lines, ReviseBom, 'revise'), transition(deps, table, lines, ArchiveBom, 'archive')]
}
