/** Müşteri ilişkileri · Excel'den aday aktarma (ADR-0084). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { decodeText, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ImportLeads, LeadImportOwnerOptions, ListCampaigns, ListLeadImportTeams, ListSources, PreviewLeadImport, type LeadImportInput, type LeadImportOwner, type LeadImportPreviewDto } from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  content: string
  title: string
  sourceId: string
  campaignId: string
  owner: string
  teamId: string
  includeDuplicates: boolean
}
const EMPTY: Values = { content: '', title: '', sourceId: '', campaignId: '', owner: 'me', teamId: '', includeDuplicates: false }

async function options(load: () => Promise<ReadonlyArray<{ readonly id: string; readonly name: string }>>) {
  try {
    return (await load()).map((x) => ({ value: x.id, label: x.name }))
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

async function page(ctx: HttpRequestContext, values: Values, extra: { failure?: FormFailure; preview?: LeadImportPreviewDto } = {}): Promise<HttpResponse> {
  const [sources, campaigns, teams] = await Promise.all([options(() => ctx.queries.ask(ListSources, {})), options(() => ctx.queries.ask(ListCampaigns, {})), ctx.queries.ask(ListLeadImportTeams, {})])
  const p = extra.preview
  const [imported, skipped] = [Number(ctx.query.imported) || 0, Number(ctx.query.skipped) || 0]
  return respond.view(
    'crm::leads/import',
    {
      values,
      failure: extra.failure ?? null,
      saved: imported ? (skipped ? __('{imported} aday aktarıldı, kayıtlı olan {skipped} satır atlandı.', { imported, skipped }) : __('{imported} aday aktarıldı.', { imported })) : '',
      ready: !!p && !p.problem && !p.problemCount && p.importCount > 0,
      // Sorunlu, sonra kayıtlı satırlar önce görünür.
      preview: p ? { ...p, rows: [...p.rows].sort((a, b) => Number(!a.problem) - Number(!b.problem) || Number(!a.duplicate) - Number(!b.duplicate)) } : null,
      options: { sourceId: sources, campaignId: campaigns, teamId: teams, owner: LeadImportOwnerOptions.filter((o) => o.value !== 'team' || teams.length) },
      links: { action: ctx.url('lead-import.store'), index: ctx.url('leads.index'), followUps: ctx.url('follow-ups.index') },
    },
    extra.failure ? 422 : 200
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, EMPTY)

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const values: Values = { content: str(b.content), title: str(b.title), sourceId: str(b.sourceId), campaignId: str(b.campaignId), owner: str(b.owner), teamId: str(b.teamId), includeDuplicates: flag(b.includeDuplicates) }
  const file = ctx.files.file
  if (file?.size) {
    if (/\.(xlsx?|pdf)$/i.test(file.name)) return page(ctx, values, { failure: { message: __('Excel dosyasını CSV olarak kaydedip yükleyin ya da hücreleri kopyalayıp yapıştırın.'), fields: { file: __('desteklenmeyen dosya') } } })
    values.content = decodeText(file.bytes)
  }
  const input: LeadImportInput = {
    content: values.content,
    owner: values.owner as LeadImportOwner,
    includeDuplicates: values.includeDuplicates,
    ...(values.title ? { title: values.title } : {}),
    ...(values.sourceId ? { sourceId: values.sourceId } : {}),
    ...(values.campaignId ? { campaignId: values.campaignId } : {}),
    ...(values.owner === 'team' && values.teamId ? { teamId: values.teamId } : {}),
  }
  try {
    if (str(b.intent) === 'import') {
      const { imported, skipped } = await ctx.commands.dispatch(ImportLeads, input)
      return respond.redirect(`${ctx.url('lead-import.new')}?imported=${imported}&skipped=${skipped}`)
    }
    return page(ctx, values, { preview: await ctx.queries.ask(PreviewLeadImport, input) })
  } catch (error) {
    return page(ctx, values, { failure: formFailure(error) })
  }
}
