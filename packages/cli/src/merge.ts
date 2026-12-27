/**
 * Üretilmiş dosyayı yeni tanıma taşır. Üç metin karşılaştırılır: eski tanımın ürettiği (base), diskteki
 * (ours, elle eklenen iş kuralları burada) ve yeni tanımın ürettiği (theirs). Yalnızca builder'ın
 * değiştirdiği satırlar değişir; aynı satır elle de değişmişse çakışma olarak bildirilir.
 */
import { markSource } from './i18n/mark.ts'
import { PlanError } from './errors.ts'

export interface Merged {
  readonly text: string
  /** Çakışan yerler: elle yazılmış ve builder'ın yazacağı satırlar */
  readonly conflicts: ReadonlyArray<{ readonly ours: string; readonly theirs: string }>
}

/** a'nın her satırı için b'deki eşi (en uzun ortak alt dizi); yoksa -1. */
function matches(a: readonly string[], b: readonly string[]): Int32Array {
  const out = new Int32Array(a.length).fill(-1)
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) out[start] = start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) out[--endA] = --endB
  const width = endB - start + 1
  const table = new Uint32Array((endA - start + 1) * width)
  for (let i = endA - start - 1; i >= 0; i--)
    for (let j = endB - start - 1; j >= 0; j--)
      table[i * width + j] =
        a[start + i] === b[start + j]
          ? table[(i + 1) * width + j + 1]! + 1
          : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!)
  for (let i = 0, j = 0; i < endA - start && j < endB - start;) {
    if (a[start + i] === b[start + j]) out[start + i++] = start + j++
    else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) i++
    else j++
  }
  return out
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((l, i) => l === b[i])

export function merge3(base: string, ours: string, theirs: string): Merged {
  // Windows'ta git satır sonlarını CRLF'e çevirebilir; dosyanın kendi satır sonu korunur.
  const crlf = ours.includes('\r\n')
  const [b, o, t] = [base, ours, theirs].map((s) => s.replace(/\r\n/g, '\n').split('\n')) as [
    string[],
    string[],
    string[],
  ]
  const inOurs = matches(b, o)
  const inTheirs = matches(b, t)
  const out: string[] = []
  const conflicts: Array<{ ours: string; theirs: string }> = []
  let [bi, oi, ti] = [0, 0, 0]
  const flush = (bEnd: number, oEnd: number, tEnd: number) => {
    const [bs, os, ts] = [b.slice(bi, bEnd), o.slice(oi, oEnd), t.slice(ti, tEnd)]
    if (same(os, bs)) out.push(...ts)
    else if (same(ts, bs) || same(os, ts)) out.push(...os)
    // İki taraf da aynı yere yalnızca ekleme yapmış: ikisi de kalır.
    else if (!bs.length) out.push(...os, ...ts)
    else {
      conflicts.push({ ours: os.join('\n'), theirs: ts.join('\n') })
      out.push('<<<<<<< elle yazılmış', ...os, '=======', ...ts, '>>>>>>> builder')
    }
  }
  for (let i = 0; i < b.length; i++) {
    if (inOurs[i]! < 0 || inTheirs[i]! < 0) continue
    flush(i, inOurs[i]!, inTheirs[i]!)
    out.push(b[i]!)
    bi = i + 1
    oi = inOurs[i]! + 1
    ti = inTheirs[i]! + 1
  }
  flush(b.length, o.length, t.length)
  return { text: out.join(crlf ? '\r\n' : '\n'), conflicts }
}

const markedLine = (line: string): string => {
  const [open, close] = ['async () => {\n', '\n}']
  const { text } = markSource(open + line + close, { path: 'block.ts' })
  return text.slice(text.indexOf(open) + open.length, -close.length)
}

/**
 * Kayıt dosyasındaki (index.ts, routes.ts, navigation.ts...) üretilmiş bloğu yenisiyle değiştirir.
 * Blok olduğu gibi duruyorsa bütünüyle, araya satır girmişse satır satır taşınır. `insert`: eskide hiç
 * satır yoksa yeni blok bununla eklenir (`// atlas:` işaretçisi).
 */
export function replaceBlock(
  text: string,
  before: readonly string[],
  after: readonly string[],
  insert: (text: string) => string
): string {
  if (same(before, after)) return text
  if (!before.length) return insert(text)
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(eol)
  const trimmed = lines.map((l) => l.trim())
  const wanted = before.map((l) => l.trim())
  const at = trimmed.findIndex((_l, i) => wanted.every((w, j) => trimmed[i + j] === w))
  // Dosyadaki blok çeviriye bağlanmıştır (ADR-0064): şablonun yazdığı düz metin `__('…')` olmuştur.
  if (at < 0 && !wanted.every((w) => trimmed.includes(w))) {
    const spoken = before.map(markedLine)
    if (!same(spoken, before)) return replaceBlock(text, spoken, after.map(markedLine), insert)
  }
  if (at >= 0) {
    const indent = lines[at]!.slice(0, lines[at]!.length - lines[at]!.trimStart().length)
    lines.splice(at, before.length, ...after.map((l) => (l ? indent + l : l)))
    return lines.join(eol)
  }
  const find = (line: string): number => {
    const index = trimmed.indexOf(line.trim())
    if (index < 0 || trimmed.indexOf(line.trim(), index + 1) >= 0)
      throw new PlanError(`üretilmiş satır bulunamadı ya da elle değiştirilmiş: ${line.trim()}`)
    return index
  }
  const pairs = matches(before, after)
  const kept = new Map<number, number>()
  pairs.forEach((j, i) => {
    if (j >= 0) kept.set(j, i)
  })
  const splice = (index: number, remove: number, line?: string) => {
    const near = lines[Math.min(index, lines.length - 1)] ?? ''
    const indent = near.slice(0, near.length - near.trimStart().length)
    const added = line === undefined ? [] : [indent + line]
    lines.splice(index, remove, ...added)
    trimmed.splice(index, remove, ...added.map((l) => l.trim()))
  }
  // Değişen satır yerinde yenilenir; yeni satır, bloktaki bir öncekinin arkasına girer.
  let i = 0
  let last = -1
  for (let j = 0; j < after.length; j++) {
    const old = kept.get(j)
    if (old !== undefined) {
      for (; i < old; i++) {
        const gone = find(before[i]!)
        splice(gone, 1)
        if (gone <= last) last--
      }
      last = find(before[old]!)
      i = old + 1
    } else if (i < before.length && pairs[i]! < 0) {
      last = find(before[i++]!)
      splice(last, 1, after[j]!)
    } else {
      last = last >= 0 ? last + 1 : find(before[0]!)
      splice(last, 0, after[j]!)
    }
  }
  for (; i < before.length; i++) splice(find(before[i]!), 1)
  return lines.join(eol)
}

export interface DiffLine {
  /** ' ' aynı, '+' eklenen, '-' silinen, '…' atlanan aynı satırlar */
  readonly mark: ' ' | '+' | '-' | '…'
  readonly text: string
}

/** Önizleme için satır farkı; değişikliğin çevresindeki `context` satır gösterilir. */
export function diffLines(before: string, after: string, context = 3): DiffLine[] {
  const split = (s: string) => (s ? s.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : [])
  const [a, b] = [split(before), split(after)]
  const pairs = matches(a, b)
  const all: DiffLine[] = []
  let j = 0
  a.forEach((text, i) => {
    if (pairs[i]! < 0) return void all.push({ mark: '-', text })
    while (j < pairs[i]!) all.push({ mark: '+', text: b[j++]! })
    all.push({ mark: ' ', text })
    j++
  })
  while (j < b.length) all.push({ mark: '+', text: b[j++]! })
  const near = all.map(() => false)
  all.forEach((l, i) => {
    if (l.mark !== ' ') for (let k = i - context; k <= i + context; k++) if (all[k]) near[k] = true
  })
  const out: DiffLine[] = []
  for (let i = 0; i < all.length; i++) {
    if (near[i]) out.push(all[i]!)
    else if (out.at(-1)?.mark !== '…') out.push({ mark: '…', text: '' })
  }
  return out
}
