/**
 * Bir metin parçasının kullanıcıya gösterilen metin olup olmadığına karar veren ortak kurallar (ADR-0064).
 * Şablon derleyicisi (template_text.js) ve çeviri aracı (packages/cli src/i18n) aynı kuralı kullanır.
 */
const LETTERS = /\p{L}{2,}/u
const TURKISH = /[çğıöşüÇĞİÖŞÜ]/
/** Değeri her zaman metin olan özellikler */
export const TEXT_PROPS =
  /^(label|text|title|subtitle|message|messages|patternMessage|description|hint|placeholder|caption|heading|summary|empty|note|help|detail|unit|suffix|prefix|saved|confirm\w*|\w+(Label|Text|Title|Message|Hint|Note))$/
/** Değeri hiçbir zaman metin olmayan özellikler; `names` içe aktarılan dosyada aranan başlık adlarıdır. */
export const TECHNICAL_PROPS =
  /^(value|id|icon|variant|tone|badgeTone|href|url|route|class|className|style|type|key|permission|method|color|size|layout|modal|form|target|testid|autocomplete|inputmode|pattern|download|kind|action|locale|x|y|attributes|data-turbo[\w-]*|x-[\w:.-]+|:[\w-]+|@[\w.-]+)$/
const CODE = /^[A-Z][A-Za-z]+(-[A-Z][A-Za-z]+)+$|^<|^(ti[ -]|ax-|https?:|mailto:|[/#.?&]|--|var\()|::|^[\w-]+\.[\w.-]+$|^[\w./:-]*[_/:=][\w./:=-]*$|[{};]\s*$|^[\w.]+\(/
const CURRENCY = /^(TL|TRY|USD|EUR|GBP|ID|JSON|CSV|PDF|XML|URL|API|IBAN|SWIFT|UTC|OK|GET|POST|PUT|PATCH|DELETE|Escape|Enter|Tab|Atlas|Atlas ERP|ERP)$/

/** `value` gibi teknik özellikte de metin olan sözcükler */
const SPOKEN = /^(Yok|Var|Hepsi|YYYY-AA(-GG)?)$/

/**
 * @param {string} value
 * @param {string | undefined} prop değerin yazıldığı özellik (`label: '…'`)
 */
export function isUiText(value, prop) {
  const text = value.trim()
  if (!LETTERS.test(text) || CURRENCY.test(text) || prop === 'names') return false
  if (SPOKEN.test(text)) return true
  // Bileşene verilen Alpine ifadesi koddur; içindeki metinleri şablon çeviricisi bulur.
  if (prop && /^(x-|:|@)/.test(prop)) return false
  if (TURKISH.test(text)) return !text.startsWith('</') && (!CODE.test(text) || /\s/.test(text))
  if (CODE.test(text)) return false
  if (prop && TECHNICAL_PROPS.test(prop)) return false
  // Sınıf listesi, CSS ve SQL parçası
  if (/(^|\s)[a-z]{2,}-[a-z-]+(\s|$)/.test(text) || /^(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|WHERE|ORDER|AND|FROM)\b/.test(text)) return false
  if (/\d(px|em|rem|vh|%)|^\d*fr\b/.test(text)) return false
  // Tek küçük harfli sözcük çoğu yerde alan adıdır ('description'); yalnızca iletide ve etikette metindir.
  if (/^[a-z]+$/.test(text)) return text !== prop && /^(message|patternMessage|label|text)$/.test(prop ?? '')
  if (prop && TEXT_PROPS.test(prop)) return true
  return /^\p{Lu}(-?\p{Ll}|\p{Lu}+ \p{Ll})/u.test(text)
}

const DULL = new Set(['toString', 'toFixed', 'toLocaleString', 'toLowerCase', 'toUpperCase', 'toLocaleLowerCase', 'toLocaleUpperCase', 'join', 'trim', 'locale', 'currentLocale', 'dateLocale', 'storedText', 'amountText', 'dateText', 'dateTimeText', 'decimalText', 'numberLocale', 'displayFormat', 'get', 'String', 'Number', 'slice', 'map', 'filter', 'undefined', 'null', 'true', 'false', 'tr', 'TR'])

/**
 * Yer tutucu adı ifadedeki son addan gelir: `p.name` → name, `rows.length` → count.
 * @param {string} expression
 * @param {Set<string>} taken
 */
export function placeholderName(expression, taken) {
  const bare = expression.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '')
  const names = (bare.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []).filter((n) => !DULL.has(n) && n !== '__')
  let name = names.at(-1) ?? 'value'
  if (name === 'length' || name === 'size') name = 'count'
  if (name.length < 2) name = names.filter((n) => n.length > 1).at(-1) ?? 'value'
  let unique = name
  for (let i = 2; taken.has(unique); i++) unique = `${name}${i}`
  taken.add(unique)
  return unique
}

/** @param {string} value */
export const quote = (value) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r')}'`
