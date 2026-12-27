/** Bordro · Ödeme ve kesinti türleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateItem,
  DeleteItem,
  GetItem,
  ListItems,
  UpdateItem,
  DefaultItems,
  LoadDefaultItems,
  ItemKindOptions,
  ItemTaxReliefOptions,
  ItemAccountRoleOptions,
  type ItemDto,
  type ItemInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'items'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('payroll.item.create'), ctx.can('payroll.item.update'), ctx.can('payroll.item.delete')])
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate]] = await Promise.all([
    ctx.queries.ask(ListItems, {}),
    can(ctx),
  ])
  return respond.view('payroll::items/index', {
    canCreate,
    // Kodu listede olmayan hazır kayıt varsa düğme görünür.
    loadable: canCreate && DefaultItems.some((s) => !rows.some((d) => d.code === s.code)),
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.code, d.name, optionLabel(ItemKindOptions, d.kind), d.sgkSubject ? __('Evet') : __('Hayır'), d.gvSubject ? __('Evet') : __('Hayır'), d.dvSubject ? __('Evet') : __('Hayır')],
      })),
      [
        { value: 'code', label: __('Kod'), text: (r) => r.cells[0]! },
        { value: 'name', label: __('Ad'), text: (r) => r.cells[1]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), defaults: ctx.url(`${PREFIX}.defaults`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  kind: string
  sgkSubject: string
  gvSubject: string
  dvSubject: string
  isMeal: string
  taxRelief: string
  accountRole: string
  isActive: string
}

async function form(
  ctx: HttpRequestContext,
  record: ItemDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  return respond.view(
    'payroll::items/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni ödeme ve kesinti türü'),
      number: record ? record.code : '',
      values,
      options: {
        kind: ItemKindOptions,
        taxRelief: ItemTaxReliefOptions,
        accountRole: ItemAccountRoleOptions,
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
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

const valuesOf = (d: ItemDto): Values => ({
  code: d.code,
  name: d.name,
  kind: d.kind ?? '',
  sgkSubject: d.sgkSubject ? 'true' : '',
  gvSubject: d.gvSubject ? 'true' : '',
  dvSubject: d.dvSubject ? 'true' : '',
  isMeal: d.isMeal ? 'true' : '',
  taxRelief: d.taxRelief ?? '',
  accountRole: d.accountRole ?? '',
  isActive: d.isActive ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  kind: str(ctx.body.kind),
  sgkSubject: flag(ctx.body.sgkSubject) ? 'true' : '',
  gvSubject: flag(ctx.body.gvSubject) ? 'true' : '',
  dvSubject: flag(ctx.body.dvSubject) ? 'true' : '',
  isMeal: flag(ctx.body.isMeal) ? 'true' : '',
  taxRelief: str(ctx.body.taxRelief),
  accountRole: str(ctx.body.accountRole),
  isActive: flag(ctx.body.isActive) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    ...(v.kind ? { kind: v.kind } : {}),
    sgkSubject: v.sgkSubject === 'true',
    gvSubject: v.gvSubject === 'true',
    dvSubject: v.dvSubject === 'true',
    isMeal: v.isMeal === 'true',
    ...(v.taxRelief ? { taxRelief: v.taxRelief } : {}),
    ...(v.accountRole ? { accountRole: v.accountRole } : {}),
    isActive: v.isActive === 'true',
  }) as ItemInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  kind: 'earning',
  sgkSubject: 'true',
  gvSubject: 'true',
  dvSubject: 'true',
  isMeal: '',
  isActive: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function loadDefaults(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(LoadDefaultItems, {})
  return respond.redirect(ctx.url(`${PREFIX}.index`))
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateItem, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetItem, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetItem, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateItem, {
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
  const record = await ctx.queries.ask(GetItem, { id: ctx.params.id! })
  return respond.view('payroll::items/delete', {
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
    await ctx.commands.dispatch(DeleteItem, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetItem, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
