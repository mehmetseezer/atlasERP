/** Filo · Sürücüler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateDriver,
  DeleteDriver,
  GetDriver,
  PageDrivers,
  UpdateDriver,
  DriverLicenseClassOptions,
  ListDriverLinkChoices,
  DriverPanel,
  type DriverDto,
  type DriverInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { outsideLabels, outsideOptions } from '../outside.ts'

const PREFIX = 'drivers'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('fleet.driver.create'), ctx.can('fleet.driver.update'), ctx.can('fleet.driver.delete')])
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

const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListDriverLinkChoices, { source: 'baseUser' }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], baseUserChoices] = await Promise.all([
    can(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'name', label: __('Ad soyad') },
    { value: 'userId', label: __('Sistem kullanıcısı'), options: baseUserChoices },
    { value: 'phone', label: __('Telefon') },
  ]
  const employees = await outsideLabels(ctx, 'employee')
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageDrivers, { grid })
  return respond.view('fleet::drivers/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.name, optionLabel(employees, d.employeeId), optionLabel(baseUserChoices, d.userId), d.phone, optionLabel(DriverLicenseClassOptions, d.licenseClass), dmy(d.licenseValidTo)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  name: string
  employeeId: string
  userId: string
  phone: string
  licenseClass: string
  licenseValidTo: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: DriverDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [baseUserChoices] = await Promise.all([baseUserOptions(ctx)])
  const panels = record ? await ctx.panels(DriverPanel, { driverId: record.id }) : []
  return respond.view(
    'fleet::drivers/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni sürücü'),
      number: record ? record.name : '',
      values,
      options: {
        userId: withCurrent(baseUserChoices, values.userId),
        licenseClass: DriverLicenseClassOptions,
        employeeId: await outsideOptions(ctx, 'employee', values.employeeId),
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      panels,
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

const valuesOf = (d: DriverDto): Values => ({
  name: d.name,
  employeeId: d.employeeId,
  userId: d.userId ?? '',
  phone: d.phone,
  licenseClass: d.licenseClass ?? '',
  licenseValidTo: d.licenseValidTo ?? '',
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  name: str(ctx.body.name),
  employeeId: str(ctx.body.employeeId),
  userId: str(ctx.body.userId),
  phone: str(ctx.body.phone),
  licenseClass: str(ctx.body.licenseClass),
  licenseValidTo: str(ctx.body.licenseValidTo),
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    name: v.name,
    employeeId: v.employeeId,
    ...(v.userId ? { userId: v.userId } : {}),
    phone: v.phone,
    ...(v.licenseClass ? { licenseClass: v.licenseClass } : {}),
    ...(v.licenseValidTo ? { licenseValidTo: v.licenseValidTo } : {}),
    active: v.active === 'true',
  }) as DriverInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateDriver, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDriver, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDriver, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateDriver, {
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
  const record = await ctx.queries.ask(GetDriver, { id: ctx.params.id! })
  return respond.view('fleet::drivers/delete', {
    record,
    title: record.name,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteDriver, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetDriver, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
