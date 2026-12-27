/** İnsan kaynakları · Masraf talebi kaydındaki satır tablosu: form okuma ve ekran değerleri (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, type HttpRequestContext } from '@atlas/sdk'
import { ListExpenseCategories, type ExpenseLineDto, type ExpenseLineInput } from '../../../contracts/index.ts'
import { str } from '../form-errors.ts'

export interface LineValues {
  id: string
  spentOn: string
  categoryId: string
  description: string
  receiptNo: string
  taxAmount: string
  amount: string
}

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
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
const withCurrent = (options: Option[], ...values: string[]): Option[] => [
  ...options,
  ...[...new Set(values)]
    .filter((v) => v && !options.some((o) => o.value === v))
    .map((value) => ({ value, label: __('Listede olmayan kayıt') })),
]
const expenseCategoryOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListExpenseCategories, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )

/** Yeni satırın dolu gelen değerleri */
const blankLine = (): LineValues => ({
  id: '',
  spentOn: localDate(new Date()),
  categoryId: '',
  description: '',
  receiptNo: '',
  taxAmount: '',
  amount: '',
})

/** Formdaki en büyük satır sırası; silinen satırların yeri boş kalır. */
const MAX_INDEX = 5000

/** Alan adları l<sıra>_<alan> biçimindedir. El değmemiş yeni satır kaydedilmez. */
export function readLines(ctx: HttpRequestContext): LineValues[] {
  const count = Math.min(Number(str(ctx.body.lineCount)) || 0, MAX_INDEX)
  const blank = blankLine()
  const untouched = (l: LineValues) =>
    !l.id && (Object.keys(blank) as Array<keyof LineValues>).every((k) => !l[k] || l[k] === blank[k])
  return Array.from({ length: count }, (_v, i) => {
    const at = (name: string) => ctx.body[`l${i}_${name}`]
    return {
      id: str(at('id')),
      spentOn: str(at('spentOn')),
      categoryId: str(at('categoryId')),
      description: str(at('description')),
      receiptNo: str(at('receiptNo')),
      taxAmount: str(at('taxAmount')),
      amount: str(at('amount')),
    }
  }).filter((l) => !untouched(l))
}

/** Form satırlarını komut girdisine çevirir; asıl doğrulama komutun validate adımındadır. */
export const lineInputs = (lines: readonly LineValues[]) =>
  lines.map((l) => ({
    ...(l.id ? { id: l.id } : {}),
    ...(l.spentOn ? { spentOn: l.spentOn } : {}),
    ...(l.categoryId ? { categoryId: l.categoryId } : {}),
    description: l.description,
    receiptNo: l.receiptNo,
    ...(l.taxAmount ? { taxAmount: l.taxAmount } : {}),
    ...(l.amount ? { amount: l.amount } : {}),
  })) as ExpenseLineInput[]

export const lineValues = (lines: readonly ExpenseLineDto[]): LineValues[] =>
  lines.map((l) => ({
    id: l.id,
    spentOn: l.spentOn,
    categoryId: l.categoryId,
    description: l.description,
    receiptNo: l.receiptNo,
    taxAmount: l.taxAmount ?? '',
    amount: l.amount,
  }))

/** Satır tablosunun ekran verisi: düzenlenebilir belgede form satırları, değilse metin hücreleri. */
export async function lineScreen(
  ctx: HttpRequestContext,
  values: LineValues[],
  saved: readonly ExpenseLineDto[],
  editable: boolean
) {
  const [expenseCategoryChoices] = await Promise.all([expenseCategoryOptions(ctx)])
  const blank = blankLine()
  // Boş belge bir satırla açılır; sonrakiler "Satır ekle" düğmesiyle gelir.
  const rows = values.length || !editable ? values : [blank]
  return {
    blank,
    rows: rows.map((l) => ({ ...l, amountText: '' })),
    cells: saved.map((l) => [dmy(l.spentOn), optionLabel(withCurrent(expenseCategoryChoices, l.categoryId), l.categoryId), l.description, l.receiptNo, money(l.taxAmount), money(l.amount)]),
    options: {
      categoryId: withCurrent(expenseCategoryChoices, ...values.map((l) => l.categoryId)),
    },
  }
}
