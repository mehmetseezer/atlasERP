// i18n:off — banka dosyasının öğe ve sütun adları
/**
 * Banka ekstresi okuyucuları (Modül Kitapçığı finance, "Banka ekstresi"): CSV, MT940 ve CAMT.053 aynı
 * modele çevrilir. Tutarlar ondalık metindir.
 */
import { DomainError, Money, normalizeIban } from '@atlas/kernel'
import { foldTr, parseCsv } from '@atlas/sdk'

export type StatementFormat = 'csv' | 'mt940' | 'camt053'

export interface ParsedLine {
  readonly date: string
  readonly valueDate: string
  /** İşaretli tutar: hesaba giriş pozitif, çıkış negatif */
  readonly amount: string
  readonly description: string
  readonly iban: string
  readonly name: string
  readonly reference: string
}

export interface ParsedStatement {
  readonly format: StatementFormat
  /** Dosyada yazmıyorsa boş */
  readonly iban: string
  readonly currency: string
  /** Dosyada bakiye yoksa boş */
  readonly opening: string
  readonly closing: string
  readonly lines: readonly ParsedLine[]
}

const IBAN = /\bTR\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()
/** Karşı hesap ayrı alanda gelmezse açıklamadaki IBAN kullanılır. */
const ibanIn = (text: string) => normalizeIban(IBAN.exec(text)?.[0] ?? '')
const isDay = (iso: string) => {
  const at = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === iso
}

export function parseStatement(text: string): ParsedStatement {
  const head = text.trimStart()
  const parsed = head.startsWith('<') ? parseCamt053(head) : /^:20:/m.test(head) ? parseMt940(head) : parseCsvStatement(head)
  if (!parsed.lines.length) throw new DomainError('Dosyada hesap hareketi bulunamadı.')
  if (parsed.opening && parsed.closing) {
    const money = (value: string) => Money.parse(value, parsed.currency || 'TRY')
    const expected = parsed.lines.reduce((sum, l) => sum.add(money(l.amount)), money(parsed.opening))
    if (expected.compare(money(parsed.closing)) !== 0)
      throw new DomainError(
        `Ekstre tutmuyor: açılış bakiyesi ve hareketlerin toplamı ${expected.toDecimalString()}, kapanış bakiyesi ${parsed.closing}. Dosya eksik olabilir.`
      )
  }
  return parsed
}

// --- MT940 --------------------------------------------------------------------------------------

/** "260115" → "2026-01-15" */
const swiftDay = (d: string) => `20${d.slice(0, 2)}-${d.slice(2, 4)}-${d.slice(4, 6)}`
const swiftAmount = (text: string) => {
  const [whole = '0', fraction = ''] = text.split(',')
  return `${whole.replace(/^0+(?=\d)/, '') || '0'}.${fraction.padEnd(2, '0')}`
}
const signed = (amount: string, out: boolean) => (out && Number(amount) !== 0 ? `-${amount}` : amount)

/** :86: alanı: "?20açıklama?31IBAN?32ad" biçimliyse parçalanır, değilse düz açıklamadır. */
function swiftDetails(text: string): Pick<ParsedLine, 'description' | 'iban' | 'name'> {
  const joined = text.replace(/\r?\n/g, '')
  if (!/\?\d{2}/.test(joined)) {
    const description = tidy(text)
    return { description, iban: ibanIn(description), name: '' }
  }
  const parts = [...joined.matchAll(/\?(\d{2})([^?]*)/g)].map((m) => [Number(m[1]), m[2]!] as const)
  const pick = (from: number, to: number) => tidy(parts.filter(([n]) => n >= from && n <= to).map(([, v]) => v).join(''))
  const description = pick(20, 29) || pick(0, 0)
  return { description, iban: normalizeIban(pick(31, 31)) || ibanIn(description), name: pick(32, 33) }
}

export function parseMt940(text: string): ParsedStatement {
  const fields: Array<{ tag: string; value: string }> = []
  for (const raw of text.split(/\r?\n/)) {
    const tag = /^:(\d{2}[A-Z]?):(.*)$/.exec(raw)
    if (tag) fields.push({ tag: tag[1]!, value: tag[2]! })
    else if (fields.length && !/^(-\}?|\{.*|\s*)$/.test(raw)) fields.at(-1)!.value += `\n${raw}`
  }
  let account = ''
  let currency = ''
  let opening = ''
  let closing = ''
  const lines: ParsedLine[] = []
  fields.forEach(({ tag, value }, i) => {
    if (tag === '25') {
      const found = value.trim()
      if (account && found !== account) throw new DomainError('Dosyada birden çok hesabın ekstresi var; her hesabı ayrı yükleyin.')
      account = found
    } else if (/^6[02][FM]$/.test(tag)) {
      const b = /^([CD])\d{6}([A-Z]{3})([\d,]+)/.exec(value.trim())
      if (!b) throw new DomainError(`MT940 bakiye satırı okunamadı: ${value.trim()}`)
      const balance = signed(swiftAmount(b[3]!), b[1] === 'D')
      currency = b[2]!
      if (tag.startsWith('60')) opening ||= balance
      else closing = balance
    } else if (tag === '61') {
      const m = /^(\d{6})(\d{4})?(R?[CD])[A-Z]?(\d[\d,]*)[NFS][A-Z0-9]{3}([^\n]*)/.exec(value)
      if (!m) throw new DomainError(`MT940 hareket satırı okunamadı: ${value.split('\n')[0]}`)
      const valueDate = swiftDay(m[1]!)
      // Muhasebe günü yılsız gelir; yıl dönümünde valörden bir yıl önce ya da sonra olabilir.
      let date = m[2] ? `${valueDate.slice(0, 4)}-${m[2].slice(0, 2)}-${m[2].slice(2)}` : valueDate
      const gap = Number(date.slice(5, 7)) - Number(valueDate.slice(5, 7))
      if (Math.abs(gap) > 6) date = `${Number(valueDate.slice(0, 4)) + (gap > 0 ? -1 : 1)}${date.slice(4)}`
      if (!isDay(date) || !isDay(valueDate)) throw new DomainError(`MT940 hareket tarihi geçersiz: ${value.split('\n')[0]}`)
      const next = fields[i + 1]
      const details = next?.tag === '86' ? swiftDetails(next.value) : { description: tidy(value.split('\n').slice(1).join(' ')), iban: '', name: '' }
      const reference = m[5]!.split('//').find((r) => r.trim() && r.trim() !== 'NONREF')?.trim() ?? ''
      // RC: iade edilen alacak (çıkış), RD: iade edilen borç (giriş)
      lines.push({ date, valueDate, amount: signed(swiftAmount(m[4]!), m[3] === 'D' || m[3] === 'RC'), reference, ...details })
    }
  })
  return { format: 'mt940', iban: ibanIn(account), currency, opening, closing, lines }
}

// --- CAMT.053 -----------------------------------------------------------------------------------

interface Node {
  readonly name: string
  readonly attributes: string
  readonly children: Node[]
  text: string
}
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescape = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec: string, hex: string, name: string) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : NaN
    return name ? (ENTITIES[name] ?? all) : code <= 0x10ffff ? String.fromCodePoint(code) : all
  })

/** Ekstre için yeterli XML ağacı: ad alanı öneki atılır, varlık bildirimi (DTD) kabul edilmez. */
function parseXml(text: string): Node {
  if (/<!DOCTYPE/i.test(text)) throw new DomainError('XML dosyası DTD içeremez.')
  const root: Node = { name: '', attributes: '', children: [], text: '' }
  const stack = [root]
  for (const m of text.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)(?:[\w.-]+:)?([\w.-]+)([^>]*?)(\/?)>|([^<]+)/g)) {
    const top = stack.at(-1)!
    if (m[1] !== undefined) top.text += m[1]
    else if (m[6] !== undefined) top.text += unescape(m[6])
    else if (m[3] && m[2]) {
      if (stack.length < 2 || top.name !== m[3]) throw new DomainError('XML dosyası bozuk.')
      stack.pop()
    } else if (m[3]) {
      const node: Node = { name: m[3], attributes: m[4]!, children: [], text: '' }
      top.children.push(node)
      if (!m[5]) stack.push(node)
    }
  }
  if (stack.length !== 1) throw new DomainError('XML dosyası bozuk.')
  return root
}
const all = (node: Node | undefined, ...path: string[]): Node[] =>
  path.reduce<Node[]>((nodes, name) => nodes.flatMap((n) => n.children.filter((c) => c.name === name)), node ? [node] : [])
const value = (node: Node | undefined, ...path: string[]) => tidy(all(node, ...path)[0]?.text ?? '')

export function parseCamt053(text: string): ParsedStatement {
  const statements = all(parseXml(text), 'Document', 'BkToCstmrStmt', 'Stmt')
  if (!statements.length) throw new DomainError('XML dosyası CAMT.053 hesap ekstresi değil.')
  const ibans = new Set(statements.map((s) => normalizeIban(value(s, 'Acct', 'Id', 'IBAN'))))
  if (ibans.size > 1) throw new DomainError('Dosyada birden çok hesabın ekstresi var; her hesabı ayrı yükleyin.')
  const amountOf = (n: Node) => {
    const raw = value(n, 'Amt')
    if (!/^\d+(\.\d+)?$/.test(raw)) throw new DomainError(`CAMT.053 tutarı okunamadı: ${raw || 'boş'}`)
    const [whole, fraction = ''] = raw.split('.')
    return signed(`${whole}.${fraction.replace(/0+$/, '').padEnd(2, '0')}`, value(n, 'CdtDbtInd') === 'DBIT')
  }
  const day = (n: Node, field: string) => (value(n, field, 'Dt') || value(n, field, 'DtTm')).slice(0, 10)
  const balance = (s: Node | undefined, code: string) => {
    const found = all(s, 'Bal').find((b) => value(b, 'Tp', 'CdOrPrtry', 'Cd') === code)
    return found ? amountOf(found) : ''
  }
  const lines = statements.flatMap((s) =>
    all(s, 'Ntry').map((n): ParsedLine => {
      const tx = all(n, 'NtryDtls', 'TxDtls')
      // Toplu kayıtta (birden çok işlem) karşı taraf tek değildir.
      const only = tx.length === 1 ? tx[0] : undefined
      const amount = amountOf(n)
      const other = amount.startsWith('-') ? 'Cdtr' : 'Dbtr'
      const remittance = tidy(tx.flatMap((t) => all(t, 'RmtInf', 'Ustrd')).map((u) => u.text).join(' '))
      const extra = value(n, 'AddtlNtryInf')
      const description = remittance || extra
      const date = day(n, 'BookgDt') || day(n, 'ValDt')
      if (!isDay(date)) throw new DomainError('CAMT.053 hareket tarihi okunamadı.')
      const end = value(only, 'Refs', 'EndToEndId')
      return {
        date,
        valueDate: day(n, 'ValDt') || date,
        amount,
        description,
        iban: normalizeIban(value(only, 'RltdPties', `${other}Acct`, 'Id', 'IBAN')) || ibanIn(description),
        name: value(only, 'RltdPties', other, 'Nm') || value(only, 'RltdPties', other, 'Pty', 'Nm'),
        reference: (end && end !== 'NOTPROVIDED' ? end : '') || value(n, 'AcctSvcrRef') || value(n, 'NtryRef'),
      }
    })
  )
  const currency = value(statements[0], 'Acct', 'Ccy') || (/Ccy="([A-Z]{3})"/.exec(text)?.[1] ?? '')
  return { format: 'camt053', iban: [...ibans][0] ?? '', currency, opening: balance(statements[0], 'OPBD'), closing: balance(statements.at(-1), 'CLBD'), lines }
}

// --- CSV ----------------------------------------------------------------------------------------

/** Bankaların kullandığı sütun adları (küçük harf, noktalama yok) */
const COLUMNS: Record<string, readonly string[]> = {
  date: ['tarih', 'islem tarihi', 'tarih saat', 'tarih/saat', 'hareket tarihi', 'muhasebe tarihi', 'date'],
  valueDate: ['valor', 'valor tarihi', 'value date'],
  amount: ['tutar', 'islem tutari', 'hareket tutari', 'tutar (tl)', 'amount'],
  out: ['borc', 'borc tutari', 'cikis', 'cikan', 'debit'],
  in: ['alacak', 'alacak tutari', 'giris', 'giren', 'credit'],
  balance: ['bakiye', 'kalan bakiye', 'islem sonrasi bakiye', 'balance'],
  description: ['aciklama', 'islem aciklamasi', 'description'],
  reference: ['referans', 'referans no', 'dekont', 'dekont no', 'fis no', 'islem no', 'reference'],
  iban: ['karsi iban', 'karsi hesap', 'karsi hesap iban', 'gonderen/alici iban', 'iban'],
  name: ['karsi taraf', 'karsi hesap adi', 'karsi unvan', 'gonderen/alici', 'unvan', 'name'],
}
const plain = (text: string) =>
  tidy(foldTr(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.:*]/g, ''))

/** "1.234,56", "1,234.56", "-12,5 TL", "(100)" → "1234.56"...; okunamazsa undefined */
export function parseBankAmount(text: string): string | undefined {
  let v = text.replace(/[\s\u00a0']/g, '').replace(/(TL|TRY|USD|EUR|GBP|₺)/gi, '').replace('−', '-')
  const negative = /^\(.*\)$/.test(v) || v.startsWith('-') || v.endsWith('-')
  v = v.replace(/[()+-]/g, '')
  if (!/^\d[\d.,]*$/.test(v)) return undefined
  // Son ayırıcıdan sonra 1 ya da 2 hane varsa ondalıktır; "1.250" binliktir.
  const m = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(v)!
  if (!/^\d+$|^\d{1,3}([.,]\d{3})+$/.test(m[1]!)) return undefined
  const whole = m[1]!.replace(/[.,]/g, '').replace(/^0+(?=\d)/, '')
  return signed(`${whole}.${(m[2] ?? '').padEnd(2, '0')}`, negative)
}

function parseBankDay(text: string): string | undefined {
  const t = text.trim()
  const tr = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(t)
  const iso = tr ? `${tr[3]}-${tr[2]!.padStart(2, '0')}-${tr[1]!.padStart(2, '0')}` : (/^\d{4}-\d{2}-\d{2}/.exec(t)?.[0] ?? '')
  return iso && isDay(iso) ? iso : undefined
}

function headerOf(cells: readonly string[]): Map<string, number> | undefined {
  const names = cells.map(plain)
  const found = new Map<string, number>()
  for (const [key, aliases] of Object.entries(COLUMNS)) {
    const at = names.findIndex((n) => aliases.includes(n))
    if (at >= 0) found.set(key, at)
  }
  return found.has('date') && (found.has('amount') || (found.has('in') && found.has('out'))) ? found : undefined
}

export function parseCsvStatement(text: string): ParsedStatement {
  // Başlıktan önce hesap bilgisi satırları olabilir; ayırıcı başlık satırından seçilir.
  const rows = text.split(/\r?\n/)
  const at = rows.slice(0, 40).findIndex((row) => headerOf(parseCsv(row)[0] ?? []))
  if (at < 0) throw new DomainError('CSV başlığı tanınmadı. "Tarih" ile "Tutar" ya da "Borç" ve "Alacak" sütunları olmalı.')
  const preamble = rows.slice(0, at).join('\n')
  const [head, ...body] = parseCsv(rows.slice(at).join('\n'))
  const columns = headerOf(head!)!
  const cell = (row: readonly string[], key: string) => tidy(row[columns.get(key) ?? -1] ?? '')
  const found: Array<ParsedLine & { balance: string }> = []
  body.forEach((row, i) => {
    const date = parseBankDay(cell(row, 'date'))
    // Alttaki toplam ve dipnot satırlarında tarih yoktur.
    if (!date) {
      if (cell(row, 'date') && (cell(row, 'amount') || cell(row, 'in') || cell(row, 'out')))
        throw new DomainError(`${at + i + 2}. satırın tarihi okunamadı: ${cell(row, 'date')}`)
      return
    }
    const read = (key: string) => {
      const raw = cell(row, key)
      if (!raw) return undefined
      const amount = parseBankAmount(raw)
      if (amount === undefined) throw new DomainError(`${at + i + 2}. satırın tutarı okunamadı: ${raw}`)
      return amount
    }
    const used = (v: string | undefined) => (v && Number(v) !== 0 ? v.replace('-', '') : undefined)
    const [out, into] = [used(read('out')), used(read('in'))]
    const amount = columns.has('amount') ? read('amount') : out ? `-${out}` : into
    if (!amount || Number(amount) === 0) return
    const description = cell(row, 'description')
    found.push({
      date,
      valueDate: parseBankDay(cell(row, 'valueDate')) ?? date,
      amount,
      description,
      iban: normalizeIban(cell(row, 'iban')) || ibanIn(description),
      name: cell(row, 'name'),
      reference: cell(row, 'reference'),
      balance: read('balance') ?? '',
    })
  })
  // Bankalar en yeni hareketi üste yazabilir.
  if (found.length > 1 && found[0]!.date > found.at(-1)!.date) found.reverse()
  const balances = csvBalances(found)
  return { format: 'csv', iban: ibanIn(preamble), currency: '', ...balances, lines: found.map(({ balance: _balance, ...line }) => line) }
}

/** Bakiye sütunu her satırda yürüyen bakiyeyle tutuyorsa açılış ve kapanış; tutmuyorsa bakiye bilinmiyor sayılır. */
function csvBalances(lines: ReadonlyArray<ParsedLine & { balance: string }>): { opening: string; closing: string } {
  const none = { opening: '', closing: '' }
  if (!lines.length || lines.some((l) => !l.balance)) return none
  const money = (v: string) => Money.parse(v, 'TRY')
  const walk = (list: typeof lines) => {
    const opening = money(list[0]!.balance).subtract(money(list[0]!.amount))
    let running = opening
    for (const l of list) {
      running = running.add(money(l.amount))
      if (running.compare(money(l.balance)) !== 0) return undefined
    }
    return { opening: opening.toDecimalString(), closing: running.toDecimalString() }
  }
  // Tek günlük dosyada sıra tarihten anlaşılmaz; bakiye hangi yönde tutuyorsa o sıradır.
  return walk(lines) ?? walk([...lines].reverse()) ?? none
}
