/** Ad dönüşümleri: kebab (dosya, rota, izin), camel (alan), Pascal (tür), snake (kolon). */

export const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
export const CAMEL = /^[a-z][a-zA-Z0-9]*$/

const words = (kebab: string) => kebab.split('-')
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)

export const pascal = (kebab: string) => words(kebab).map(cap).join('')
export const camel = (kebab: string) => {
  const p = pascal(kebab)
  return p.charAt(0).toLowerCase() + p.slice(1)
}
/** GetPartner içindeki Partner → partner, SalesOrder → sales-order */
export const kebab = (name: string) => name.replace(/[A-Z]/g, (ch, i: number) => `${i ? '-' : ''}${ch.toLowerCase()}`)
export const snake = (kebab: string) => kebab.replace(/-/g, '_')
/** camelCase alan adından kolon adı: taxNumber → tax_number */
export const column = (camelName: string) => camelName.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

/** İngilizce çoğul (tablo ve rota adı için; Türkçe etiketler ayrıca verilir). */
export function plural(kebab: string): string {
  if (/(s|x|z|ch|sh)$/.test(kebab)) return `${kebab}es`
  if (/[^aeiou]y$/.test(kebab)) return `${kebab.slice(0, -1)}ies`
  return `${kebab}s`
}

/** Türkçe etiketi cümle içinde küçük harfle başlatır: "Depo" → "depo"; kısaltmaya dokunmaz: "DÖF", "AQL tablosu" */
export const lowerFirst = (s: string) => (/^\p{Lu}{2}/u.test(s) ? s : s.charAt(0).toLocaleLowerCase('tr-TR') + s.slice(1))
export const upperFirst = (s: string) => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1)

/** TS ve Edge ifadeleri için tek tırnaklı dize. */
export const q = (s: string) =>
  `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n').replace(/[\u2028\u2029]/g, ' ')}'`

/** Etiket ekrana, yorum satırına ve SQL açıklamasına yazılır: oradan çıkıp koda dönüşemez. */
export function labelProblem(label: string): string | undefined {
  if (label.length > 120) return 'en çok 120 karakter'
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(label)) return 'tek satır olmalı'
  const bad = /[<>`]|\{\{|\}\}|\*\/|--\}/.exec(label)
  return bad ? `"${bad[0]}" kullanılamaz` : undefined
}

export const ICON = /^ti ti-[a-z0-9]+(-[a-z0-9]+)*$/

const ASCII: Readonly<Record<string, string>> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' }
/** Türkçe etiketin kod sözcükleri: "Servis Kaydı" → ['servis', 'kaydi'] (tarayıcıdaki karşılığı module_builder.js `words`) */
export function labelWords(label: string): string[] {
  const list = label
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşüâîû]/g, (ch) => ASCII[ch]!)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  while (list.length && /^[0-9]/.test(list[0]!)) list.shift()
  return list
}
