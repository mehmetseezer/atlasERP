/**
 * Belgeler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  brokenRules,
  type RecordRule,
  localDate,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateDocument,
  DeleteDocument,
  GetDocument,
  ListDocuments,
  PageDocuments,
  UpdateDocument,
  ReplaceDocument,
  DocumentMachine,
  type DocumentStatus,
  type DocumentOwner,
  type DocumentType,
  type DocumentDto,
  type DocumentInput,
} from '../contracts/index.ts'

import type { RecordRules } from './rules.ts'

export type DocumentRow = {
  id: string
  company_id: string
  number: string
  owner: string
  carrier_id: string | null
  carrier_vehicle_id: string | null
  carrier_driver_id: string | null
  vehicle_id: string | null
  driver_id: string | null
  type: string
  title: string
  document_no: string
  valid_from: string | null
  valid_to: string | null
  responsible_id: string
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'logistics.document.read' } as const
const CREATE = { permission: 'logistics.document.create' } as const
const UPDATE = { permission: 'logistics.document.update' } as const
const DELETE = { permission: 'logistics.document.delete' } as const
const RESOURCE = 'logistics.document'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const DocumentSequence = translated({
  code: RESOURCE,
  pattern: 'BL-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Belge',
} as const)
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toDocument(r: DocumentRow): DocumentDto {
  return {
    id: r.id,
    number: r.number,
    owner: r.owner as DocumentOwner,
    carrierId: r.carrier_id,
    carrierVehicleId: r.carrier_vehicle_id,
    carrierDriverId: r.carrier_driver_id,
    vehicleId: r.vehicle_id,
    driverId: r.driver_id,
    type: r.type as DocumentType,
    title: r.title,
    documentNo: r.document_no,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    responsibleId: r.responsible_id,
    notes: r.notes,
    status: r.status as DocumentStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readDocumentInput(r: InputReader): DocumentInput {
  const owner = r.text('owner', { required: true, pattern: /^(company|vehicle|driver|carrier|carrier_vehicle|carrier_driver)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const carrierId = r.text('carrierId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const carrierVehicleId = r.text('carrierVehicleId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const carrierDriverId = r.text('carrierDriverId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const vehicleId = r.text('vehicleId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const driverId = r.text('driverId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const type = r.text('type', { required: true, pattern: /^(licence|vehicle_card|registration|inspection|traffic_insurance|casco|cargo_insurance|driving_licence|src|psychotechnic|src5|adr_vehicle|adr_insurance|lease|tax_plate|contract|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const title = r.text('title', { max: 200 }) ?? ''
  const documentNo = r.text('documentNo', { max: 200 }) ?? ''
  const validFrom = r.text('validFrom', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const validTo = r.text('validTo', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const responsibleId = r.text('responsibleId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    carrierId: ['carrier'].includes(owner ?? ''),
    carrierVehicleId: ['carrier_vehicle'].includes(owner ?? ''),
    carrierDriverId: ['carrier_driver'].includes(owner ?? ''),
    vehicleId: ['vehicle'].includes(owner ?? ''),
    driverId: ['driver'].includes(owner ?? ''),
    title: ['other', 'contract'].includes(type ?? ''),
  }
  if (shown.carrierId && !carrierId) r.issues.push({ path: 'carrierId', message: __('zorunlu') })
  if (shown.carrierVehicleId && !carrierVehicleId) r.issues.push({ path: 'carrierVehicleId', message: __('zorunlu') })
  if (shown.carrierDriverId && !carrierDriverId) r.issues.push({ path: 'carrierDriverId', message: __('zorunlu') })
  if (shown.vehicleId && !vehicleId) r.issues.push({ path: 'vehicleId', message: __('zorunlu') })
  if (shown.driverId && !driverId) r.issues.push({ path: 'driverId', message: __('zorunlu') })
  if (shown.title && !title) r.issues.push({ path: 'title', message: __('zorunlu') })
  return {
    owner: owner as DocumentOwner,
    ...(shown.carrierId && carrierId !== undefined ? { carrierId } : {}),
    ...(shown.carrierVehicleId && carrierVehicleId !== undefined ? { carrierVehicleId } : {}),
    ...(shown.carrierDriverId && carrierDriverId !== undefined ? { carrierDriverId } : {}),
    ...(shown.vehicleId && vehicleId !== undefined ? { vehicleId } : {}),
    ...(shown.driverId && driverId !== undefined ? { driverId } : {}),
    type: type as DocumentType,
    title: shown.title ? title : '',
    documentNo,
    ...(validFrom !== undefined ? { validFrom } : {}),
    ...(validTo !== undefined ? { validTo } : {}),
    responsibleId: responsibleId as string,
    notes,
  }
}

const columnsOf = (input: DocumentInput) => ({
    owner: input.owner,
    carrier_id: input.carrierId ?? null,
    carrier_vehicle_id: input.carrierVehicleId ?? null,
    carrier_driver_id: input.carrierDriverId ?? null,
    vehicle_id: input.vehicleId ?? null,
    driver_id: input.driverId ?? null,
    type: input.type,
    title: input.title ?? '',
    document_no: input.documentNo ?? '',
    valid_from: input.validFrom ?? null,
    valid_to: input.validTo ?? null,
    responsible_id: input.responsibleId,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/document-refs.ts). */
export interface DocumentRefs {
  carrierId(id: string): Promise<unknown>
  carrierVehicleId(id: string): Promise<unknown>
  carrierDriverId(id: string): Promise<unknown>
  vehicleId(id: string): Promise<unknown>
  driverId(id: string): Promise<unknown>
  responsibleId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: DocumentRefs, input: DocumentInput, before?: DocumentRow, me?: string | null) {
  const links = [
    { path: 'carrierId', value: input.carrierId, old: before?.carrier_id, find: refs.carrierId },
    { path: 'carrierVehicleId', value: input.carrierVehicleId, old: before?.carrier_vehicle_id, find: refs.carrierVehicleId },
    { path: 'carrierDriverId', value: input.carrierDriverId, old: before?.carrier_driver_id, find: refs.carrierDriverId },
    { path: 'vehicleId', value: input.vehicleId, old: before?.vehicle_id, find: refs.vehicleId },
    { path: 'driverId', value: input.driverId, old: before?.driver_id, find: refs.driverId },
    { path: 'responsibleId', value: input.responsibleId, old: before?.responsible_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.responsibleId(id)) },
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
export const documentChanges = (before: DocumentRow, after: DocumentRow) =>
  auditDiff({ ...toDocument(before) }, { ...toDocument(after) }, ['owner', 'carrierId', 'carrierVehicleId', 'carrierDriverId', 'vehicleId', 'driverId', 'type', 'title', 'documentNo', 'validFrom', 'validTo', 'responsibleId', 'notes', 'status'])

/** Kaydederken denetlenen kontroller; karşılaştırılan değerlerden biri boşsa kontrol atlanır. */
const CHECKS: ReadonlyArray<RecordRule<keyof DocumentRow>> = translated([
  { column: 'valid_to', path: 'validTo', op: 'gte', other: 'valid_from', message: 'Geçerlilik bitişi Başlangıç tarihinden önce olamaz.' },
])
function assertChecks(row: DocumentRow, ctx: HandlerContext) {
  const issues = brokenRules(CHECKS, row, { today: localDate(ctx.now()), skipBlank: true })
  if (issues.length) throw new ValidationError(issues.map((i) => i.message).join(' '), issues)
}

const statusLabel = (id: string) => DocumentMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: DocumentRow) {
  if (row.status !== DocumentMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(DocumentMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<DocumentRow>,
  command: CommandHandlerRegistration<{ id: string; version: number }, DocumentDto>['command'],
  id: (typeof DocumentMachine.transitions)[number]['id'],
  rules: RecordRules<DocumentInput, DocumentRow>
): CommandHandlerRegistration<{ id: string; version: number }, DocumentDto> {
  const step = DocumentMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `logistics.document.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Belge bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const patch = { ...(await rules.step?.(id, before, ctx, {})), status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: DocumentRow = { ...before, ...patch, version }
      Object.assign(after, await rules.stepped?.(id, after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id, documentChanges(before, after))
      return toDocument(after)
    },
  }
}

export function documentQueryHandlers(table: ScopedTable<DocumentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, DocumentDto[]> = {
    query: ListDocuments,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['valid_to', 'asc']] })).map(toDocument)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<DocumentDto>> = {
    query: PageDocuments,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(DocumentMachine) } }] }, orderBy: [['valid_to', 'asc']] },
        grid,
        { carrierId: 'carrier_id', carrierVehicleId: 'carrier_vehicle_id', carrierDriverId: 'carrier_driver_id', vehicleId: 'vehicle_id', driverId: 'driver_id', documentNo: 'document_no', responsibleId: 'responsible_id' }
      )
      return { ...found, rows: found.rows.map(toDocument) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, DocumentDto> = {
    query: GetDocument,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Belge bulunamadı.'))
      return toDocument(row)
    },
  }
  return [list, page, get]
}

export function documentCommandHandlers(table: ScopedTable<DocumentRow>, refs: DocumentRefs, rules: RecordRules<DocumentInput, DocumentRow> = {}) {
  const create: CommandHandlerRegistration<DocumentInput, DocumentDto> = {
    command: CreateDocument,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readDocumentInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const derived = await rules.write?.(input, ctx)
      const now = ctx.now().toISOString()
      const row: DocumentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(DocumentSequence.code),
        ...columnsOf(input),
        status: DocumentMachine.initial,
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      assertChecks(row, ctx)
      await table.insert(row)
      Object.assign(row, await rules.saved?.(row, ctx))
      ctx.audit.resource(RESOURCE, row.id)
      return toDocument(row)
    },
  }

  const update: CommandHandlerRegistration<DocumentInput & { id: string; version: number }, DocumentDto> = {
    command: UpdateDocument,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readDocumentInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Belge bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), ...(await rules.write?.(input, ctx, before)), updated_at: ctx.now().toISOString() }
      assertChecks({ ...before, ...patch }, ctx)
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: DocumentRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id, documentChanges(before, after))
      return toDocument(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteDocument,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Belge bulunamadı.'))
      assertEditable(row)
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

  return [create, update, remove, transition(table, ReplaceDocument, 'replace', rules)]
}
