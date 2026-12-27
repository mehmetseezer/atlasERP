/**
 * Kampanyalar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateCampaign,
  DeleteCampaign,
  GetCampaign,
  ListCampaigns,
  UpdateCampaign,
  StartCampaign,
  FinishCampaign,
  CampaignMachine,
  type CampaignStatus,
  type CampaignChannel,
  type CampaignDto,
  type CampaignInput,
} from '../contracts/index.ts'

export type CampaignRow = {
  id: string
  company_id: string
  name: string
  channel: string
  starts_on: string | null
  ends_on: string | null
  budget: string | null
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'crm.campaign.read' } as const
const CREATE = { permission: 'crm.campaign.create' } as const
const UPDATE = { permission: 'crm.campaign.update' } as const
const DELETE = { permission: 'crm.campaign.delete' } as const
const RESOURCE = 'crm.campaign'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toCampaign(r: CampaignRow): CampaignDto {
  return {
    id: r.id,
    name: r.name,
    channel: r.channel as CampaignChannel,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    budget: r.budget,
    status: r.status as CampaignStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readCampaignInput(r: InputReader): CampaignInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const channel = r.text('channel', { required: true, pattern: /^(email|fair|ads|phone)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const startsOn = r.text('startsOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const endsOn = r.text('endsOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const budget = r.text('budget', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  return {
    name,
    channel: channel as CampaignChannel,
    ...(startsOn !== undefined ? { startsOn } : {}),
    ...(endsOn !== undefined ? { endsOn } : {}),
    ...(budget !== undefined ? { budget } : {}),
  }
}

const columnsOf = (input: CampaignInput) => ({
    name: input.name,
    channel: input.channel,
    starts_on: input.startsOn ?? null,
    ends_on: input.endsOn ?? null,
    budget: input.budget ?? null,
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends CampaignInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

const statusLabel = (id: string) => CampaignMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: CampaignRow) {
  if (!(CampaignMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: CampaignRow) {
  if (row.status !== CampaignMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(CampaignMachine.initial), status: statusLabel(row.status) }), [])
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<CampaignRow>,
  command: CommandHandlerRegistration<{ id: string; version: number }, CampaignDto>['command'],
  id: (typeof CampaignMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, CampaignDto> {
  const step = CampaignMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `crm.campaign.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kampanya bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const patch = { status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toCampaign({ ...before, ...patch, version })
    },
  }
}

export function campaignQueryHandlers(table: ScopedTable<CampaignRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, CampaignDto[]> = {
    query: ListCampaigns,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toCampaign)
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CampaignDto> = {
    query: GetCampaign,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Kampanya bulunamadı.'))
      return toCampaign(row)
    },
  }
  return [list, get]
}

export function campaignCommandHandlers(table: ScopedTable<CampaignRow>) {
  const create: CommandHandlerRegistration<CampaignInput, CampaignDto> = {
    command: CreateCampaign,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readCampaignInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const now = ctx.now().toISOString()
      const row: CampaignRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        status: CampaignMachine.initial,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toCampaign(row)
    },
  }

  const update: CommandHandlerRegistration<CampaignInput & { id: string; version: number }, CampaignDto> = {
    command: UpdateCampaign,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readCampaignInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Kampanya bulunamadı.'))
      assertEditable(before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, before.id)
      return toCampaign({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCampaign,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Kampanya bulunamadı.'))
      assertDeletable(row)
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

  return [create, update, remove, transition(table, StartCampaign, 'start'), transition(table, FinishCampaign, 'finish')]
}
