/**
 * TypeScript ve tarayıcı dosyalarındaki metinleri çeviri çağrısına çevirir (ADR-0064). Modül Oluşturucu ürettiği koda,
 * `i18n:mark` elle yazılan koda uygular; işaretli dosyada ikinci çalıştırma bir şey değiştirmez.
 *
 *   'Kaydedildi.'                    → __('Kaydedildi.')
 *   `${n} satır`                     → __('{n} satır', { n })
 *   const LABELS = { a: 'Taslak' }   → const LABELS = translated({ a: 'Taslak' })
 *   ctx.activity.note(…, 'Onaylandı') → sourceText('Onaylandı')   (saklanan metin kaynak dilde kalır)
 *
 * Çevrilmeyenler: günlük kaydı, geliştirici hataları (`Error`, `InfrastructureError`), karşılaştırılan değerler ve başında
 * `i18n:off` yazan dosyalar.
 */
import ts from 'typescript'
import { isUiText, placeholderName, quote } from '@atlas/ui/server'

export const OFF = /^\/\/ i18n:off\b/
type Helper = '__' | 'translated' | 'sourceText'
/** Gösterim biçimleri (ADR-0065): çağrılan ama içe aktarılmayan işlevin importu eklenir. */
const FORMATTERS = ['amountText', 'dateText', 'dateTimeText', 'decimalText', 'numberFormat', 'numberLocale']

/** Kullanıcıya gösterilmeyen çağrılar */
const SILENT = /(^|\.)(logger|#logger|console|log)\.\w+$|\.(debug|warn)$|^(Error|TypeError|RangeError|InfrastructureError|PlanError|RegExp|Symbol|Token|Date|URL|Set|Map|require|sql|el)$/
/** Argümanı anahtar ya da saklanan veri olan çağrılar */
const DATA = /(^|\.)(includes|startsWith|endsWith|indexOf|lastIndexOf|split|get|has|test|match|exec|run|all|query|querySelector\w*|getElementById|closest|matches|getAttribute|setAttribute|addEventListener|removeEventListener|dispatchEvent|dispatch|insert\w*|update\w*|upsert\w*|patch|publish|enqueue|record|setItem|getItem|localeCompare|toLocale\w+|normalize|resolve)$/
/** Saklanan ve sonradan gösterilen metinler */
const STORED = /(^|\.)(activity\.note|notify\w*|notifications?\.\w+|approvals\.request|requestApproval|alert|note|backToDraft|change)$/
/** Kaydın içine yazılan alanlar: iş katmanlarında belgenin dilinde (kaynak dilde) kalır */
const STORED_PROPERTY = /^(description|notes|notesInternal|reason|error|before|after|body)$/
const INNER_LAYER = /(^|\/)(application|domain|infrastructure)\//
/** Metnini platformun çevirdiği kayıtlar (menü, izin, bileşen, numara serisi…) */
const REGISTERED = /(^|\.)(navigation\.add|permissions?\.define|widgets\.(define|action)|sequences\.define|customFields\.target|parameters\.define|jobs\.\w+|extensions\.\w+|define[A-Z]\w*)$/
const REGISTRATION_FILE = /registration\/(navigation|permissions)\.ts$/

export interface MarkOptions {
  readonly path: string
  /** Yardımcıların alındığı modül; verilmezse '@atlas/kernel' */
  readonly from?: string
  /** Tarayıcı kodunda dil sayfa açılmadan bellidir; sabitler de `__` ile çevrilir. */
  readonly browser?: boolean
}
export interface Marked {
  readonly text: string
  /** Çevrilen ve platformun çevireceği bütün kaynak metinler */
  readonly messages: readonly string[]
  /** Elle karar verilmesi gereken yerler */
  readonly unresolved: ReadonlyArray<{ readonly line: number; readonly text: string }>
}

type Text = ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression
const isText = (n: ts.Node): n is Text => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)
const passes = (n: ts.Node) =>
  ts.isConditionalExpression(n) || ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n) ||
  ts.isArrayLiteralExpression(n) || ts.isObjectLiteralExpression(n) || ts.isPropertyAssignment(n) || ts.isSpreadElement(n) || ts.isSpreadAssignment(n) || ts.isNonNullExpression(n) ||
  (ts.isBinaryExpression(n) && [ts.SyntaxKind.PlusToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(n.operatorToken.kind))

const calleeName = (n: ts.CallExpression | ts.NewExpression) => n.expression.getText().replace(/\s+/g, '').replace(/[?!]/g, '')

/** Metnin yazıldığı özellik adı; dizi içindeyse dizinin adı */
function propertyOf(node: ts.Node): string | undefined {
  for (let n = node.parent, child: ts.Node = node; n; child = n, n = n.parent) {
    if (ts.isPropertyAssignment(n) && n.initializer === child) return ts.isIdentifier(n.name) || ts.isStringLiteral(n.name) ? n.name.text : undefined
    if (!passes(n) || ts.isObjectLiteralExpression(n)) return undefined
  }
  return undefined
}

/** `a ? 'onaylandı' : 'verildi'`: bir dalı metin olan seçimin öbür dalı da metindir. */
function spokenBranch(node: ts.Node, property: string | undefined): boolean {
  const { parent } = node
  if (!ts.isConditionalExpression(parent) || parent.condition === node || !ts.isStringLiteralLike(node) || !/^\p{L}{3,}/u.test(node.text.trim())) return false
  const other = parent.whenTrue === node ? parent.whenFalse : parent.whenTrue
  return ts.isStringLiteralLike(other) && isUiText(other.text, property)
}

type Place = Helper | 'registered' | 'skip' | 'constant'

function placeOf(node: ts.Node, file: string, browser: boolean): Place {
  const parent = node.parent
  if (
    ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isLiteralTypeNode(parent) || ts.isCaseClause(parent) || ts.isElementAccessExpression(parent) ||
    ts.isTaggedTemplateExpression(parent) || ts.isExternalModuleReference(parent) || (ts.isPropertyAssignment(parent) && parent.name === node) || ts.isPropertySignature(parent) || ts.isComputedPropertyName(parent)
  )
    return 'skip'
  if (ts.isBinaryExpression(parent) && !passes(parent) && parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return 'skip'
  if (REGISTRATION_FILE.test(file)) return 'registered'
  const spoken: Place = INNER_LAYER.test(file) && STORED_PROPERTY.test(propertyOf(node) ?? '') ? 'sourceText' : '__'
  let nearest = true
  for (let child: ts.Node = node, n = node.parent; n; child = n, n = n.parent) {
    if (ts.isConditionalExpression(n) && n.condition === child) nearest = false
    if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
      if (n.expression === child) {
        // `'…'.replace()` ve `[…].join()` metnin kendisidir; `'…'.split()` değildir.
        if (/\.split$/.test(calleeName(n))) return 'skip'
        continue
      }
      const name = calleeName(n)
      if (/^(__|sourceText)$/.test(name)) return 'skip'
      if (name === 'translated') return 'skip'
      if (SILENT.test(name) && !(browser && name === 'Error')) return 'skip'
      if (REGISTERED.test(name)) return 'registered'
      if (STORED.test(name) || (/\.dispatch$/.test(name) && /RequestApproval$/.test(n.arguments?.[0]?.getText() ?? ''))) return 'sourceText'
      if (nearest && DATA.test(name)) return 'skip'
      if (/(^|\.)replace(All)?$/.test(name) && n.arguments?.[0] === child) return 'skip'
      nearest = false
    }
    if (ts.isTemplateSpan(n) || ts.isTemplateExpression(n)) nearest = false
    if (ts.isFunctionLike(n) && !ts.isConstructSignatureDeclaration(n)) return spoken
    if (ts.isPropertyDeclaration(n)) return spoken
    if (ts.isEnumDeclaration(n)) return 'skip'
  }
  return browser ? '__' : 'constant'
}

/** Modül düzeyindeki sabitin sarılacak en dış nesnesi ya da dizisi; bulunamazsa undefined. */
function constantRoot(node: ts.Node): ts.Expression | undefined {
  let root: ts.Expression | undefined
  for (let n = node.parent; n; n = n.parent) {
    if (ts.isObjectLiteralExpression(n) || ts.isArrayLiteralExpression(n)) root = n
    // `as const` tipi korur; sarmanın içinde kalır.
    else if (root && n === root.parent && (ts.isAsExpression(n) || ts.isSatisfiesExpression(n))) root = n
    else if (ts.isVariableDeclaration(n)) return root
    else if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) continue
    else if (!passes(n) && !(ts.isCallExpression(n) && calleeName(n) === 'Object.freeze')) return undefined
  }
  return undefined
}

/** Birleştirilen metnin kalıbı ve yer tutucuları */
function patternOf(node: ts.TemplateExpression, file: ts.SourceFile): { text: string; names: string[] } {
  const taken = new Set<string>()
  const names = node.templateSpans.map((span) => placeholderName(span.expression.getText(file), taken))
  return { names, text: node.head.text + node.templateSpans.map((span, i) => `{${names[i]}}${span.literal.text}`).join('') }
}

/**
 * Üreteç hatalarının metinleri: `new PlanError(…)` nedeni döndüren `…Problem` işlevleri ve
 * modül denetiminin bulguları (`add('names', 'error', …)`). Üreteç kodu işaretlenmez;
 * içindeki öbür metinler ürettiği koda yazılır.
 */
export function errorTexts(source: string): string[] {
  const file = ts.createSourceFile('errors.ts', source, ts.ScriptTarget.Latest, true)
  const found = new Set<string>()
  const visit = (n: ts.Node, inside: boolean): void => {
    const named = ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n) ? (n.name?.getText(file) ?? '') : ''
    const here = inside || /problem$|^explain|^CHECK_TITLES$/i.test(named) || (ts.isNewExpression(n) && /^(PlanError|FieldSpecError)$/.test(n.expression.getText(file))) || (ts.isCallExpression(n) && n.expression.getText(file) === 'add' && n.arguments.length > 2)
    if (here && isText(n)) {
      const text = ts.isTemplateExpression(n) ? patternOf(n, file).text : n.text
      if (isUiText(text.replace(/\{\w+\}/g, 'x'), 'message') && /\s/.test(text.trim())) found.add(text)
    }
    ts.forEachChild(n, (c) => visit(c, here))
  }
  visit(file, false)
  return [...found]
}

export function markSource(source: string, options: MarkOptions): Marked {
  const messages = new Set<string>()
  const unresolved: Array<{ line: number; text: string }> = []
  if (OFF.test(source.slice(0, 2000))) return { text: source, messages: [], unresolved }
  const file = ts.createSourceFile(options.path, source, ts.ScriptTarget.Latest, true)
  const used = new Set<Helper>()
  const wraps = new Map<ts.Expression, true>()
  const edits: Array<{ start: number; end: number; text: string }> = []

  /** Düğümün metni, içindeki çevrilecek parçalarla birlikte */
  const render = (node: ts.Node): string => {
    const inner = collect(node)
    const start = node.getStart(file)
    let text = source.slice(start, node.end)
    for (const e of inner.sort((a, b) => b.start - a.start)) text = text.slice(0, e.start - start) + e.text + text.slice(e.end - start)
    return text
  }
  const call = (node: Text, helper: Helper): string => {
    used.add(helper)
    if (!ts.isTemplateExpression(node)) {
      const [, lead = '', text = '', tail = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(node.text)!
      messages.add(text)
      const parts = [lead && quote(lead), `${helper}(${quote(text)})`, tail && quote(tail)].filter(Boolean)
      return parts.length > 1 ? `(${parts.join(' + ')})` : parts[0]!
    }
    const { text, names } = patternOf(node, file)
    const params = node.templateSpans.map((span, i) => {
      const value = render(span.expression)
      return value === names[i] ? value : `${names[i]}: ${value}`
    })
    messages.add(text)
    return `${helper}(${quote(text)}, { ${params.join(', ')} })`
  }
  const collect = (node: ts.Node): typeof edits => {
    const found: typeof edits = []
    const visit = (n: ts.Node): void => {
      if (isText(n)) {
        const plain = ts.isTemplateExpression(n) ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(' x ') : n.text
        const parent = n.parent
        const property = propertyOf(n)
        const spoken = ts.isNewExpression(parent) && /Error$/.test(calleeName(parent)) && parent.arguments?.[0] === n
        const place = isUiText(plain, spoken ? 'message' : property) || spokenBranch(n, property) ? placeOf(n, options.path, options.browser ?? false) : 'skip'
        if (place === '__' || place === 'sourceText') return void found.push({ start: n.getStart(file), end: n.end, text: call(n, place) })
        if (place === 'registered') messages.add(plain)
        if (place === 'constant') {
          const root = constantRoot(n)
          if (root && !ts.isTemplateExpression(n)) {
            wraps.set(root, true)
            messages.add(n.text)
          } else unresolved.push({ line: file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1, text: n.getText(file) })
        }
        if (!ts.isTemplateExpression(n)) return
      }
      // Var olan çağrıların metinleri de listeye girer.
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && ['__', 'sourceText'].includes(n.expression.text)) {
        const [first] = n.arguments
        if (first && ts.isStringLiteralLike(first)) messages.add(first.text)
      }
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'translated') {
        const constants = (m: ts.Node): void => {
          if (ts.isStringLiteralLike(m) && !(ts.isPropertyAssignment(m.parent) && m.parent.name === m) && isUiText(m.text, undefined)) messages.add(m.text)
          ts.forEachChild(m, constants)
        }
        constants(n)
      }
      ts.forEachChild(n, visit)
    }
    ts.forEachChild(node, visit)
    // Kökün kendisi metinse `forEachChild` onu atlar.
    if (isText(node) && !ts.isSourceFile(node)) {
      found.length = 0
      visit(node)
    }
    return found
  }
  edits.push(...collect(file))
  for (const root of wraps.keys()) {
    used.add('translated')
    edits.push({ start: root.getStart(file), end: root.getStart(file), text: 'translated(' }, { start: root.end, end: root.end, text: ')' })
  }
  const formatters = options.browser ? [] : FORMATTERS.filter((name) => new RegExp(`(?<![.\\w])${name}\\(|= ${name}$`, 'm').test(source) && !new RegExp(`(import|const|function)\\b[^;=(]*\\b${name}\\b`).test(source))
  if (!edits.length && !formatters.length) return { text: source, messages: [...messages], unresolved }
  let text = source
  for (const e of edits.sort((a, b) => b.start - a.start || b.end - a.end)) text = text.slice(0, e.start) + e.text + text.slice(e.end)
  return { text: addImport(text, [...used, ...formatters].sort(), options), messages: [...messages], unresolved }
}

function addImport(text: string, names: readonly string[], options: MarkOptions): string {
  const from = options.from ?? '@atlas/kernel'
  const file = ts.createSourceFile(options.path, text, ts.ScriptTarget.Latest, true)
  const imports = file.statements.filter(ts.isImportDeclaration)
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const known = imports.find((i) => (i.moduleSpecifier as ts.StringLiteral).text === from && i.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword && i.importClause?.namedBindings && ts.isNamedImports(i.importClause.namedBindings))
  if (known) {
    const elements = (known.importClause!.namedBindings as ts.NamedImports).elements
    const missing = names.filter((n) => !elements.some((e) => e.name.text === n))
    if (!missing.length) return text
    const last = elements.at(-1)!
    const lines = text.slice(elements[0]!.getStart(file), last.end).includes('\n')
    return text.slice(0, last.end) + missing.map((n) => (lines ? `,${eol}  ${n}` : `, ${n}`)).join('') + text.slice(last.end)
  }
  const line = `import { ${names.join(', ')} } from '${from}'${eol}`
  const at = imports.length ? imports[0]!.getStart(file) : (ts.getLeadingCommentRanges(text, 0)?.filter((c) => text.slice(c.pos, c.pos + 3) === '/**').slice(0, 1).at(-1)?.end ?? -1)
  if (imports.length) return text.slice(0, at) + line + text.slice(at)
  if (at < 0) return line + text
  return text.slice(0, at) + eol + line.trimEnd() + text.slice(at)
}

const results = new Map<string, ReturnType<typeof markSource>>()
/** Planda aynı dosya birçok adımda ve her önizlemede yeniden geçer; aynı içerik bir kez ayrıştırılır. */
export function markOnce(path: string, source: string): ReturnType<typeof markSource> {
  const key = `${path}\n${source}`
  let result = results.get(key)
  if (!result) {
    if (results.size > 5000) results.clear()
    results.set(key, (result = markSource(source, { path })))
  }
  return result
}
