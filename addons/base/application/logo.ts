/** Şirket logosu: belge çıktılarının antetine basılır. Dosya şirkete aittir; yalnızca çalışılan şirketin logosu değişir. */
import { AuthenticationError, DomainError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetCompanyLogo, RemoveCompanyLogo, SetCompanyLogo, type CompanyDto, type CompanyLogoDto } from '../contracts/index.ts'
import { companyNotFound } from '../domain/errors.ts'
import type { CompanyRow } from './ports/identity-store.ts'
import { toCompanyDto, type BaseDeps } from './service.ts'

const MANAGE = { permission: 'base.company.manage' } as const
const PRINTABLE = /\.(png|jpe?g)$/i

/** Dosyası bulunamayan logo yok sayılır: logo yüzünden belge çıktısı durmaz. */
async function readLogo(files: Pick<HandlerContext['files'], 'read'>, fileId: string): Promise<CompanyLogoDto | null> {
  if (!fileId) return null
  try {
    const { file, data } = await files.read(fileId)
    return { name: file.name, mime: file.mime as CompanyLogoDto['mime'], data }
  } catch (error) {
    if (error instanceof NotFoundError) return null
    throw error
  }
}

export function logoHandlers(deps: BaseDeps) {
  const current = async (id: string, ctx: HandlerContext): Promise<CompanyRow> => {
    if (id !== ctx.companyId) throw new DomainError(__('Logo yalnızca çalıştığınız şirkette değiştirilir. Önce üst çubuktan bu şirkete geçin.'))
    const row = await deps.t.companies.findOne({ id })
    if (!row) throw companyNotFound(id)
    return row
  }
  /** Şirket formunun sürümü artmaz: logo, formu açık olan kullanıcının kaydını engellemez. */
  const replace = async (row: CompanyRow, next: { id: string; name: string } | null, ctx: HandlerContext): Promise<CompanyDto> => {
    const before = await readLogo(ctx.files, row.logo_file_id)
    if (before) await ctx.files.hide(row.logo_file_id)
    const patch = { logo_file_id: next?.id ?? '', updated_at: ctx.now().toISOString() }
    await deps.t.companies.update({ id: row.id }, patch)
    ctx.audit.resource('company', row.id, { logo: { before: before?.name ?? null, after: next?.name ?? null } })
    return toCompanyDto({ ...row, ...patch })
  }

  const set: CommandHandlerRegistration<{ id: string; name: string; data: Uint8Array }, CompanyDto> = {
    command: SetCompanyLogo,
    access: MANAGE,
    validate(input) {
      const v = (input ?? {}) as { id?: unknown; name?: unknown; data?: unknown }
      const r = new InputReader({ id: v.id, name: v.name })
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const name = r.text('name', { required: true, max: 255 }) ?? ''
      if (name && !PRINTABLE.test(name)) r.issues.push({ path: 'logo', message: __('PNG ya da JPG olmalı') })
      if (!(v.data instanceof Uint8Array) || v.data.byteLength === 0) r.issues.push({ path: 'logo', message: __('zorunlu') })
      r.done()
      return { id, name, data: v.data as Uint8Array }
    },
    async handle({ id, name, data }, ctx) {
      const row = await current(id, ctx)
      return replace(row, await ctx.files.store({ name, data }), ctx)
    },
  }
  const remove: CommandHandlerRegistration<{ id: string }, CompanyDto> = {
    command: RemoveCompanyLogo,
    access: MANAGE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle({ id }, ctx) {
      const row = await current(id, ctx)
      if (!row.logo_file_id) throw new ValidationError(__('Şirketin logosu yok.'), [])
      return replace(row, null, ctx)
    },
  }
  const get: QueryHandlerRegistration<Record<string, never>, CompanyLogoDto | null> = {
    query: GetCompanyLogo,
    // Belgeyi görebilen herkes logoyu da görür; şirket kartını görme izni aranmaz.
    access: { public: true },
    async handle(_input, ctx) {
      if (!ctx.principal || !ctx.companyId) throw new AuthenticationError(__('Kimlik doğrulaması gerekli.'))
      return readLogo(ctx.files, (await deps.t.companies.findOne({ id: ctx.companyId }))?.logo_file_id ?? '')
    },
  }
  return { commands: [set, remove], queries: [get] }
}
