/**
 * Kurulum · Özellikler (renk, beden …). Değerler tek bir metin alanında satır satır girilir:
 * "KOD=Ad" ya da renk için "KOD=Ad=#RRGGBB".
 */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { CreateAttribute, ListAttributes, UpdateAttribute, type AttributeDto } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const SETTINGS = 'product.settings.manage'
export const DISPLAY_LABELS = translated({ select: 'Açılır liste', radio: 'Seçenek düğmeleri', color: 'Renk kutuları' } as const)

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [attributes, canManage] = await Promise.all([ctx.queries.ask(ListAttributes, {}), ctx.can(SETTINGS)])
  return respond.view('product::attributes/index', {
    attributes,
    canManage,
    displayLabels: DISPLAY_LABELS,
    saved: ctx.query.saved === '1' ? __('Özellik kaydedildi.') : '',
    links: { create: ctx.url('attributes.new'), show: (id: string) => ctx.url('attributes.show', { id }) },
  })
}

const valuesText = (a: AttributeDto) =>
  a.values.map((v) => [v.code, v.name, ...(v.colorHex ? [v.colorHex] : [])].join('=')).join('\n')

/** Metin alanını değer listesine çevirir; satır numarasıyla hata verir. */
function parseValues(text: string): {
  values: Array<{ code: string; name: string; colorHex?: string }>
  error?: string
} {
  const values: Array<{ code: string; name: string; colorHex?: string }> = []
  const lines = text.split(/\r?\n/).map((l) => l.trim())
  for (const [i, line] of lines.entries()) {
    if (!line) continue
    const [code = '', name = '', colorHex = ''] = line.split('=').map((p) => p.trim())
    if (!code || !name) return { values, error: __('{value}. satır "KOD=Ad" biçiminde olmalı', { value: i + 1 }) }
    values.push({ code: code.toUpperCase(), name, ...(colorHex ? { colorHex } : {}) })
  }
  return { values }
}

async function form(
  ctx: HttpRequestContext,
  data: { attribute?: AttributeDto; values: Record<string, unknown> },
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const canManage = await ctx.can(SETTINGS)
  const a = data.attribute
  return respond.view(
    'product::attributes/form',
    {
      ...data,
      ...extra,
      canManage,
      displayOptions: Object.entries(DISPLAY_LABELS).map(([value, label]) => ({ value, label })),
      links: {
        index: ctx.url('attributes.index'),
        action: a ? ctx.url('attributes.update', { id: a.id }) : ctx.url('attributes.store'),
      },
    },
    status
  )
}

const formValues = (ctx: HttpRequestContext) => ({
  name: str(ctx.body.name),
  display: str(ctx.body.display) || 'select',
  sequence: str(ctx.body.sequence),
  valuesText: str(ctx.body.valuesText),
})

/** Metin alanındaki satır hatası, alan hatası olarak gösterilir. */
function toInput(v: ReturnType<typeof formValues>) {
  const parsed = parseValues(v.valuesText)
  return {
    parsed,
    input: {
      name: v.name,
      display: v.display,
      ...(v.sequence ? { sequence: v.sequence } : {}),
      values: parsed.values,
    },
  }
}

/** Değer satırı hatalarını (values[3].code) metin alanına taşır. */
function withValueErrors(failure: FormFailure): FormFailure {
  const entry = Object.entries(failure.fields).find(([k]) => k === 'values' || k.startsWith('values['))
  if (!entry) return failure
  const row = /^values\[(\d+)\]/.exec(entry[0])
  const message = row ? __('{row}. değer: {entry}', { row: Number(row[1]) + 1, entry: entry[1] }) : entry[1]
  return { ...failure, fields: { ...failure.fields, valuesText: message } }
}

export const create = (ctx: HttpRequestContext) => form(ctx, { values: { display: 'select', valuesText: '' } }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = formValues(ctx)
  const { parsed, input } = toInput(v)
  if (parsed.error)
    return form(
      ctx,
      { values: v },
      { failure: { message: __('Lütfen işaretli alanları düzeltin.'), fields: { valuesText: parsed.error } } },
      422
    )
  try {
    const a = await ctx.commands.dispatch(CreateAttribute, input as never)
    return respond.redirect(`${ctx.url('attributes.show', { id: a.id })}?saved=1`)
  } catch (error) {
    return form(ctx, { values: v }, { failure: withValueErrors(formFailure(error)) }, 422)
  }
}

const find = async (ctx: HttpRequestContext) =>
  (await ctx.queries.ask(ListAttributes, {})).find((a) => a.id === ctx.params.id)

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const attribute = await find(ctx)
  if (!attribute) return respond.redirect(ctx.url('attributes.index'))
  return form(
    ctx,
    { attribute, values: { ...attribute, sequence: String(attribute.sequence), valuesText: valuesText(attribute) } },
    ctx.query.saved === '1' ? { saved: __('Özellik kaydedildi.') } : {}
  )
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = formValues(ctx)
  const attribute = await find(ctx)
  if (!attribute) return respond.redirect(ctx.url('attributes.index'))
  const { parsed, input } = toInput(v)
  if (parsed.error)
    return form(
      ctx,
      { attribute, values: v },
      { failure: { message: __('Lütfen işaretli alanları düzeltin.'), fields: { valuesText: parsed.error } } },
      422
    )
  try {
    await ctx.commands.dispatch(UpdateAttribute, {
      ...(input as never as object),
      id: attribute.id,
      version: Number(ctx.body.version),
    } as never)
    return respond.redirect(`${ctx.url('attributes.show', { id: attribute.id })}?saved=1`)
  } catch (error) {
    return form(ctx, { attribute, values: v }, { failure: withValueErrors(formFailure(error)) }, 422)
  }
}
