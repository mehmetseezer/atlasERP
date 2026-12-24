/** Küçük XML yazıcı: öğe sırası çağıranındır, metin ve öznitelikler kaçışlanır. */
export type XmlNode = { readonly name: string; readonly attrs: Readonly<Record<string, string>>; readonly children: XmlContent }
export type XmlContent = string | ReadonlyArray<XmlNode | undefined>

export const el = (name: string, content: XmlContent, attrs: Readonly<Record<string, string>> = {}): XmlNode => ({
  name,
  attrs,
  children: content,
})
/** Değer boşsa öğe yazılmaz */
export const opt = (name: string, value: string, attrs?: Readonly<Record<string, string>>): XmlNode | undefined =>
  value ? el(name, value, attrs) : undefined

/** XML 1.0'da yasak denetim karakterleri atılır; yapıştırılan metinlerde bulunabilir. */
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').toWellFormed()
const escape = (s: string) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeAttr = (s: string) => escape(s).replace(/"/g, '&quot;')

function render(node: XmlNode, depth: number): string {
  const pad = '  '.repeat(depth)
  const attrs = Object.entries(node.attrs)
    .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
    .join('')
  if (typeof node.children === 'string') return `${pad}<${node.name}${attrs}>${escape(node.children)}</${node.name}>`
  const inner = node.children.filter((c) => c !== undefined).map((c) => render(c, depth + 1))
  return `${pad}<${node.name}${attrs}>\n${inner.join('\n')}\n${pad}</${node.name}>`
}

export const toXml = (root: XmlNode) => `<?xml version="1.0" encoding="UTF-8"?>\n${render(root, 0)}\n`
