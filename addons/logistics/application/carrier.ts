/**
 * Nakliyeciler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  pageInput,
  tablePage,
  TEXT_FORMATS,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateCarrier,
  DeleteCarrier,
  GetCarrier,
  ListCarriers,
  PageCarriers,
  UpdateCarrier,
  type CarrierKind,
  type CarrierLicence,
  type CarrierDto,
  type CarrierInput,
} from '../contracts/index.ts'

import type { RecordRules } from './rules.ts'

export type CarrierRow = {
  id: string
  company_id: string
  partner_id: string
  name: string
  kind: string
  licence: string | null
  licence_no: string
  contact_name: string
  phone: string
  regions: string
  active: number
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'logistics.carrier.read' } as const
const CREATE = { permission: 'logistics.carrier.create' } as const
const UPDATE = { permission: 'logistics.carrier.update' } as const
const DELETE = { permission: 'logistics.carrier.delete' } as const
const RESOURCE = 'logistics.carrier'


export function toCarrier(r: CarrierRow): CarrierDto {
  return {
    id: r.id,
    partnerId: r.partner_id,
    name: r.name,
    kind: r.kind as CarrierKind,
    licence: r.licence as CarrierLicence | null,
    licenceNo: r.licence_no,
    contactName: r.contact_name,
    phone: r.phone,
    regions: r.regions,
    active: r.active === 1,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readCarrierInput(r: InputReader): CarrierInput {
  const partnerId = r.text('partnerId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const kind = r.text('kind', { required: true, pattern: /^(company|owner)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const licence = r.text('licence', { pattern: /^(K1|K3|L1|L2|TIO|C2|C1|K2|none)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const licenceNo = r.text('licenceNo', { max: 200 }) ?? ''
  const contactName = r.text('contactName', { max: 200 }) ?? ''
  const phone = r.text('phone', { max: 200, pattern: TEXT_FORMATS.phone.pattern, patternMessage: TEXT_FORMATS.phone.message }) ?? ''
  const regions = r.text('regions', { max: 200 }) ?? ''
  const active = r.bool('active') ?? true
  const notes = r.text('notes', { max: 2000 }) ?? ''
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    licenceNo: ['K1', 'K3', 'L1', 'L2', 'TIO', 'C2', 'C1', 'K2'].includes(licence ?? ''),
  }
  return {
    partnerId: partnerId as string,
    name,
    kind: kind as CarrierKind,
    ...(licence !== undefined ? { licence: licence as CarrierLicence } : {}),
    licenceNo: shown.licenceNo ? licenceNo : '',
    contactName,
    phone,
    regions,
    active,
    notes,
  }
}

const columnsOf = (input: CarrierInput) => ({
    partner_id: input.partnerId,
    name: input.name,
    kind: input.kind,
    licence: input.licence ?? null,
    licence_no: input.licenceNo ?? '',
    contact_name: input.contactName ?? '',
    phone: input.phone ?? '',
    regions: input.regions ?? '',
    active: input.active ? 1 : 0,
    notes: input.notes ?? '',
})

/** Birlikte benzersiz alanlar; biri boşsa kayıt kurala girmez. Eşzamanlı kaydı tablodaki benzersiz indeks durdurur. */
async function assertUniqueSets(table: ScopedTable<CarrierRow>, input: CarrierInput, selfId?: string) {
  const sets: ReadonlyArray<{ where: Partial<CarrierRow>; paths: readonly string[]; message: string }> = [
    { where: { partner_id: input.partnerId }, paths: ['partnerId'], message: __('bu değerle kayıt var') },
  ]
  for (const { where, paths, message } of sets) {
    if (Object.values(where).some((v) => v === null || v === '')) continue
    const clash = await table.findOne(where)
    if (clash && clash.id !== selfId) throw new ValidationError(__('Geçersiz girdi'), paths.map((path) => ({ path, message })))
  }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/carrier-refs.ts). */
export interface CarrierRefs {
  partnerId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: CarrierRefs, input: CarrierInput, before?: CarrierRow) {
  const links = [
    { path: 'partnerId', value: input.partnerId, old: before?.partner_id, find: refs.partnerId },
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
export const carrierChanges = (before: CarrierRow, after: CarrierRow) =>
  auditDiff({ ...toCarrier(before) }, { ...toCarrier(after) }, ['partnerId', 'name', 'kind', 'licence', 'licenceNo', 'contactName', 'phone', 'regions', 'active', 'notes'])

export function carrierQueryHandlers(table: ScopedTable<CarrierRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, CarrierDto[]> = {
    query: ListCarriers,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toCarrier)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<CarrierDto>> = {
    query: PageCarriers,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['name', 'asc']] },
        grid,
        { name: 'name', contactName: 'contact_name', phone: 'phone', regions: 'regions' }
      )
      return { ...found, rows: found.rows.map(toCarrier) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CarrierDto> = {
    query: GetCarrier,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Nakliyeci bulunamadı.'))
      return toCarrier(row)
    },
  }
  return [list, page, get]
}

export function carrierCommandHandlers(table: ScopedTable<CarrierRow>, refs: CarrierRefs, rules: RecordRules<CarrierInput, CarrierRow> = {}) {
  const create: CommandHandlerRegistration<CarrierInput, CarrierDto> = {
    command: CreateCarrier,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readCarrierInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUniqueSets(table, input)
      await assertRefs(refs, input)
      const derived = await rules.write?.(input, ctx)
      const now = ctx.now().toISOString()
      const row: CarrierRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      Object.assign(row, await rules.saved?.(row, ctx))
      ctx.audit.resource(RESOURCE, row.id)
      return toCarrier(row)
    },
  }

  const update: CommandHandlerRegistration<CarrierInput & { id: string; version: number }, CarrierDto> = {
    command: UpdateCarrier,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readCarrierInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Nakliyeci bulunamadı.'))
      await assertUniqueSets(table, input, before.id)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write?.(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: CarrierRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id, carrierChanges(before, after))
      return toCarrier(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCarrier,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Nakliyeci bulunamadı.'))
      await rules.remove?.(row, ctx)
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

  return [create, update, remove]
}
