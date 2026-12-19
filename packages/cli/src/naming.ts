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
export const snake = (kebab: string) => kebab.replace(/-/g, '_')
/** camelCase alan adından kolon adı: taxNumber → tax_number */
export const column = (camelName: string) => camelName.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

/** İngilizce çoğul (tablo ve rota adı için; Türkçe etiketler ayrıca verilir). */
export function plural(kebab: string): string {
  if (/(s|x|z|ch|sh)$/.test(kebab)) return `${kebab}es`
  if (/[^aeiou]y$/.test(kebab)) return `${kebab.slice(0, -1)}ies`
  return `${kebab}s`
}

/** Türkçe etiketi cümle içinde küçük harfle başlatır: "Depo" → "depo" */
export const lowerFirst = (s: string) => s.charAt(0).toLocaleLowerCase('tr-TR') + s.slice(1)
export const upperFirst = (s: string) => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1)

/** TS ve Edge ifadeleri için tek tırnaklı dize. */
export const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
