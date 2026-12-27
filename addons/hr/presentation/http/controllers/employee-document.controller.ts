/** İnsan kaynakları · Personel belgeleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateEmployeeDocument,
  DeleteEmployeeDocument,
  GetEmployeeDocument,
  PageEmployeeDocuments,
  UpdateEmployeeDocument,
  ListEmployees,
  ListDocumentTypes,
  ListEmployeeDocumentLinkChoices,
  GetEmployeeDocumentCustomFields,
  type EmployeeDocumentDto,
  type EmployeeDocumentInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'employee-documents'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('hr.employee-document.create'), ctx.can('hr.employee-document.update'), ctx.can('hr.employee-document.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''
/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Kayıtlı bağlantı listede yoksa (pasif ya da izinsiz) kaybolmasın diye seçenek olarak eklenir. */
const withCurrent = (options: Option[], value: string | undefined): Option[] =>
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: __('Listede olmayan kayıt') }]

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: __('Ben') }, ...options]

const employeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEmployees, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const documentTypeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListDocumentTypes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListEmployeeDocumentLinkChoices, { source: 'baseUser' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('hr.employee-document.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetEmployeeDocumentCustomFields, {})
  if (!definitions.length) return undefined
  const body = ctx.body.custom && typeof ctx.body.custom === 'object' ? (ctx.body.custom as Record<string, unknown>) : {}
  return Object.fromEntries(
    definitions.map((d) => {
      const raw = body[d.code]
      if (d.type === 'multiselect') return [d.code, Array.isArray(raw) ? raw : raw ? [raw] : []]
      return [d.code, Array.isArray(raw) ? raw.at(-1) : (raw ?? null)]
    })
  )
}

async function customSection(ctx: HttpRequestContext, id: string | undefined, given: Record<string, unknown> | undefined, failure: FormFailure | undefined) {
  const { definitions, values } = await ctx.queries.ask(GetEmployeeDocumentCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, employeeChoices, documentTypeChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    employeeOptions(ctx),
    documentTypeOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Kayıt no') },
    { value: 'employeeId', label: __('Personel'), options: employeeChoices },
    { value: 'typeId', label: __('Belge türü'), options: documentTypeChoices },
    { value: 'documentNo', label: __('Belge no') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageEmployeeDocuments, { grid })
  return respond.view('hr::employee-documents/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(employeeChoices, d.employeeId), optionLabel(documentTypeChoices, d.typeId), d.documentNo, dmy(d.issuedOn), dmy(d.validUntil)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  employeeId: string
  typeId: string
  documentNo: string
  issuedOn: string
  validUntil: string
  responsibleUserId: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: EmployeeDocumentDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [employeeChoices, documentTypeChoices, baseUserChoices] = await Promise.all([employeeOptions(ctx), documentTypeOptions(ctx), baseUserOptions(ctx)])
  return respond.view(
    'hr::employee-documents/form',
    {
      record: record ?? null,
      title: record ? record.documentNo : __('Yeni personel belgesi'),
      number: record ? record.number : '',
      values,
      options: {
        employeeId: withCurrent(employeeChoices, values.employeeId),
        typeId: withCurrent(documentTypeChoices, values.typeId),
        responsibleUserId: withCurrent(withMe(ctx, baseUserChoices), values.responsibleUserId),
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: EmployeeDocumentDto): Values => ({
  employeeId: d.employeeId ?? '',
  typeId: d.typeId ?? '',
  documentNo: d.documentNo,
  issuedOn: d.issuedOn ?? '',
  validUntil: d.validUntil ?? '',
  responsibleUserId: d.responsibleUserId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  employeeId: str(ctx.body.employeeId),
  typeId: str(ctx.body.typeId),
  documentNo: str(ctx.body.documentNo),
  issuedOn: str(ctx.body.issuedOn),
  validUntil: str(ctx.body.validUntil),
  responsibleUserId: str(ctx.body.responsibleUserId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    ...(v.typeId ? { typeId: v.typeId } : {}),
    documentNo: v.documentNo,
    ...(v.issuedOn ? { issuedOn: v.issuedOn } : {}),
    ...(v.validUntil ? { validUntil: v.validUntil } : {}),
    ...(v.responsibleUserId ? { responsibleUserId: v.responsibleUserId } : {}),
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as EmployeeDocumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  employeeId: str(ctx.query.employeeId),
  typeId: str(ctx.query.typeId),
  issuedOn: localDate(new Date()),
  responsibleUserId: ctx.userId ?? '',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateEmployeeDocument, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEmployeeDocument, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEmployeeDocument, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateEmployeeDocument, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEmployeeDocument, { id: ctx.params.id! })
  return respond.view('hr::employee-documents/delete', {
    record,
    title: record.documentNo,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteEmployeeDocument, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetEmployeeDocument, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
