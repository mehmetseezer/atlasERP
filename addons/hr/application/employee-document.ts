/**
 * Personel belgeleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  matchesAny,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
  type TableFilter,
} from '@atlas/sdk'
import {
  CreateEmployeeDocument,
  DeleteEmployeeDocument,
  GetEmployeeDocument,
  ListEmployeeDocuments,
  PageEmployeeDocuments,
  UpdateEmployeeDocument,
  type EmployeeDocumentDto,
  type EmployeeDocumentInput,
} from '../contracts/index.ts'
import { withValidity } from './staff-record-rules.ts'
import { staffScope, type Viewer } from './people.ts'
import type { DocumentTypeTables, EmployeeDocumentRow, PeopleTables } from './rows.ts'

export type { EmployeeDocumentRow } from './rows.ts'

const READ = { permission: 'hr.employee-document.read' } as const
const CREATE = { permission: 'hr.employee-document.create' } as const
const UPDATE = { permission: 'hr.employee-document.update' } as const
const DELETE = { permission: 'hr.employee-document.delete' } as const
const RESOURCE = 'hr.employee-document'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const EmployeeDocumentSequence = translated({
  code: RESOURCE,
  pattern: 'BLG-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Personel belgesi',
} as const)
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toEmployeeDocument(r: EmployeeDocumentRow): EmployeeDocumentDto {
  return {
    id: r.id,
    number: r.number,
    employeeId: r.employee_id,
    typeId: r.type_id,
    documentNo: r.document_no,
    issuedOn: r.issued_on,
    validUntil: r.valid_until,
    responsibleUserId: r.responsible_user_id,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readEmployeeDocumentInput(r: InputReader): EmployeeDocumentInput {
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const typeId = r.text('typeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const documentNo = r.text('documentNo', { max: 200 }) ?? ''
  const issuedOn = r.text('issuedOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const validUntil = r.text('validUntil', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const responsibleUserId = r.text('responsibleUserId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    employeeId: employeeId as string,
    typeId: typeId as string,
    documentNo,
    issuedOn: issuedOn as string,
    ...(validUntil !== undefined ? { validUntil } : {}),
    ...(responsibleUserId !== undefined ? { responsibleUserId } : {}),
    notes,
  }
}

const columnsOf = (input: EmployeeDocumentInput) => ({
    employee_id: input.employeeId,
    type_id: input.typeId,
    document_no: input.documentNo ?? '',
    issued_on: input.issuedOn,
    valid_until: input.validUntil ?? null,
    responsible_user_id: input.responsibleUserId ?? null,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends EmployeeDocumentInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/employee-document-refs.ts). */
export interface EmployeeDocumentRefs {
  employeeId(id: string): Promise<unknown>
  typeId(id: string): Promise<unknown>
  responsibleUserId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: EmployeeDocumentRefs, input: EmployeeDocumentInput, before?: EmployeeDocumentRow, me?: string | null) {
  const links = [
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
    { path: 'typeId', value: input.typeId, old: before?.type_id, find: refs.typeId },
    { path: 'responsibleUserId', value: input.responsibleUserId, old: before?.responsible_user_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.responsibleUserId(id)) },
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

const READ_ALL = 'hr.employee-document.read-all'

/**
 * Kayıt kuralı: hr.employee-document.read-all izni olmayan kullanıcı kendisinin ve ekibinin kayıtlarını görür; başkasının
 * kaydı yokmuş gibi davranılır (404).
 */
async function employeeDocumentScope(ctx: Viewer, people: PeopleTables): Promise<Array<TableFilter<EmployeeDocumentRow>>> {
  const team = await staffScope(ctx, people, READ_ALL)
  if (!team) return [{}]
  return [{ employee_id: { in: team } }]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleEmployeeDocument(ctx: Viewer, people: PeopleTables): Promise<(row: Pick<EmployeeDocumentRow, 'employee_id'>) => boolean> {
  const scope = await employeeDocumentScope(ctx, people)
  return (row) => matchesAny<EmployeeDocumentRow>(scope, row)
}


/** Kayıt yalnızca görülebilen personele açılır; başkası bulunamaz. */
async function assertStaff(ctx: Viewer, people: PeopleTables, input: Pick<EmployeeDocumentInput, 'employeeId'>) {
  if (!(await visibleEmployeeDocument(ctx, people))({ employee_id: input.employeeId }))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'employeeId', message: __('kayıt bulunamadı') }])
}

/** Geçmişte görünen alan farkı */
export const employeeDocumentChanges = (before: EmployeeDocumentRow, after: EmployeeDocumentRow) =>
  auditDiff({ ...toEmployeeDocument(before) }, { ...toEmployeeDocument(after) }, ['employeeId', 'typeId', 'documentNo', 'issuedOn', 'validUntil', 'responsibleUserId', 'notes'])

export function employeeDocumentQueryHandlers(people: PeopleTables, table: ScopedTable<EmployeeDocumentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, EmployeeDocumentDto[]> = {
    query: ListEmployeeDocuments,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['issued_on', 'desc']] })).filter(await visibleEmployeeDocument(ctx, people)).map(toEmployeeDocument)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<EmployeeDocumentDto>> = {
    query: PageEmployeeDocuments,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await employeeDocumentScope(ctx, people)], views: { mine: [{ responsible_user_id: ctx.principal?.userId ?? '' }] }, orderBy: [['issued_on', 'desc']] },
        grid,
        { number: 'number', employeeId: 'employee_id', typeId: 'type_id', documentNo: 'document_no' }
      )
      return { ...found, rows: found.rows.map(toEmployeeDocument) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, EmployeeDocumentDto> = {
    query: GetEmployeeDocument,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleEmployeeDocument(ctx, people))(row)) throw new NotFoundError(__('Personel belgesi bulunamadı.'))
      return toEmployeeDocument(row)
    },
  }
  return [list, page, get]
}

export function employeeDocumentCommandHandlers(people: PeopleTables & DocumentTypeTables, table: ScopedTable<EmployeeDocumentRow>, refs: EmployeeDocumentRefs) {
  const create: CommandHandlerRegistration<EmployeeDocumentInput, EmployeeDocumentDto> = {
    command: CreateEmployeeDocument,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readEmployeeDocumentInput(r), input)
      r.done()
      return value
    },
    async handle(given, ctx) {
      await assertRefs(refs, given, undefined, ctx.principal?.userId)
      await assertStaff(ctx, people, given)
      const input = await withValidity(people, given)
      const now = ctx.now().toISOString()
      const row: EmployeeDocumentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(EmployeeDocumentSequence.code),
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toEmployeeDocument(row)
    },
  }

  const update: CommandHandlerRegistration<EmployeeDocumentInput & { id: string; version: number }, EmployeeDocumentDto> = {
    command: UpdateEmployeeDocument,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readEmployeeDocumentInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleEmployeeDocument(ctx, people))(before)) throw new NotFoundError(__('Personel belgesi bulunamadı.'))
      await assertRefs(refs, given, before, ctx.principal?.userId)
      await assertStaff(ctx, people, given)
      const input = await withValidity(people, given)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: EmployeeDocumentRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, employeeDocumentChanges(before, after))
      return toEmployeeDocument(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteEmployeeDocument,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleEmployeeDocument(ctx, people))(row)) throw new NotFoundError(__('Personel belgesi bulunamadı.'))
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

  return [create, update, remove]
}
