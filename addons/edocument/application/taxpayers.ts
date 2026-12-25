/** Mükellef önbelleği (iş kuralı 1): alıcının e-Fatura kullanıcısı olup olmadığı. */
import {
  defineCommand,
  defineQuery,
  ID,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  GetTaxpayer,
  IsEInvoiceUser,
  ListTaxpayers,
  RequestTaxpayerCheck,
  SetTaxpayerProfile,
  PageTaxpayers,
  type TaxpayerDto,
  type TaxpayerInfo,
} from '../contracts/index.ts'
import type { InvoiceProfile } from '../domain/document.ts'
import { RECORD, TAXPAYER_RESOURCE, readVkn, validator, type EDocumentDeps } from './deps.ts'
import { CheckTaxpayerJob } from './job-definitions.ts'
import type { TaxpayerRow } from './rows.ts'
import { loadSettings } from './settings.ts'

const QUERY = { permission: 'edocument.taxpayer.query' } as const
/** Bir taramada sorgulanan en çok mükellef; kalanlar sonraki saatte */
export const REFRESH_LIMIT = 200

export const RecordTaxpayer = defineCommand<{ vkn: string; info: TaxpayerInfo }, void>('edocument.record-taxpayer.v1')
/** Yeni ya da değişen carinin durumunu, hiç sorgulanmadıysa kuyruğa alır. */
export const CheckPartnerTaxpayer = defineCommand<{ partnerId: string }, void>('edocument.check-partner-taxpayer.v1')
/** Hiç sorgulanmamış ve bilgisi eskimiş yurt içi cariler */
export const ListStaleTaxpayers = defineQuery<Record<string, never>, string[]>('edocument.list-stale-taxpayers.v1')

const toTaxpayer = (t: TaxpayerRow): TaxpayerDto => ({
  vkn: t.vkn,
  title: t.title,
  isEInvoiceUser: t.is_efatura === 1,
  efaturaSince: t.efatura_since,
  aliases: JSON.parse(t.aliases) as string[],
  profile: t.profile,
  checkedAt: t.checked_at,
})

export function taxpayerHandlers(deps: EDocumentDeps) {
  const { taxpayers } = deps.t
  const save = async (ctx: HandlerContext, vkn: string, patch: Partial<TaxpayerRow>): Promise<TaxpayerRow> => {
    const updated_at = ctx.now().toISOString()
    if (!(await taxpayers.update({ vkn }, { ...patch, updated_at })))
      await taxpayers.insert({
        id: ctx.newId(),
        company_id: ctx.companyId!,
        vkn,
        title: '',
        aliases: '[]',
        is_efatura: 0,
        efatura_since: '',
        profile: '',
        checked_at: '',
        updated_at,
        ...patch,
      })
    return (await taxpayers.findOne({ vkn }))!
  }

  const list: QueryHandlerRegistration<Record<string, never>, TaxpayerDto[]> = {
    query: ListTaxpayers,
    access: QUERY,
    handle: async () => (await taxpayers.find({}, { orderBy: [['updated_at', 'desc']] })).map(toTaxpayer),
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<TaxpayerDto>> = {
    query: PageTaxpayers,
    access: QUERY,
    validate: pageInput,
    async handle({ grid }) {
      const found = await tablePage(taxpayers, { orderBy: [['updated_at', 'desc']] }, grid, { vkn: 'vkn', title: 'title' })
      return { ...found, rows: found.rows.map(toTaxpayer) }
    },
  }
  const get: QueryHandlerRegistration<{ vkn: string }, TaxpayerDto | null> = {
    query: GetTaxpayer,
    access: QUERY,
    validate: validator(readVkn),
    async handle({ vkn }) {
      const t = await taxpayers.findOne({ vkn })
      return t ? toTaxpayer(t) : null
    },
  }
  const isUser: QueryHandlerRegistration<{ vkn: string }, boolean | null> = {
    query: IsEInvoiceUser,
    access: { public: true },
    validate: validator(readVkn),
    async handle({ vkn }) {
      const t = await taxpayers.findOne({ vkn })
      return t?.checked_at ? t.is_efatura === 1 : null
    },
  }
  const stale: QueryHandlerRegistration<Record<string, never>, string[]> = {
    query: ListStaleTaxpayers,
    access: RECORD,
    async handle(_input, ctx) {
      const s = await loadSettings(deps)
      if (!s.efaturaSince) return []
      const checked = new Map((await taxpayers.find({})).map((t) => [t.vkn, t.checked_at]))
      const limit = new Date(ctx.now().getTime() - s.taxpayerCacheHours * 3_600_000).toISOString()
      return (await deps.receivers.taxIds())
        .filter((vkn) => (checked.get(vkn) ?? '') < limit)
        .sort((a, b) => (checked.get(a) ?? '').localeCompare(checked.get(b) ?? ''))
        .slice(0, REFRESH_LIMIT)
    },
  }
  const request: CommandHandlerRegistration<{ vkn: string }, void> = {
    command: RequestTaxpayerCheck,
    access: QUERY,
    validate: validator(readVkn),
    async handle({ vkn }, ctx) {
      await save(ctx, vkn, {})
      await ctx.jobs.enqueue(CheckTaxpayerJob, { vkn }, { uniqueKey: vkn })
    },
  }
  const setProfile: CommandHandlerRegistration<{ vkn: string; profile: InvoiceProfile | '' }, TaxpayerDto> = {
    command: SetTaxpayerProfile,
    access: { permission: 'edocument.settings.manage' },
    validate: validator((r) => {
      const profile = r.text('profile') ?? ''
      if (!['', 'TEMELFATURA', 'TICARIFATURA'].includes(profile))
        r.issues.push({ path: 'profile', message: 'geçersiz senaryo' })
      return { ...readVkn(r), profile: profile as InvoiceProfile | '' }
    }),
    async handle({ vkn, profile }, ctx) {
      const before = await taxpayers.findOne({ vkn })
      const after = await save(ctx, vkn, { profile })
      ctx.audit.resource(TAXPAYER_RESOURCE, after.id, { profile: { before: before?.profile ?? '', after: profile } })
      return toTaxpayer(after)
    },
  }
  const record: CommandHandlerRegistration<{ vkn: string; info: TaxpayerInfo }, void> = {
    command: RecordTaxpayer,
    access: RECORD,
    async handle({ vkn, info }, ctx) {
      await save(ctx, vkn, {
        // Entegratör unvan dönmeyebilir; bilinen unvan silinmez.
        ...(info.title ? { title: info.title } : {}),
        aliases: JSON.stringify(info.aliases),
        is_efatura: info.isEInvoiceUser ? 1 : 0,
        efatura_since: info.efaturaSince,
        checked_at: ctx.now().toISOString(),
      })
    },
  }
  const checkPartner: CommandHandlerRegistration<{ partnerId: string }, void> = {
    command: CheckPartnerTaxpayer,
    access: RECORD,
    validate: validator((r) => ({ partnerId: r.text('partnerId', { required: true, pattern: ID }) ?? '' })),
    async handle({ partnerId }, ctx) {
      if (!(await loadSettings(deps)).efaturaSince) return
      const r = await deps.receivers.get(partnerId)
      if (!r || r.countryCode !== 'TR' || !/^\d{10,11}$/.test(r.taxId)) return
      if ((await taxpayers.findOne({ vkn: r.taxId }))?.checked_at) return
      await ctx.jobs.enqueue(CheckTaxpayerJob, { vkn: r.taxId }, { uniqueKey: r.taxId })
    },
  }
  return { queries: [list, page, get, isUser, stale], commands: [request, setProfile, record, checkPartner] }
}
