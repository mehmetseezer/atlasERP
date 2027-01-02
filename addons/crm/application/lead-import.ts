/**
 * Toplu aday aktarma (ADR-0084). Önce denetlenir; sorunlu satır varken hiçbir aday açılmaz. Kayıtlı aday ya da cariyle eşleşen satır
 * atlanır. Her sahibe aday başına değil, tek özet bildirim gider.
 */
import { ValidationError, __, isValidTckn, isValidVkn, sourceText } from '@atlas/kernel'
import { EMAIL, ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { ImportLeads, ListLeadImportTeams, PreviewLeadImport, type LeadImportInput, type LeadImportOwner, type LeadImportPreviewDto, type LeadInput } from '../contracts/index.ts'
import { duplicateIndex } from '../domain/duplicates.ts'
import type { PartnerDirectory } from './lead-duplicates.ts'
import { leadOpener, visibleLead, type LeadRefs } from './lead.ts'
import type { LinkOption } from './lead-links.ts'
import type { LeadScorer } from './lead-scorer.ts'
import { readCompanySize, readConsent, readIndustry, readLeadTable, sameText, type LeadTableRow } from './lead-table.ts'
import type { CrmTables } from './tables.ts'
import type { TeamDirectory } from './team-directory.ts'

const IMPORT = { permission: 'crm.lead.import' } as const
const MAX_ROWS = 500
const MAX_CONTENT = 1_000_000

interface Plan {
  readonly row: LeadTableRow
  readonly input: LeadInput
  readonly source: string
  readonly problem: string
  readonly duplicate: string
}
interface Checked {
  readonly problem: string
  readonly plans: readonly Plan[]
}
export interface LeadImportDeps {
  readonly tables: Pick<CrmTables, 'leads' | 'sources' | 'campaigns'>
  readonly teams: TeamDirectory
  readonly partners: PartnerDirectory
  readonly refs: LeadRefs
  readonly scorer: LeadScorer
  /** Kullanıcılar; listeyi görme izni yoksa boş döner */
  users(): Promise<readonly LinkOption[]>
}

function validate(raw: unknown): LeadImportInput {
  const r = new InputReader(raw)
  const content = r.text('content', { required: true, max: MAX_CONTENT }) ?? ''
  const title = r.text('title', { max: 200 })
  const record = { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }
  const sourceId = r.text('sourceId', record)
  const campaignId = r.text('campaignId', record)
  const owner = (r.text('owner', { required: true, pattern: /^(me|none|team)$/, patternMessage: __('listeden bir değer seçin') }) ?? 'me') as LeadImportOwner
  const teamId = r.text('teamId', record)
  const includeDuplicates = r.bool('includeDuplicates') ?? false
  if (owner === 'team' && !teamId && !r.issues.some((i) => i.path === 'teamId')) r.issues.push({ path: 'teamId', message: __('dağıtılacak ekibi seçin') })
  r.done()
  return { content, owner, includeDuplicates, ...(title ? { title } : {}), ...(sourceId ? { sourceId } : {}), ...(campaignId ? { campaignId } : {}), ...(teamId ? { teamId } : {}) }
}

export function leadImportHandlers(d: LeadImportDeps) {
  const open = leadOpener(d.tables.leads, d.refs, d.scorer)

  /** Kaydın verilebileceği kişiler; herkese verebilene null */
  async function assignable(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<ReadonlySet<string> | null> {
    if (await ctx.can('crm.lead.read-all')) return null
    const me = ctx.principal?.userId
    return new Set(me ? [me, ...(await d.teams.ledBy(me))] : [])
  }
  const membersIn = (userIds: readonly string[], allowed: ReadonlySet<string> | null) => [...new Set(userIds)].filter((id) => !allowed || allowed.has(id))

  async function check(input: LeadImportInput, ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Checked> {
    const table = readLeadTable(input.content)
    if (table.missing === 'empty') return { plans: [], problem: __('Tabloda aday satırı yok. Başlık satırıyla birlikte yapıştırın.') }
    if (table.missing) return { plans: [], problem: __('Şirket sütunu bulunamadı. Başlık satırında "Şirket" ya da "Firma" yazan bir sütun olmalı.') }
    if (table.rows.length > MAX_ROWS) return { plans: [], problem: __('Bir seferde en çok {max} aday aktarılır.', { max: MAX_ROWS }) }
    const allowed = await assignable(ctx)
    const [sources, campaigns, leads, partners, users, visible] = await Promise.all([d.tables.sources.find({}), d.tables.campaigns.find({}), d.tables.leads.find({}), d.partners.list(), table.rows.some((r) => r.cells.owner) ? d.users() : [], visibleLead(ctx, d.teams)])
    if (input.sourceId && !sources.some((s) => s.id === input.sourceId)) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'sourceId', message: __('kayıt bulunamadı') }])
    if (input.campaignId && !campaigns.some((c) => c.id === input.campaignId)) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'campaignId', message: __('kayıt bulunamadı') }])
    let members: string[] = []
    if (input.owner === 'team') {
      members = membersIn((await d.teams.teams()).find((t) => t.teamId === input.teamId)?.userIds ?? [], allowed)
      if (!members.length) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'teamId', message: __('bu ekipte aday verebileceğiniz kimse yok') }])
    }
    const byName = <T>(rows: readonly T[], names: (row: T) => readonly string[]) => Map.groupBy(rows.flatMap((row) => [...new Set(names(row).map(sameText))].filter(Boolean).map((name) => ({ name, row }))), (x) => x.name)
    const sourceOf = byName(sources, (s) => [s.code, s.name])
    const campaignOf = byName(campaigns, (c) => [c.name])
    const userOf = byName(users, (u) => [u.label])
    const known = duplicateIndex([
      ...partners.map((p) => ({ email: p.email, phone: p.phone, name: p.name, label: __('Cari: {name}', { name: [p.code, p.name].filter(Boolean).join(' · ') }) })),
      // Görme izni olmayan kaydın numarası verilmez.
      ...leads.filter((l) => l.status !== 'converted').map((l) => ({ email: l.email, phone: l.phone, name: l.company_name, label: visible(l) ? __('Aday: {number}', { number: l.number }) : __('Görme izniniz olmayan bir aday') })),
    ])
    const listed = duplicateIndex<{ email: string; phone: string; name: string; label: string }>([])
    let turn = 0

    const plans = table.rows.map((row): Plan => {
      const c = row.cells
      const issues: string[] = []
      const bad = (column: string, value: string) => issues.push(__('{column} okunamadı: "{value}"', { column, value }))
      const long = (column: string, value: string, max: number) => value.length > max && issues.push(__('{column} en çok {max} karakter olabilir', { column, max }))
      if (!c.company) issues.push(__('şirket adı boş'))
      if (!c.phone && !c.email) issues.push(__('telefon ya da e-posta gerekli'))
      if (c.email && !EMAIL.test(c.email)) bad(__('e-posta'), c.email)
      const taxNumber = c.taxNumber.replace(/\s/g, '')
      if (taxNumber && !isValidVkn(taxNumber) && !isValidTckn(taxNumber)) issues.push(__('vergi no geçerli değil'))
      long(__('şirket'), c.company, 200)
      long(__('kişi'), c.contact, 200)
      long(__('telefon'), c.phone, 200)
      long(__('konu'), c.title, 200)
      long(__('talep'), c.message, 2000)
      const [industry, companySize, consent] = [readIndustry(c.industry), readCompanySize(c.size), readConsent(c.consent)]
      if (industry === null) bad(__('sektör'), c.industry)
      if (companySize === null) bad(__('şirket büyüklüğü'), c.size)
      if (consent === null) bad(__('pazarlama rızası'), c.consent)
      const pick = <T extends { readonly id?: string; readonly value?: string }>(value: string, index: Map<string, Array<{ row: T }>>, label: string): T | undefined => {
        if (!value) return undefined
        const found = index.get(sameText(value)) ?? []
        if (found.length !== 1) issues.push(found.length ? __('bu adda birden çok {column} var: {value}', { column: label, value }) : __('{column} kayıtlı değil: {value}', { column: label, value }))
        return found.length === 1 ? found[0]!.row : undefined
      }
      const source = pick(c.source, sourceOf, __('kaynak')) ?? sources.find((s) => s.id === input.sourceId)
      const campaign = pick(c.campaign, campaignOf, __('kampanya'))?.id ?? input.campaignId
      const named = pick(c.owner, userOf, __('kullanıcı'))?.value
      if (named && allowed && !allowed.has(named)) issues.push(__('{name} ekibinizde değil; aday veremezsiniz', { name: c.owner }))

      const me = { email: c.email, phone: c.phone, name: c.company, label: __('Listenin {line}. satırı', { line: row.line }) }
      const match = known.find(me) ?? listed.find(me)
      listed.add(me)
      const duplicate = match ? `${match.item.label} (${__('aynı {reasons}', { reasons: match.reasons.join(', ') })})` : ''
      const skipped = !!duplicate && !input.includeDuplicates
      // Sırayla dağıtım yalnızca aktarılan satırlarda ilerler.
      const ownerId = named ?? (input.owner === 'me' ? (ctx.principal?.userId ?? undefined) : input.owner === 'team' && !skipped ? members[turn++ % members.length] : undefined)
      return {
        row,
        source: source?.name ?? '',
        problem: issues.join('; '),
        duplicate,
        input: {
          title: (c.title || input.title || c.company).slice(0, 200),
          companyName: c.company,
          contactName: c.contact,
          email: c.email,
          phone: c.phone,
          message: c.message,
          taxNumber,
          consentMarketing: consent === true,
          ...(industry ? { industry } : {}),
          ...(companySize ? { companySize } : {}),
          ...(source ? { sourceId: source.id } : {}),
          ...(campaign ? { campaignId: campaign } : {}),
          ...(ownerId ? { ownerId } : {}),
        },
      }
    })
    return { problem: '', plans }
  }
  const chosen = (plans: readonly Plan[], input: LeadImportInput) => plans.filter((p) => input.includeDuplicates || !p.duplicate)

  const preview: QueryHandlerRegistration<LeadImportInput, LeadImportPreviewDto> = {
    query: PreviewLeadImport,
    access: IMPORT,
    validate,
    async handle(input, ctx) {
      const { problem, plans } = await check(input, ctx)
      return {
        problem,
        problemCount: plans.filter((p) => p.problem).length,
        duplicateCount: plans.filter((p) => p.duplicate).length,
        importCount: chosen(plans, input).length,
        rows: plans.map((p) => ({ line: p.row.line, companyName: p.input.companyName, contactName: p.input.contactName ?? '', phone: p.input.phone ?? '', email: p.input.email ?? '', title: p.input.title, source: p.source, problem: p.problem, duplicate: p.duplicate })),
      }
    },
  }

  const teams: QueryHandlerRegistration<Record<string, never>, LinkOption[]> = {
    query: ListLeadImportTeams,
    access: IMPORT,
    async handle(_input, ctx) {
      const allowed = await assignable(ctx)
      return (await d.teams.teams()).flatMap((t) => {
        const count = membersIn(t.userIds, allowed).length
        return count ? [{ value: t.teamId, label: __('{name} ({count} kişi)', { name: t.name, count }) }] : []
      })
    },
  }

  const run: CommandHandlerRegistration<LeadImportInput, { imported: number; skipped: number }> = {
    command: ImportLeads,
    access: IMPORT,
    validate,
    async handle(input, ctx) {
      const { problem, plans } = await check(input, ctx)
      if (problem) throw new ValidationError(problem, [])
      const bad = plans.filter((p) => p.problem).length
      if (bad) throw new ValidationError(__('{count} satırda sorun var; düzeltip yeniden denetleyin.', { count: bad }), [])
      const rows = chosen(plans, input)
      if (!rows.length) throw new ValidationError(__('Aktarılacak yeni aday yok; satırların tümü kayıtlı.'), [])
      const given = new Map<string, number>()
      for (const p of rows) {
        const lead = await open(ctx, p.input, { quiet: true })
        if (lead.owner_id) given.set(lead.owner_id, (given.get(lead.owner_id) ?? 0) + 1)
      }
      for (const [user, count] of given)
        await ctx.notifications.notify([user], { kind: 'crm.leads-imported', title: sourceText('Size yeni adaylar verildi'), body: sourceText('{count} aday listeden aktarıldı', { count }), link: '/crm/follow-ups' })
      return { imported: rows.length, skipped: plans.length - rows.length }
    },
  }
  return { queries: [preview, teams], commands: [run] }
}
