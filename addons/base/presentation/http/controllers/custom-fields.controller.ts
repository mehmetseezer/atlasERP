/**
 * Sistem yönetimi · Kurulum · Özel alanlar (ADR-0010). Tanım listesi ve tanım formu; değerler
 * hedef kaydın kendi formunda ("Ek bilgiler") girilir.
 */
import { __, translated } from '@atlas/kernel'
import {
  respond,
  type CustomFieldOption,
  type CustomFieldType,
  type HttpRequestContext,
  type HttpResponse,
} from '@atlas/sdk'
import {
  GetCustomField,
  ListCustomFields,
  SaveCustomField,
  type CustomFieldDto,
  type CustomFieldTargetDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

export const TYPE_LABELS: Record<CustomFieldType, string> = translated({
  text: 'Metin',
  longtext: 'Uzun metin',
  integer: 'Tam sayı',
  decimal: 'Ondalık sayı',
  date: 'Tarih',
  boolean: 'Evet / hayır',
  select: 'Seçim listesi',
  multiselect: 'Çoklu seçim',
  link: 'Kayıt bağlantısı',
})

interface FormValues {
  resourceType: string
  code: string
  label: string
  type: string
  required: boolean
  filterable: boolean
  options: string
  maxLength: string
  scale: string
  min: string
  max: string
  linkType: string
  help: string
  sequence: string
  active: boolean
  version: string
}

const optionsText = (options: readonly CustomFieldOption[]) =>
  options.map((o) => (o.value === o.label ? o.label : `${o.value}=${o.label}`)).join('\n')

/** Her satır bir seçenek: "Etiket" ya da "değer=Etiket". */
function parseOptions(text: string): CustomFieldOption[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf('=')
      if (i <= 0) return { value: line, label: line }
      return { value: line.slice(0, i).trim(), label: line.slice(i + 1).trim() }
    })
}

/** Ondalık alan sınırı formda "1250,50" gibi girilir; Core küçük birimle saklar. */
function toMinor(text: string, scale: number): number | string | null {
  const t = text.trim()
  if (!t) return null
  const normalized = t.replace(/\s/g, '').replace(/\./g, '').replace(',', '.')
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(t.includes(',') ? normalized : t)
  if (!m || (m[3] ?? '').length > scale) return t
  const minor = Number(`${m[2]}${(m[3] ?? '').padEnd(scale, '0')}`)
  return m[1] === '-' ? -minor : minor
}

function fromMinor(minor: number | null, scale: number): string {
  if (minor === null) return ''
  const digits = String(Math.abs(minor)).padStart(scale + 1, '0')
  const text = scale === 0 ? digits : `${digits.slice(0, -scale)},${digits.slice(-scale)}`
  return minor < 0 ? `-${text}` : text
}

const int = (text: string): number | string | null => {
  const t = text.trim()
  if (!t) return null
  return /^-?\d+$/.test(t) ? Number(t) : t
}

function valuesOf(field: CustomFieldDto): FormValues {
  const scale = field.scale ?? 2
  const isDecimal = field.type === 'decimal'
  return {
    resourceType: field.resourceType,
    code: field.code,
    label: field.label,
    type: field.type,
    required: field.required,
    filterable: field.filterable,
    options: optionsText(field.options),
    maxLength: field.maxLength === null ? '' : String(field.maxLength),
    scale: field.scale === null ? '' : String(field.scale),
    min: isDecimal ? fromMinor(field.min, scale) : field.min === null ? '' : String(field.min),
    max: isDecimal ? fromMinor(field.max, scale) : field.max === null ? '' : String(field.max),
    linkType: field.linkType ?? '',
    help: field.help ?? '',
    sequence: String(field.sequence),
    active: field.active,
    version: String(field.version),
  }
}

function valuesFromBody(body: Record<string, unknown>, existing?: CustomFieldDto): FormValues {
  const flag = (k: string) => body[k] === 'true' || body[k] === 'on'
  return {
    resourceType: existing?.resourceType ?? str(body.resourceType),
    code: existing?.code ?? str(body.code).trim(),
    label: str(body.label),
    type: existing && existing.usage > 0 ? existing.type : str(body.type),
    required: flag('required'),
    filterable: flag('filterable'),
    options: str(body.options),
    maxLength: str(body.maxLength),
    scale: str(body.scale),
    min: str(body.min),
    max: str(body.max),
    linkType: str(body.linkType),
    help: str(body.help),
    sequence: str(body.sequence),
    active: existing ? flag('active') : true,
    version: str(body.version),
  }
}

function commandInput(v: FormValues, id?: string) {
  const type = v.type as CustomFieldType
  const scaleNum = int(v.scale)
  const scale = typeof scaleNum === 'number' ? scaleNum : 2
  const bound = (text: string) => (type === 'decimal' ? toMinor(text, scale) : int(text))
  return {
    ...(id ? { id, version: Number(v.version) } : {}),
    resourceType: v.resourceType,
    code: v.code,
    label: v.label,
    type,
    required: v.required,
    filterable: v.filterable,
    options: type === 'select' || type === 'multiselect' ? parseOptions(v.options) : [],
    maxLength: type === 'text' || type === 'longtext' ? int(v.maxLength) : null,
    scale: type === 'decimal' ? scaleNum : null,
    min: type === 'integer' || type === 'decimal' ? bound(v.min) : null,
    max: type === 'integer' || type === 'decimal' ? bound(v.max) : null,
    linkType: type === 'link' ? v.linkType : null,
    help: v.help,
    sequence: int(v.sequence) ?? 0,
    active: v.active,
  }
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const resourceType = typeof ctx.query.type === 'string' ? ctx.query.type : ''
  const { targets, fields } = await ctx.queries.ask(ListCustomFields, resourceType ? { resourceType } : {})
  return respond.view('base::system/custom-fields/index', {
    targets,
    fields,
    resourceType,
    typeLabels: TYPE_LABELS,
    saved: ctx.query.saved === '1' ? __('Özel alan kaydedildi.') : undefined,
    links: {
      create: ctx.url('custom-fields.create') + (resourceType ? `?type=${encodeURIComponent(resourceType)}` : ''),
      show: (id: string) => ctx.url('custom-fields.show', { id }),
      filter: (type: string) => ctx.url('custom-fields.index') + (type ? `?type=${encodeURIComponent(type)}` : ''),
    },
  })
}

async function form(
  ctx: HttpRequestContext,
  targets: readonly CustomFieldTargetDto[],
  values: FormValues,
  field: CustomFieldDto | undefined,
  extra: { failure?: FormFailure; saved?: string } = {},
  status?: number
): Promise<HttpResponse> {
  return respond.view(
    'base::system/custom-fields/form',
    {
      field,
      values,
      targetOptions: targets.map((t) => ({ value: t.type, label: t.label })),
      typeOptions: Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
      typeLabels: TYPE_LABELS,
      targetLabel: targets.find((t) => t.type === values.resourceType)?.label ?? values.resourceType,
      ...extra,
      links: {
        index: ctx.url('custom-fields.index'),
        action: field ? ctx.url('custom-fields.update', { id: field.id }) : ctx.url('custom-fields.store'),
      },
    },
    status
  )
}

const blank = (resourceType: string): FormValues => ({
  resourceType,
  code: '',
  label: '',
  type: 'text',
  required: false,
  filterable: false,
  options: '',
  maxLength: '',
  scale: '2',
  min: '',
  max: '',
  linkType: '',
  help: '',
  sequence: '0',
  active: true,
  version: '',
})

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { targets } = await ctx.queries.ask(ListCustomFields, {})
  const type =
    typeof ctx.query.type === 'string' && targets.some((t) => t.type === ctx.query.type)
      ? ctx.query.type
      : (targets[0]?.type ?? '')
  return form(ctx, targets, blank(type), undefined)
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = valuesFromBody(ctx.body)
  try {
    const field = await ctx.commands.dispatch(SaveCustomField, commandInput(values) as never)
    return respond.redirect(`${ctx.url('custom-fields.show', { id: field.id })}?saved=1`)
  } catch (error) {
    const { targets } = await ctx.queries.ask(ListCustomFields, {})
    return form(ctx, targets, values, undefined, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const field = await ctx.queries.ask(GetCustomField, { id: ctx.params.id! })
  const { targets } = await ctx.queries.ask(ListCustomFields, {})
  return form(ctx, targets, valuesOf(field), field, ctx.query.saved === '1' ? { saved: __('Özel alan kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const existing = await ctx.queries.ask(GetCustomField, { id })
  const values = valuesFromBody(ctx.body, existing)
  try {
    await ctx.commands.dispatch(SaveCustomField, commandInput(values, id) as never)
    return respond.redirect(`${ctx.url('custom-fields.show', { id })}?saved=1`)
  } catch (error) {
    const { targets } = await ctx.queries.ask(ListCustomFields, {})
    return form(ctx, targets, values, existing, { failure: formFailure(error) }, 422)
  }
}
