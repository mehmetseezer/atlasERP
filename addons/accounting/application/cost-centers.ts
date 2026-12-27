/** Masraf merkezleri (Modül Kitapçığı accounting, "Varlıklar"): ağaç yapısında, fiş satırında seçilir. */
import { ConflictError, DomainError, NotFoundError, __ } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CreateCostCenter,
  DeleteCostCenter,
  ListCostCenters,
  UpdateCostCenter,
  type CostCenterDto,
  type CostCenterInput,
} from '../contracts/index.ts'
import { COST_CENTER_RESOURCE, failOn, readId, readRef, validator, type AccountingDeps, type Ref } from './deps.ts'
import type { CostCenterRow } from './rows.ts'

const READ = { permission: 'accounting.account.read' } as const
const MANAGE = { permission: 'accounting.account.manage' } as const
const TYPES = ['production', 'service', 'admin', 'sales']

const toCostCenter = (r: CostCenterRow): CostCenterDto => ({
  id: r.id,
  code: r.code,
  name: r.name,
  type: r.type,
  parentId: r.parent_id,
  isActive: r.is_active === 1,
  version: r.version,
})

/** Merkez ve bütün altları */
export function withDescendants(id: string, all: readonly CostCenterRow[]): Set<string> {
  const found = new Set([id])
  for (const x of found) for (const c of all) if (c.parent_id === x) found.add(c.id)
  return found
}

function readInput(r: InputReader): CostCenterInput {
  const type = r.text('type', { required: true }) ?? ''
  if (type && !TYPES.includes(type)) r.issues.push({ path: 'type', message: __('geçersiz tür') })
  const parentId = r.text('parentId', { pattern: ID, patternMessage: __('masraf merkezi bulunamadı') })
  const isActive = r.bool('isActive')
  return {
    code:
      r.text('code', {
        required: true,
        pattern: /^[0-9A-Za-zÇĞİÖŞÜçğıöşü._-]{1,20}$/,
        patternMessage: __('en çok 20 harf, rakam, nokta ya da tire'),
      }) ?? '',
    name: r.text('name', { required: true, max: 150 }) ?? '',
    type: type as CostCenterInput['type'],
    ...(parentId ? { parentId } : {}),
    ...(isActive === undefined ? {} : { isActive }),
  }
}

export function costCenterHandlers(deps: AccountingDeps) {
  const { costCenters } = deps.t
  const load = async (id: string) => {
    const row = await costCenters.findOne({ id })
    if (!row) throw new NotFoundError(__('Masraf merkezi bulunamadı.'))
    return row
  }
  const check = async (input: CostCenterInput, id?: string) => {
    const all = await costCenters.find({})
    if (all.some((c) => c.code === input.code && c.id !== id))
      failOn([{ path: 'code', message: __('bu kodda bir masraf merkezi zaten var') }])
    const parent = all.find((c) => c.id === input.parentId)
    if (input.parentId && !parent) failOn([{ path: 'parentId', message: __('masraf merkezi bulunamadı') }])
    if (id && parent && withDescendants(id, all).has(parent.id))
      failOn([{ path: 'parentId', message: __('merkez kendisinin ya da altındaki bir merkezin altına alınamaz') }])
    if (input.isActive !== false && parent && !parent.is_active)
      failOn([{ path: 'parentId', message: __('üst merkez pasif') }])
    if (id && input.isActive === false && all.some((c) => c.parent_id === id && c.is_active))
      throw new DomainError(__('Etkin alt merkezi olan masraf merkezi pasife alınamaz; önce altındakileri pasife alın.'))
  }

  const list: QueryHandlerRegistration<Record<string, never>, CostCenterDto[]> = {
    query: ListCostCenters,
    access: READ,
    handle: async () => (await costCenters.find({}, { orderBy: [['code', 'asc']] })).map(toCostCenter),
  }
  const create: CommandHandlerRegistration<CostCenterInput, CostCenterDto> = {
    command: CreateCostCenter,
    access: MANAGE,
    validate: validator(readInput),
    async handle(input, ctx) {
      await check(input)
      const now = ctx.now().toISOString()
      const row: CostCenterRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        code: input.code,
        name: input.name,
        parent_id: input.parentId ?? null,
        type: input.type,
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await costCenters.insert(row)
      ctx.audit.resource(COST_CENTER_RESOURCE, row.id, { code: { after: row.code }, name: { after: row.name } })
      return toCostCenter(row)
    },
  }
  const update: CommandHandlerRegistration<CostCenterInput & Ref, CostCenterDto> = {
    command: UpdateCostCenter,
    access: MANAGE,
    validate: validator((r) => ({ ...readInput(r), ...readRef(r) })),
    async handle(input, ctx) {
      const row = await load(input.id)
      const isActive = input.isActive ?? row.is_active === 1
      await check({ ...input, isActive }, row.id)
      const patch = {
        code: input.code,
        name: input.name,
        parent_id: input.parentId ?? null,
        type: input.type,
        is_active: isActive ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      await costCenters.updateVersioned({ id: row.id }, input.version, patch)
      ctx.audit.resource(COST_CENTER_RESOURCE, row.id, {
        code: { before: row.code, after: patch.code },
        name: { before: row.name, after: patch.name },
        type: { before: row.type, after: patch.type },
        parentId: { before: row.parent_id, after: patch.parent_id },
        isActive: { before: row.is_active === 1, after: isActive },
      })
      return toCostCenter(await load(row.id))
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCostCenter,
    access: MANAGE,
    validate: validator(readId),
    async handle({ id }, ctx) {
      const row = await load(id)
      if (await costCenters.count({ parent_id: id }))
        throw new ConflictError(__('Altında merkez olan masraf merkezi silinemez; önce altındakileri silin.'))
      if (await deps.t.lines.count({ cost_center_id: id }))
        throw new ConflictError(__('Fişlerde kullanılan masraf merkezi silinemez; pasife alın.'))
      if (await deps.t.rules.count({ cost_center_id: id }))
        throw new ConflictError(__('Hesap belirleme kuralında kullanılan masraf merkezi silinemez; önce kuralı değiştirin.'))
      await costCenters.delete({ id })
      ctx.audit.resource(COST_CENTER_RESOURCE, id, { code: { before: row.code }, name: { before: row.name } })
    },
  }
  return { queries: [list], commands: [create, update, remove] }
}
