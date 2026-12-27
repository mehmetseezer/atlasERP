/**
 * Web formları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateWebForm,
  DeleteWebForm,
  GetWebForm,
  ListWebForms,
  PageWebForms,
  RenewWebFormLink,
  UpdateWebForm,
  type WebFormPhoneField,
  type WebFormDto,
  type WebFormInput,
} from '../contracts/index.ts'

export type WebFormRow = {
  id: string
  company_id: string
  name: string
  active: number
  source_id: string | null
  campaign_id: string | null
  owner_id: string | null
  title: string
  intro: string
  phone_field: string
  ask_industry: number
  ask_company_size: number
  thanks: string
  privacy_text: string
  ask_consent: number
  /** Dışarıya açık adresin anahtarı (ADR-0042) */
  token: string
  submission_count: number
  last_submission_at: string | null
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'crm.web-form.read' } as const
const CREATE = { permission: 'crm.web-form.create' } as const
const UPDATE = { permission: 'crm.web-form.update' } as const
const DELETE = { permission: 'crm.web-form.delete' } as const
const RESOURCE = 'crm.web-form'


export function toWebForm(r: WebFormRow): WebFormDto {
  return {
    id: r.id,
    name: r.name,
    active: r.active === 1,
    sourceId: r.source_id,
    campaignId: r.campaign_id,
    ownerId: r.owner_id,
    title: r.title,
    intro: r.intro,
    phoneField: r.phone_field as WebFormPhoneField,
    askIndustry: r.ask_industry === 1,
    askCompanySize: r.ask_company_size === 1,
    thanks: r.thanks,
    privacyText: r.privacy_text,
    askConsent: r.ask_consent === 1,
    token: r.token,
    submissionCount: r.submission_count,
    lastSubmissionAt: r.last_submission_at,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readWebFormInput(r: InputReader): WebFormInput {
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const active = r.bool('active') ?? true
  const sourceId = r.text('sourceId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const campaignId = r.text('campaignId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const ownerId = r.text('ownerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const title = r.text('title', { required: true, max: 200 }) ?? ''
  const intro = r.text('intro', { max: 2000 }) ?? ''
  const phoneField = r.text('phoneField', { required: true, pattern: /^(hidden|optional|required)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const askIndustry = r.bool('askIndustry') ?? false
  const askCompanySize = r.bool('askCompanySize') ?? false
  const thanks = r.text('thanks', { max: 2000 }) ?? ''
  const privacyText = r.text('privacyText', { required: true, max: 20_000 }) ?? ''
  const askConsent = r.bool('askConsent') ?? true
  return {
    name,
    active,
    ...(sourceId !== undefined ? { sourceId } : {}),
    ...(campaignId !== undefined ? { campaignId } : {}),
    ...(ownerId !== undefined ? { ownerId } : {}),
    title,
    intro,
    phoneField: phoneField as WebFormPhoneField,
    askIndustry,
    askCompanySize,
    thanks,
    privacyText,
    askConsent,
  }
}

const columnsOf = (input: WebFormInput) => ({
    name: input.name,
    active: input.active ? 1 : 0,
    source_id: input.sourceId ?? null,
    campaign_id: input.campaignId ?? null,
    owner_id: input.ownerId ?? null,
    title: input.title,
    intro: input.intro ?? '',
    phone_field: input.phoneField,
    ask_industry: input.askIndustry ? 1 : 0,
    ask_company_size: input.askCompanySize ? 1 : 0,
    thanks: input.thanks ?? '',
    privacy_text: input.privacyText,
    ask_consent: input.askConsent ? 1 : 0,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/web-form-refs.ts). */
export interface WebFormRefs {
  sourceId(id: string): Promise<unknown>
  campaignId(id: string): Promise<unknown>
  ownerId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: WebFormRefs, input: WebFormInput, before?: WebFormRow) {
  const links = [
    { path: 'sourceId', value: input.sourceId, old: before?.source_id, find: refs.sourceId },
    { path: 'campaignId', value: input.campaignId, old: before?.campaign_id, find: refs.campaignId },
    { path: 'ownerId', value: input.ownerId, old: before?.owner_id, find: refs.ownerId },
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

export function webFormQueryHandlers(table: ScopedTable<WebFormRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, WebFormDto[]> = {
    query: ListWebForms,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['name', 'asc']] })).map(toWebForm)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<WebFormDto>> = {
    query: PageWebForms,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['name', 'asc']] },
        grid,
        { name: 'name', sourceId: 'source_id', campaignId: 'campaign_id', ownerId: 'owner_id', title: 'title' }
      )
      return { ...found, rows: found.rows.map(toWebForm) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, WebFormDto> = {
    query: GetWebForm,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Web formu bulunamadı.'))
      return toWebForm(row)
    },
  }
  return [list, page, get]
}

export function webFormCommandHandlers(table: ScopedTable<WebFormRow>, refs: WebFormRefs) {
  const create: CommandHandlerRegistration<WebFormInput, WebFormDto> = {
    command: CreateWebForm,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readWebFormInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const id = ctx.newId()
      const row: WebFormRow = {
        id,
        company_id: ctx.companyId!,
        ...columnsOf(input),
        token: await ctx.publicLinks.issue(RESOURCE, id),
        submission_count: 0,
        last_submission_at: null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toWebForm(row)
    },
  }

  const update: CommandHandlerRegistration<WebFormInput & { id: string; version: number }, WebFormDto> = {
    command: UpdateWebForm,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readWebFormInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Web formu bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toWebForm({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteWebForm,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Web formu bulunamadı.'))
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await ctx.publicLinks.revoke(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  const renewLink: CommandHandlerRegistration<{ id: string }, WebFormDto> = {
    command: RenewWebFormLink,
    access: UPDATE,
    validate: remove.validate!,
    async handle({ id }, ctx) {
      const before = await table.lockForUpdate({ id })
      if (!before) throw new NotFoundError(__('Web formu bulunamadı.'))
      const patch = { token: await ctx.publicLinks.issue(RESOURCE, id), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id }, before.version, patch)
      ctx.audit.resource(RESOURCE, id)
      return toWebForm({ ...before, ...patch, version })
    },
  }

  return [create, update, remove, renewLink]
}
