/** Mükellef önbelleği (iş kuralı 1): alıcının e-Fatura kullanıcısı olup olmadığı. */
import { __ } from '@atlas/kernel'
import {
  defineCommand,
  defineQuery,
  ID,
  InputReader,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  GetPartnerTaxId,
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
import { RECORD, TAXPAYER_RESOURCE, readId, readVkn, validator, type EDocumentDeps } from './deps.ts'
import { CheckTaxpayerJob } from './job-definitions.ts'
import type { TaxpayerRow } from './rows.ts'
import { loadSettings } from './settings.ts'

const QUERY = { permission: 'edocument.taxpayer.query' } as const
/** Bir taramada sorgulanan en çok mükellef; kalanlar sonraki saatte */
export const REFRESH_LIMIT = 200

/** Kuyruktaki sorgunun numarası; kayıt yoksa boş. Güncellemeden önce kuyruğa girmiş işin yükünde kimlik yoktur. */
export const GetTaxpayerNumber = defineQuery<{ id: string }, string>('edocument.get-taxpayer-number.v1')
export const RecordTaxpayer = defineCommand<{ vkn: string; info: TaxpayerInfo }, void>('edocument.record-taxpayer.v1')
/** Yeni ya da değişen carinin durumunu, hiç sorgulanmadıysa kuyruğa alır. */
export const CheckPartnerTaxpayer = defineCommand<{ partnerId: string }, void>('edocument.check-partner-taxpayer.v1')
/** Hiç sorgulanmamış ve bilgisi eskimiş yurt içi cariler */
export const ListStaleTaxpayers = defineQuery<Record<string, never>, string[]>('edocument.list-stale-taxpayers.v1')

const readPartner = (r: InputReader) => ({ partnerId: r.text('partnerId', { required: true, pattern: ID }) ?? '' })
const toTaxpayer = (t: TaxpayerRow): TaxpayerDto => ({
  id: t.id,
  vkn: t.vkn,
  title: t.title,
  isEInvoiceUser: t.is_efatura === 1,
  efaturaSince: t.efatura_since,
  isDespatchUser: t.eirsaliye_checked_at ? t.is_eirsaliye === 1 : null,
  aliases: JSON.parse(t.aliases) as string[],
  profile: t.profile,
  checkedAt: t.checked_at,
})

export function taxpayerHandlers(deps: EDocumentDeps) {
  const { taxpayers } = deps.t
  const save = async (ctx: HandlerContext, vkn: string, patch: Partial<TaxpayerRow>): Promise<TaxpayerRow> => {
    const updated_at = ctx.now().toISOString()
    const known = await taxpayers.findOne({ vkn })
    const id = known?.id ?? ctx.newId()
    if (known) await taxpayers.update({ id }, { ...patch, updated_at })
    else
      await taxpayers.insert({
        id,
        company_id: ctx.companyId!,
        vkn,
        title: '',
        aliases: '[]',
        is_efatura: 0,
        efatura_since: '',
        is_eirsaliye: 0,
        eirsaliye_since: '',
        eirsaliye_aliases: '[]',
        eirsaliye_checked_at: '',
        profile: '',
        checked_at: '',
        updated_at,
        ...patch,
      })
    return (await taxpayers.findOne({ id }))!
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
      const found = await tablePage(taxpayers, { orderBy: [['updated_at', 'desc']] }, grid, { vkn: ({ term }) => [{ vkn: term }], title: 'title' })
      return { ...found, rows: found.rows.map(toTaxpayer) }
    },
  }
  const get: QueryHandlerRegistration<{ vkn: string } | { id: string }, TaxpayerDto | null> = {
    query: GetTaxpayer,
    access: QUERY,
    validate: validator((r) => (r.has('id') ? readId(r) : readVkn(r))),
    async handle(input) {
      const t = await taxpayers.findOne(input)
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
  const number: QueryHandlerRegistration<{ id: string }, string> = {
    query: GetTaxpayerNumber,
    access: RECORD,
    handle: async ({ id }) => (id ? ((await taxpayers.findOne({ id }))?.vkn ?? '') : ''),
  }
  const partnerTaxId: QueryHandlerRegistration<{ partnerId: string }, string> = {
    query: GetPartnerTaxId,
    access: QUERY,
    validate: validator(readPartner),
    handle: async ({ partnerId }) => (await deps.receivers.get(partnerId))?.taxId ?? '',
  }
  const request: CommandHandlerRegistration<{ vkn: string }, { id: string }> = {
    command: RequestTaxpayerCheck,
    access: QUERY,
    validate: validator(readVkn),
    async handle({ vkn }, ctx) {
      const { id } = await save(ctx, vkn, {})
      await ctx.jobs.enqueue(CheckTaxpayerJob, { taxpayerId: id }, { uniqueKey: id })
      return { id }
    },
  }
  const setProfile: CommandHandlerRegistration<{ vkn: string; profile: InvoiceProfile | '' }, TaxpayerDto> = {
    command: SetTaxpayerProfile,
    access: { permission: 'edocument.settings.manage' },
    validate: validator((r) => {
      const profile = r.text('profile') ?? ''
      if (!['', 'TEMELFATURA', 'TICARIFATURA'].includes(profile))
        r.issues.push({ path: 'profile', message: __('geçersiz senaryo') })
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
        is_eirsaliye: info.despatch?.isUser ? 1 : 0,
        eirsaliye_since: info.despatch?.since ?? '',
        eirsaliye_aliases: JSON.stringify(info.despatch?.aliases ?? []),
        checked_at: ctx.now().toISOString(),
        eirsaliye_checked_at: ctx.now().toISOString(),
      })
    },
  }
  const checkPartner: CommandHandlerRegistration<{ partnerId: string }, void> = {
    command: CheckPartnerTaxpayer,
    access: RECORD,
    validate: validator(readPartner),
    async handle({ partnerId }, ctx) {
      if (!(await loadSettings(deps)).efaturaSince) return
      const r = await deps.receivers.get(partnerId)
      if (!r || r.countryCode !== 'TR' || !/^\d{10,11}$/.test(r.taxId)) return
      if ((await taxpayers.findOne({ vkn: r.taxId }))?.checked_at) return
      const { id } = await save(ctx, r.taxId, {})
      await ctx.jobs.enqueue(CheckTaxpayerJob, { taxpayerId: id }, { uniqueKey: id })
    },
  }
  return { queries: [list, page, get, isUser, stale, number, partnerTaxId], commands: [request, setProfile, record, checkPartner] }
}
