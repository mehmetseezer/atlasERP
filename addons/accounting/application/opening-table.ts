/**
 * Eski programın mizanından açılış bakiyesi (ADR-0082). Excel'den yapıştırılan ya da CSV olarak yüklenen tablo okunur;
 * toplam satırları ve alt hesabı olan üst hesaplar atlanır. Saf TypeScript: I/O yok.
 */
import type { Money } from '@atlas/kernel'
import { foldTr, parseCsv } from '@atlas/sdk'
import { ZERO, local } from '../domain/ledger.ts'

export interface OpeningRow {
  /** Yapıştırılan tablodaki satır sırası, başlık 1 */
  readonly line: number
  /** Noktalı: "120 01 001" → "120.01.001" */
  readonly code: string
  readonly name: string
  readonly partnerCode: string
  /** Borç eksi alacak */
  readonly balance: Money
}
export type OpeningProblem = 'empty' | 'columns'
export interface OpeningTable {
  readonly rows: readonly OpeningRow[]
  readonly problem?: OpeningProblem
  /** Tutarı okunamayan satırlar */
  readonly unreadable: readonly number[]
}

/** "1.234,56", "1,234.56", "1234.56", "(1.234,56)" → "1234.56"; boş hücre "0", okunamazsa undefined */
export function readNumber(text: string): string | undefined {
  let t = text.replace(/[\s\u00a0]|TL|TRY|₺/gi, '')
  if (!t || t === '-') return '0'
  const negative = /^\(.*\)$/.test(t) || t.startsWith('-') || t.endsWith('-')
  t = t.replace(/^[(-]|[)-]$/g, '')
  if (!/^[\d.,]+$/.test(t)) return undefined
  const mark = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.'
  const other = mark === ',' ? '.' : ','
  const parts = t.split(mark)
  // Tek tür ayırıcı ve ardında üç hane varsa binliktir: "1.234", "1.234.567"
  const grouped = !t.includes(other) && parts.length > 1 && parts.slice(1).every((p) => p.length === 3) && parts[0]!.length <= 3 && parts[0] !== '0'
  const decimal = !grouped && parts.length > 1 ? parts.pop()! : ''
  const whole = parts.join('').replaceAll(other, '')
  if (!/^\d{1,13}$/.test(whole || '0') || !/^\d{0,6}$/.test(decimal)) return undefined
  const cents = `${decimal}00`.slice(0, 2)
  if (/[1-9]/.test(decimal.slice(2))) return undefined
  return `${negative && /[1-9]/.test(whole + cents) ? '-' : ''}${whole.replace(/^0+(?=\d)/, '') || '0'}.${cents}`
}

const HEADERS = {
  code: /^(hesap )?(kodu|kod|no|numarasi)$|^hesap$/,
  name: /^(hesap )?(adi|ismi|aciklama(si)?)$/,
  partner: /^cari( hesap)?( kodu| kod)?$/,
  balanceDebit: /^(borc bakiye(si)?|bakiye borc|bakiye \(?b\)?)$/,
  balanceCredit: /^(alacak bakiye(si)?|bakiye alacak|bakiye \(?a\)?)$/,
  debit: /^(toplam )?borc( toplami?| tutari?)?$/,
  credit: /^(toplam )?alacak( toplami?| tutari?)?$/,
  balance: /^bakiye$/,
}
type Column = keyof typeof HEADERS

const head = (cell: string) => foldTr(cell).normalize('NFD').replace(/\p{M}/gu, '').replace(/[._/-]+/g, ' ').replace(/\s+/g, ' ').trim()
const normalCode = (cell: string) => cell.trim().replace(/[\s./-]+/g, '.').replace(/\.$/, '')
const CODE = /^\d{1,3}(?:\.\w{1,12}){0,6}$/

export function readOpeningTable(text: string): OpeningTable {
  // Ayırıcı ilk satırdan seçilir; başında tek hücrelik başlık satırları varsa atlanır.
  const lines = text.trim().split(/\r?\n/)
  const skipped = Math.max(0, lines.findIndex((l) => /[;\t]/.test(l) || l.split(',').length > 2))
  const table = text.trim() ? parseCsv(lines.slice(skipped).join('\n')) : []
  const columns = new Map<Column, number>()
  let start = -1
  // Başlığın üstünde firma adı ve tarih satırları olabilir.
  for (const [i, cells] of table.slice(0, 15).entries()) {
    columns.clear()
    for (const [c, cell] of cells.entries())
      for (const key of Object.keys(HEADERS) as Column[]) if (!columns.has(key) && HEADERS[key].test(head(cell))) { columns.set(key, c); break }
    if (columns.has('code') && (columns.has('balance') || (columns.has('balanceDebit') && columns.has('balanceCredit')) || (columns.has('debit') && columns.has('credit')))) {
      start = i + 1
      break
    }
  }
  if (!table.length) return { rows: [], problem: 'empty', unreadable: [] }
  if (start < 0) return { rows: [], problem: 'columns', unreadable: [] }
  // Bakiye sütunu varsa o geçerlidir; yoksa borç ve alacak toplamlarının farkı bakiyedir.
  const pair: readonly [Column, Column] = columns.has('balanceDebit') && columns.has('balanceCredit') ? ['balanceDebit', 'balanceCredit'] : ['debit', 'credit']
  const single = !columns.has('balanceDebit') && columns.has('balance')
  const unreadable: number[] = []
  const all: OpeningRow[] = []
  for (const [i, cells] of table.slice(start).entries()) {
    const line = skipped + start + i + 1
    const cell = (key: Column) => (columns.has(key) ? (cells[columns.get(key)!] ?? '').trim() : '')
    const code = normalCode(cell('code'))
    if (!CODE.test(code)) continue
    const amounts = single ? [readNumber(cell('balance')), '0'] : pair.map((key) => readNumber(cell(key)))
    if (amounts.includes(undefined)) {
      unreadable.push(line)
      continue
    }
    all.push({ line, code, name: cell('name'), partnerCode: cell('partner'), balance: local(amounts[0]!).subtract(local(amounts[1]!)) })
  }
  const parents = new Set<string>()
  for (const { code } of all) {
    for (let at = code.lastIndexOf('.'); at > 0; at = code.lastIndexOf('.', at - 1)) parents.add(code.slice(0, at))
    // Sınıf ve grup satırları: 1, 10
    const root = code.split('.')[0]!
    for (let n = 1; n < root.length; n++) parents.add(root.slice(0, n))
  }
  return { rows: all.filter((r) => !parents.has(r.code) && !r.balance.isZero()), unreadable }
}

export const totalsOf = (balances: Iterable<Money>) => {
  let [debit, credit] = [ZERO, ZERO]
  for (const b of balances) if (b.isNegative()) credit = credit.add(b.negate()); else debit = debit.add(b)
  return { debit, credit }
}
