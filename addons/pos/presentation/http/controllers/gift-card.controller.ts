/** Perakende satış · Hediye çekleri: liste ve kayıt ekranı (üreten: atlas make:entity). */
import { __, translated } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetGiftCard,
  PageGiftCards,
  UpdateGiftCard,
  type GiftCardDto,
  type GiftCardInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { dmy, money } from '../format.ts'

const PREFIX = 'gift-cards'

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'code', label: 'Kod' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageGiftCards, { grid })
  return respond.view('pos::gift-cards/index', {
    ...pageGrid(grid, page, FIELDS, (d) => ({ id: d.id, active: d.active, cells: [d.code, money(d.amount), money(d.balance), dmy(d.issuedOn), dmy(d.validTo) || __('Süresiz')] })),
    links: { show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  validTo: string
  active: string
}

async function form(ctx: HttpRequestContext, record: GiftCardDto, values: Values, extra: { failure?: FormFailure; saved?: string }, status?: number): Promise<HttpResponse> {
  const [editable, canReceipt] = await Promise.all([ctx.can('pos.gift-card.update'), ctx.can('pos.receipt.read')])
  return respond.view(
    'pos::gift-cards/form',
    {
      record,
      values,
      editable,
      facts: [
        { label: __('Kod'), value: record.code },
        { label: __('Tutar (TL)'), value: money(record.amount) },
        { label: __('Kalan (TL)'), value: money(record.balance) },
        { label: __('Satış tarihi'), value: dmy(record.issuedOn) },
      ],
      ...extra,
      links: { index: ctx.url(`${PREFIX}.index`), action: ctx.url(`${PREFIX}.update`, { id: record.id }), receipt: canReceipt && record.receiptId ? ctx.url('receipts.show', { id: record.receiptId }) : '' },
    },
    status
  )
}

const valuesOf = (d: GiftCardDto): Values => ({ validTo: d.validTo ?? '', active: d.active ? 'true' : '' })
const read = (ctx: HttpRequestContext): Values => ({ validTo: str(ctx.body.validTo), active: flag(ctx.body.active) ? 'true' : '' })
const inputOf = (v: Values): GiftCardInput => ({ ...(v.validTo ? { validTo: v.validTo } : {}), active: v.active === 'true' })

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetGiftCard, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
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
