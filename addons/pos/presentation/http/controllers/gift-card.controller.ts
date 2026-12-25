/** Perakende satış · Hediye çekleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateGiftCard,
  DeleteGiftCard,
  GetGiftCard,
  PageGiftCards,
  UpdateGiftCard,
  type GiftCardDto,
  type GiftCardInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'gift-cards'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('pos.gift-card.create'), ctx.can('pos.gift-card.update'), ctx.can('pos.gift-card.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })

/** Hızlı süzgecin alanları */
const FIELDS = [
  { value: 'code', label: 'Kod' },
  { value: 'receiptId', label: 'Satış fişi' },
]

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate]] = await Promise.all([
    can(ctx),
  ])
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageGiftCards, { grid })
  return respond.view('pos::gift-cards/index', {
    canCreate,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [d.code, money(d.amount), money(d.balance), dmy(d.issuedOn), dmy(d.validTo), d.receiptId],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  validTo: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: GiftCardDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  return respond.view(
    'pos::gift-cards/form',
    {
      record: record ?? null,
      title: record ? record.receiptId : 'Yeni hediye çeki',
      number: record ? record.code : '',
      values,
      editable: record ? canUpdate : canCreate,
      system: record ? { amount: money(record.amount), balance: money(record.balance), issuedOn: dmy(record.issuedOn), receiptId: record.receiptId } : {},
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

const valuesOf = (d: GiftCardDto): Values => ({
  code: d.code,
  validTo: d.validTo ?? '',
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  validTo: str(ctx.body.validTo),
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    ...(v.validTo ? { validTo: v.validTo } : {}),
    active: v.active === 'true',
  }) as GiftCardInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateGiftCard, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetGiftCard, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetGiftCard, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateGiftCard, {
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
  const record = await ctx.queries.ask(GetGiftCard, { id: ctx.params.id! })
  return respond.view('pos::gift-cards/delete', {
    record,
    title: record.receiptId,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteGiftCard, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetGiftCard, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
