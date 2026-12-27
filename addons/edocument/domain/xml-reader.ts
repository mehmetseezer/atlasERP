/**
 * Küçük XML okuyucu: gelen UBL-TR belgesi için. Saf TypeScript: I/O yok.
 *
 * Belge dışarıdan geldiği için DOCTYPE ve özel varlık tanımı reddedilir, derinlik ve boyut sınırlıdır. Ad alanı öneki
 * atılır; UBL'de aynı yerel ad iki ad alanında yan yana kullanılmaz.
 */
import { __ } from '@atlas/kernel'
export interface XmlElement {
  /** Öneksiz ad */
  readonly name: string
  readonly attrs: Readonly<Record<string, string>>
  readonly children: readonly XmlElement[]
  /** Alt öğesi olmayan öğenin metni; kırpılmış */
  readonly text: string
}

export class XmlReadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = __('XmlReadError')
  }
}

const MAX_LENGTH = 20_000_000
const MAX_DEPTH = 64
const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

const decode = (text: string): string =>
  text.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[A-Za-z]+);/g, (whole, ref: string) => {
    if (ref[0] !== '#') {
      const known = ENTITIES[ref]
      if (known === undefined) throw new XmlReadError(__('Tanımsız varlık: {whole}', { whole }))
      return known
    }
    const code = ref[1] === 'x' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1))
    if (code === 0 || code > 0x10ffff) throw new XmlReadError(__('Geçersiz karakter: {whole}', { whole }))
    return String.fromCodePoint(code)
  })
const local = (name: string) => name.slice(name.indexOf(':') + 1)

interface Open {
  raw: string
  attrs: Record<string, string>
  children: XmlElement[]
  text: string[]
}

export function readXml(source: string): XmlElement {
  if (source.length > MAX_LENGTH) throw new XmlReadError(__('Belge çok büyük.'))
  const stack: Open[] = []
  let root: XmlElement | undefined
  const close = (o: Open) => {
    const e: XmlElement = { name: local(o.raw), attrs: o.attrs, children: o.children, text: o.children.length ? '' : o.text.join('').trim() }
    const parent = stack.at(-1)
    if (parent) parent.children.push(e)
    else if (root) throw new XmlReadError(__('Birden çok kök öğe var.'))
    else root = e
  }
  /** `<` ile başlayan yapının sonu; bulunamazsa belge yarımdır */
  const until = (mark: string, from: number) => {
    const at = source.indexOf(mark, from)
    if (at < 0) throw new XmlReadError(__('Belge yarım kalmış.'))
    return at
  }

  let at = source.charCodeAt(0) === 0xfeff ? 1 : 0
  while (at < source.length) {
    const next = source.indexOf('<', at)
    const text = source.slice(at, next < 0 ? source.length : next)
    if (text.trim() && !stack.length) throw new XmlReadError(__('Kök öğenin dışında metin var.'))
    if (text) stack.at(-1)?.text.push(decode(text))
    if (next < 0) break
    if (source.startsWith('<!--', next)) at = until('-->', next + 4) + 3
    else if (source.startsWith('<?', next)) at = until('?>', next + 2) + 2
    else if (source.startsWith('<![CDATA[', next)) {
      const end = until(']]>', next + 9)
      stack.at(-1)?.text.push(source.slice(next + 9, end))
      at = end + 3
    } else if (source.startsWith('<!', next)) throw new XmlReadError(__('DOCTYPE içeren belge kabul edilmez.'))
    else if (source.startsWith('</', next)) {
      const end = until('>', next)
      const open = stack.pop()
      if (!open || open.raw !== source.slice(next + 2, end).trim()) throw new XmlReadError(__('Kapanış öğesi uyuşmuyor.'))
      close(open)
      at = end + 1
    } else {
      const tag = /<([^\s/>=<"']+)((?:\s+[^\s=/>"'<]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y
      tag.lastIndex = next
      const m = tag.exec(source)
      if (!m) throw new XmlReadError(__('Bozuk öğe.'))
      const attrs: Record<string, string> = {}
      for (const a of m[2]!.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[local(a[1]!)] = decode(a[2] ?? a[3] ?? '')
      const open: Open = { raw: m[1]!, attrs, children: [], text: [] }
      if (m[3]) close(open)
      else if (stack.push(open) > MAX_DEPTH) throw new XmlReadError(__('Belge çok derin.'))
      at = tag.lastIndex
    }
  }
  if (stack.length || !root) throw new XmlReadError(__('Belge yarım kalmış.'))
  return root
}

export const childrenOf = (e: XmlElement | undefined, name: string): XmlElement[] => e?.children.filter((c) => c.name === name) ?? []
/** "Party/PartyName/Name": ilk eşleşen yol */
export const at = (e: XmlElement | undefined, path: string): XmlElement | undefined =>
  path.split('/').reduce<XmlElement | undefined>((node, name) => node?.children.find((c) => c.name === name), e)
export const textAt = (e: XmlElement | undefined, path: string): string => at(e, path)?.text ?? ''
