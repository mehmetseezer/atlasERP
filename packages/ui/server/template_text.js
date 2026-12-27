/**
 * Edge şablonlarındaki sabit metinleri derlenirken çeviri çağrısına çevirir (ADR-0064). Şablonlar düz Türkçe yazılır;
 * `<th>Kod</th>` derlenen kodda `<th>{{ __('Kod') }}</th>` olur. Aynı çözümleyici çeviri aracına metin listesini verir.
 *
 * Çevrilen yerler: etiket arası metin, metin taşıyan HTML öznitelikleri, `{{ }}` ve Edge etiketlerindeki ifadelerin
 * metinleri, Alpine ifadelerinin metinleri. Çevrilmesi istenmeyen bölüm `translate="no"` özniteliğiyle işaretlenir.
 */
import { parse, parseExpressionAt } from 'acorn'
import { isUiText, placeholderName, quote } from './ui_text.js'

const JS_TAGS = new Set(['component', 'if', 'elseif', 'unless', 'let', 'assign', 'include', 'includeIf', 'each', 'eval', 'inject'])
const OTHER_TAGS = new Set(['end', 'else', 'slot', 'section', 'stack', 'pushTo', 'pushOnceTo', 'vite', 'svg', 'debugger', 'super', 'newError', 'can', 'cannot', 'dump', 'dd', 'flashMessage', 'inputError', 'error'])
const TEXT_ATTRIBUTES = /^(title|placeholder|alt|label|summary|aria-label|aria-description|aria-roledescription|aria-valuetext|data-[\w-]*(label|text|title|message|confirm|empty|hint|caption|name)[\w-]*)$/
/** İçeriği kod olan etiketler çevrilmez. */
const LITERAL = /^(code|kbd|pre|samp)$/
const SCRIPTED = /^(x-|:|@)/
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
const ENTITIES = { nbsp: '\u00a0', amp: '&', lt: '<', gt: '>', quot: '"', middot: '·', hellip: '…', rarr: '→', larr: '←', ndash: '–', mdash: '—', rsquo: '’', times: '×', bull: '•', '#39': "'", '#10': '\n' }

/** @typedef {(text: string) => void} Collect */

// --- JS ifadeleri ---------------------------------------------------------------------------

/** Argümanı metin değil anahtar olan çağrılar */
const KEYED_CALL = /^(includes|startsWith|endsWith|indexOf|split|get|has|set|test|match|err|\w*err|querySelector\w*|getElementById|getAttribute|setAttribute|dispatch|\$dispatch|open|url|show|dayjs|__|sourceText|toLocale\w+)$/

/**
 * @param {string} source
 * @param {(node: any, prop: string | undefined) => string | undefined} replace
 */
function rewriteAst(ast, source, replace, offset = 0) {
  /** @type {{ start: number, end: number, text: string }[]} */
  const edits = []
  const visit = (node, parent, prop) => {
    if (!node || typeof node.type !== 'string') return
    const text = replace(node, parent, prop, visitText)
    if (text !== undefined) return void edits.push({ start: node.start - offset, end: node.end - offset, text })
    switch (node.type) {
      case 'Property':
        if (node.computed) visit(node.key, node)
        return visit(node.value, node, node.key.name ?? node.key.value)
      case 'ConditionalExpression':
        visit(node.test, node)
        visit(node.consequent, node, prop)
        return visit(node.alternate, node, prop)
      case 'LogicalExpression':
      case 'ArrayExpression':
      case 'ParenthesizedExpression':
        for (const child of node.elements ?? [node.left ?? node.expression, node.right]) visit(child, node, prop)
        return
      case 'BinaryExpression':
        visit(node.left, node, prop)
        return visit(node.right, node, prop)
      case 'MemberExpression':
        visit(node.object, node)
        if (node.computed) visit(node.property, node)
        return
      default:
        for (const [key, value] of Object.entries(node)) {
          if (key === 'type' || key === 'start' || key === 'end') continue
          if (Array.isArray(value)) for (const child of value) visit(child, node)
          else if (value && typeof value === 'object' && typeof value.type === 'string') visit(value, node)
        }
    }
  }
  const visitText = (node) => rewriteAst(node, source.slice(node.start - offset, node.end - offset), replace, node.start)
  visit(ast, undefined)
  let out = source
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return out
}

/** Metnin yeri: karşılaştırma, anahtar ve çağrı argümanı çevrilmez. */
function skipped(parent) {
  if (!parent) return false
  if (parent.type === 'BinaryExpression') return parent.operator !== '+'
  if (parent.type === 'MemberExpression' || parent.type === 'SwitchCase') return true
  if (parent.type === 'CallExpression' || parent.type === 'NewExpression') {
    const callee = parent.callee
    return KEYED_CALL.test(callee.property?.name ?? callee.name ?? '')
  }
  return false
}

/** Bir dalı metin olan seçimin öbür dalı da metindir (`a ? 'onaylandı' : 'verildi'`). */
function spokenBranch(node, parent, prop) {
  if (parent?.type !== 'ConditionalExpression' || parent.test === node || !/^\p{L}{3,}/u.test(node.value.trim())) return false
  const other = parent.consequent === node ? parent.alternate : parent.consequent
  return other.type === 'Literal' && typeof other.value === 'string' && isUiText(other.value, prop)
}

/**
 * `a + ' kayıt'` gibi birleştirmenin parçaları; metin içermeyen toplama için `undefined`.
 * İlk metinden önceki işlenenler tek parçadır: `a + b + ' gün'` önce sayıları toplar.
 */
function concatenated(node) {
  const parts = []
  let left = node
  /** Baştaki metinsiz bölüm; düğümün kendisi alınır ki parantezleri de kapsasın. */
  let head = node
  while (left.type === 'BinaryExpression' && left.operator === '+') {
    parts.unshift(left.right)
    left = left.left
    if (isText(parts[0])) head = left
  }
  parts.unshift(left)
  const first = parts.findIndex(isText)
  if (first < 0) return undefined
  return [...(first ? [{ node: head }] : []), ...parts.slice(first).map((o) => (isText(o) ? { text: o.value } : { node: o }))]
}
const isText = (node) => node.type === 'Literal' && typeof node.value === 'string'

const translator = (collect, call, joins = false) => (node, parent, prop, inner) => {
  // Birleştirilen metin tek cümle olarak çevrilir; dillerin sözcük sırası farklıdır.
  if (joins && node.type === 'BinaryExpression' && node.operator === '+' && !skipped(parent)) {
    const parts = concatenated(node)
    if (!parts || !isUiText(parts.map((p) => p.text ?? ' x ').join(''), prop)) return undefined
    const taken = new Set()
    const params = []
    const [, lead, body, tail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(
      parts.map((p) => {
        if (p.text !== undefined) return p.text
        const code = inner(p.node)
        const name = placeholderName(code, taken)
        params.push(`${name}: ${code}`)
        return `{${name}}`
      }).join(''),
    )
    if (!params.length) return undefined
    collect(body)
    const joined = call(`${quote(body)}, { ${params.join(', ')} }`)
    return lead || tail ? `(${[lead && quote(lead), joined, tail && quote(tail)].filter(Boolean).join(' + ')})` : joined
  }
  if (joins && node.type === 'Literal' && typeof node.value === 'string' && prop && SCRIPTED.test(prop)) return scriptLiteral(node.value, collect)
  if (node.type === 'Literal' && typeof node.value === 'string') {
    if (skipped(parent) || (!isUiText(node.value, prop) && !spokenBranch(node, parent, prop))) return undefined
    const [, lead, text, tail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(node.value)
    collect(text)
    const translatedText = call(quote(text))
    if (!lead && !tail) return translatedText
    return `(${[lead && quote(lead), translatedText, tail && quote(tail)].filter(Boolean).join(' + ')})`
  }
  if (node.type === 'TemplateLiteral') {
    if (skipped(parent) || !isUiText(node.quasis.map((q) => q.value.cooked).join(' x '), prop)) return undefined
    const taken = new Set()
    let text = node.quasis[0].value.cooked
    const params = node.expressions.map((e, i) => {
      const code = inner(e)
      const name = placeholderName(code, taken)
      text += `{${name}}${node.quasis[i + 1].value.cooked}`
      return `${name}: ${code}`
    })
    collect(text)
    return call(quote(text) + (params.length ? `, { ${params.join(', ')} }` : ''))
  }
  return undefined
}
/** Bileşene öznitelik olarak verilen Alpine ifadesi (`':title': 'open ? "Kapat" : "Aç"'`): yalnızca içindeki metinler çevrilir. */
function scriptLiteral(code, collect) {
  const parts = []
  const wrapped = `(${code}\n)`
  const note = translator(collect, (args) => (args.includes("', {") ? undefined : `\u0000${args}\u0000`))
  try {
    const ast = parse(wrapped, { ecmaVersion: 'latest', allowAwaitOutsideFunction: true })
    const out = rewriteAst(ast, wrapped, (node, ...rest) => (node.type === 'TemplateLiteral' ? undefined : note(node, ...rest))).slice(1, -2)
    if (!out.includes('\u0000')) return undefined
    out.split('\u0000').forEach((part, i) => part && parts.push(i % 2 ? `__js(${part})` : quote(part)))
    return parts.join(' + ')
  } catch {
    return undefined
  }
}
const viaEdge = (args) => `__(${args})`

function expression(code, collect) {
  if (!/['"`]/.test(code)) return code
  // Baştaki parantez, nesne ifadesinin blok sayılmasını önler.
  const wrapped = `(${code}\n)`
  try {
    const node = parseExpressionAt(wrapped, 0, { ecmaVersion: 'latest', allowAwaitOutsideFunction: true })
    return rewriteAst(node, wrapped, translator(collect, viaEdge, true)).slice(1, -2)
  } catch {
    return code
  }
}

/** Alpine ifadesi: metin, sunucuda çevrilip JS metni olarak yazılır. */
function script(code, collect) {
  if (!/'/.test(code) || /\{\{/.test(code)) return code
  const call = (args) => {
    // Yer tutuculu metin tarayıcıda birleşir; yalnızca sabit metin çevrilir.
    if (!args.startsWith("'") || /', \{/.test(args)) return undefined
    return `{{ __js(${args}) }}`
  }
  try {
    const ast = parse(`(${code}\n)`, { ecmaVersion: 'latest', allowAwaitOutsideFunction: true })
    return rewriteAst(ast, `(${code}\n)`, scripted(collect, call)).slice(1, -2)
  } catch {
    try {
      const ast = parse(code, { ecmaVersion: 'latest', allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true })
      return rewriteAst(ast, code, scripted(collect, call))
    } catch {
      return code
    }
  }
}
const scripted = (collect, call) => {
  const base = translator(collect, call)
  return (node, parent, prop, inner) => (node.type === 'TemplateLiteral' ? undefined : base(node, parent, prop, inner))
}

// --- Şablon ---------------------------------------------------------------------------------

/** `open` konumundaki açılışın kapanışı; metinler atlanır. */
function closing(source, at, open, close) {
  let depth = 0
  for (let i = at; i < source.length; i++) {
    const c = source[i]
    if (c === "'" || c === '"' || c === '`') {
      for (i++; i < source.length && source[i] !== c; i++) if (source[i] === '\\') i++
    } else if (c === open) depth++
    else if (c === close && --depth === 0) return i
  }
  return -1
}

function mustache(source, at) {
  const braces = source.startsWith('{{{', at) ? 3 : 2
  const end = source.indexOf('}'.repeat(braces), at + braces)
  if (end < 0) return undefined
  // `{{ { a: 1 } }}` gibi ifadelerde kapanış, fazladan gelen ayraçtan sonradır.
  let stop = end + braces
  while (source[stop] === '}') stop++
  return { braces, code: source.slice(at + braces, stop - braces), end: stop }
}

const decode = (text) => {
  let known = true
  const out = text.replace(/&(#?\w+);/g, (whole, name) => {
    if (ENTITIES[name] === undefined) known = false
    return ENTITIES[name] ?? whole
  })
  return known ? out : undefined
}
/** HTML'de art arda boşluk tek boşluktur; satır sayısı hata satırları için korunur. */
const squeeze = (text) => text.replace(/[ \t\r\n]+/g, ' ')
const newlines = (text) => '\n'.repeat((text.match(/\n/g) ?? []).length)

/** Metin ve `{{ }}` parçalarından oluşan bir dizi: tek çeviri çağrısı. */
function segment(raw, collect, attribute) {
  const parts = []
  let last = 0
  for (let i = 0; i < raw.length; i++) {
    if (raw.startsWith('{{', i) && raw[i - 1] !== '@') {
      const m = mustache(raw, i)
      if (!m) break
      if (i > last) parts.push({ text: raw.slice(last, i) })
      parts.push(m)
      i = m.end - 1
      last = m.end
    }
  }
  if (last < raw.length) parts.push({ text: raw.slice(last) })
  const inner = (code) => expression(code, collect)
  const plain = () => parts.map((p) => (p.text !== undefined ? p.text : '{'.repeat(p.braces) + inner(p.code) + '}'.repeat(p.braces))).join('')
  const words = parts.map((p) => p.text ?? ' ').join('')
  const decoded = decode(words)
  if (decoded === undefined || !isUiText(decoded, attribute ?? 'text') || raw.includes('@{{')) return plain()
  if (parts.some((p) => p.braces === 3)) {
    // Ham HTML çeviri çağrısının içine alınmaz: çevresindeki metinler ayrı ayrı çevrilir.
    return parts.map((p) => (p.text !== undefined ? segment(p.text, collect, attribute) : '{'.repeat(p.braces) + inner(p.code) + '}'.repeat(p.braces))).join('')
  }
  const [, lead, body, tail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw)
  if (body !== raw) return lead + segment(body, collect, attribute) + tail
  const taken = new Set()
  const params = []
  const text = (attribute ? String : squeeze)(parts.map((p) => {
    if (p.text !== undefined) return decode(p.text)
    const code = inner(p.code.trim())
    const name = placeholderName(p.code, taken)
    params.push(`${name}: ${code}`)
    return `{${name}}`
  }).join(''))
  collect(text)
  return `{{ __(${quote(text)}${params.length ? `, { ${params.join(', ')} }` : ''}) }}` + (attribute ? '' : newlines(parts.map((p) => p.text ?? '').join('')))
}

/** HTML etiketini öznitelikleriyle okur. */
function htmlTag(source, at, collect, quiet) {
  let out = ''
  let i = at
  const name = (/^<\/?([A-Za-z][\w-]*)/.exec(source.slice(at, at + 60))?.[1] ?? '').toLowerCase()
  let off = false
  while (i < source.length) {
    const c = source[i]
    if (source.startsWith('{{', i)) {
      const m = mustache(source, i)
      if (!m) break
      out += source.startsWith('{{--', i) ? source.slice(i, m.end) : '{'.repeat(m.braces) + (quiet ? m.code : expression(m.code, collect)) + '}'.repeat(m.braces)
      i = m.end
      continue
    }
    if (c === '>') return { out: out + '>', end: i + 1, name, closed: source[i - 1] === '/' || VOID.has(name), off }
    const attribute = /^([@:\w][\w:.@-]*)\s*=\s*(["'])/.exec(source.slice(i, i + 200))
    if (attribute && /\s/.test(source[i - 1] ?? '')) {
      const start = i + attribute[0].length
      let end = start
      while (end < source.length && source[end] !== attribute[2]) {
        const m = source.startsWith('{{', end) ? mustache(source, end) : undefined
        end = m ? m.end : end + 1
      }
      const value = source.slice(start, end)
      const key = attribute[1]
      if (key === 'translate' && value === 'no') off = true
      let next = value
      if (!quiet && !off) {
        if (SCRIPTED.test(key)) next = script(value, collect)
        else if (TEXT_ATTRIBUTES.test(key)) next = segment(value, collect, 'title')
        else next = value.includes('{{') ? segment0(value, collect) : value
      }
      out += attribute[0] + next + attribute[2]
      i = end + 1
      continue
    }
    out += c
    i++
  }
  return { out, end: i, name, closed: true, off }
}
/** Metin taşımayan özniteliğin yalnızca ifadeleri çevrilir. */
function segment0(value, collect) {
  let out = ''
  for (let i = 0; i < value.length; ) {
    const m = value.startsWith('{{', i) ? mustache(value, i) : undefined
    if (m) {
      out += '{'.repeat(m.braces) + expression(m.code, collect) + '}'.repeat(m.braces)
      i = m.end
    } else out += value[i++]
  }
  return out
}

/**
 * @param {string} source
 * @param {Collect} [collect]
 * @returns {string}
 */
export function markTemplate(source, collect = () => {}) {
  let out = ''
  let text = ''
  /** translate="no" ile kapatılan öğenin derinliği */
  let quiet = 0
  const flush = () => {
    out += quiet ? text : segment(text, collect)
    text = ''
  }
  for (let i = 0; i < source.length; ) {
    if (source.startsWith('{{--', i)) {
      const end = source.indexOf('--}}', i)
      if (end < 0) break
      flush()
      out += source.slice(i, end + 4)
      i = end + 4
      continue
    }
    if (source.startsWith('{{', i) && source[i - 1] !== '@') {
      const m = mustache(source, i)
      if (!m) break
      text += source.slice(i, m.end)
      i = m.end
      continue
    }
    const lineStart = i === 0 || source[i - 1] === '\n'
    const tag = lineStart ? /^[ \t]*@(!?)([a-zA-Z]+)(?=[\s(]|~|$)/.exec(source.slice(i, i + 120)) : null
    if (tag && (JS_TAGS.has(tag[2]) || OTHER_TAGS.has(tag[2]))) {
      flush()
      const open = i + tag[0].length
      if (source[open] === '(') {
        const end = closing(source, open, '(', ')')
        if (end < 0) break
        const args = source.slice(open + 1, end)
        out += tag[0] + '(' + (JS_TAGS.has(tag[2]) && !quiet ? tagArguments(tag[2], args, collect) : args) + ')'
        i = end + 1
      } else {
        out += tag[0]
        i = open
      }
      const eol = source.indexOf('\n', i)
      const rest = eol < 0 ? source.length : eol
      out += source.slice(i, rest)
      i = rest
      continue
    }
    if (source[i] === '<' && /^<(\/?([A-Za-z]|\{\{)|!)/.test(source.slice(i, i + 4))) {
      flush()
      if (source.startsWith('<!', i)) {
        const end = source.startsWith('<!--', i) ? source.indexOf('-->', i) + 3 : source.indexOf('>', i) + 1
        out += source.slice(i, end)
        i = end
        continue
      }
      const t = htmlTag(source, i, collect, quiet > 0)
      out += t.out
      const isClose = source[i + 1] === '/'
      i = t.end
      if (quiet && !t.closed) quiet += isClose ? -1 : 1
      else if ((t.off || LITERAL.test(t.name)) && !t.closed && !isClose) quiet = 1
      if (!isClose && !t.closed && (t.name === 'script' || t.name === 'style')) {
        const end = source.indexOf(`</${t.name}`, i)
        out += source.slice(i, end)
        i = end
      }
      continue
    }
    text += source[i++]
  }
  flush()
  return out
}

function tagArguments(name, args, collect) {
  if (name === 'each') {
    const m = /^([\s\S]*?\sin\s)([\s\S]*)$/.exec(args)
    return m ? m[1] + expression(m[2], collect) : args
  }
  if (name === 'let' || name === 'assign') {
    const m = /^(\s*[\w.]+\s*=)([\s\S]*)$/.exec(args)
    return m ? m[1] + expression(m[2], collect) : args
  }
  return expression(`[${args}]`, collect).slice(1, -1)
}

/** Şablondaki kaynak metinler. @param {string} source */
export function templateMessages(source) {
  const found = new Set()
  markTemplate(source, (text) => found.add(text))
  return [...found]
}
