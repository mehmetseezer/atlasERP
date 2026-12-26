/**
 * Bir modülün dışa açık sözleşmeleri: komut, sorgu, olay ve panel yuvalarının adı ve alanları.
 * Uygulama başlatılmaz; contracts/index.ts'ten dışa açılan dosyalar TypeScript ayrıştırıcısıyla okunur.
 * Çözülemeyen tür `unknown` olur: builder o alanı doldurmaz, zorunluysa işlemi reddeder.
 */
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import ts from 'typescript'

export type Shape =
  | { readonly kind: 'string' | 'number' | 'boolean' | 'unknown' }
  | { readonly kind: 'enum'; readonly values: readonly string[] }
  | { readonly kind: 'object'; readonly members: readonly Member[] }
  | { readonly kind: 'array'; readonly item: Shape }

export interface Member {
  readonly name: string
  /** Verilmeyebilir (`?`) */
  readonly optional: boolean
  readonly nullable: boolean
  readonly shape: Shape
}

export interface MessageContract {
  /** TS adı: CreateInvoice */
  readonly const: string
  /** finance.create-invoice.v1 */
  readonly name: string
  readonly input: Shape
  readonly output: Shape
}
export interface EventContract {
  readonly const: string
  readonly name: string
  readonly payload: Shape
  /** Yayımlayanın şema işlevi: parseInvoicePostedV1 */
  readonly parser?: string
}
export interface SlotContract {
  readonly const: string
  readonly name: string
  readonly input: Shape
}
export interface Contracts {
  readonly commands: readonly MessageContract[]
  readonly queries: readonly MessageContract[]
  readonly events: readonly EventContract[]
  readonly slots: readonly SlotContract[]
}

const UNKNOWN: Shape = { kind: 'unknown' }
const MAX_DEPTH = 8

/** contracts/index.ts'in `export ... from './x.ts'` ile açtığı dosyalar; yalnızca import edilenler tür çözmek içindir. */
function sourcesOf(entry: string, stamps: Map<string, string>): Array<{ readonly source: ts.SourceFile; readonly exported: boolean }> {
  const out = new Map<string, { source: ts.SourceFile; exported: boolean }>()
  const visit = (path: string, exported: boolean) => {
    const known = out.get(path)
    if (known && (known.exported || !exported)) return
    // Damga okumadan önce alınır: arada değişen dosya sonraki çağrıda yeniden okunur.
    if (!known) stamps.set(path, stampOf(path))
    if (!stamps.get(path)) return
    const source = known?.source ?? ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
    out.set(path, { source, exported })
    for (const s of source.statements) {
      const from = (ts.isExportDeclaration(s) || ts.isImportDeclaration(s)) && s.moduleSpecifier
      if (from && ts.isStringLiteral(from) && from.text.startsWith('.'))
        visit(resolve(dirname(path), from.text), exported && ts.isExportDeclaration(s))
    }
  }
  visit(entry, true)
  return [...out.values()]
}

const propertyName = (n: ts.PropertyName | undefined) =>
  n && (ts.isIdentifier(n) || ts.isStringLiteral(n)) ? n.text : undefined
const unwrap = (e: ts.Expression): ts.Expression =>
  ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e) ? unwrap(e.expression) : e

/** Dosyanın değiştiğini gösteren damga; dosya yoksa boş. */
function stampOf(path: string): string {
  const s = statSync(path, { bigint: true, throwIfNoEntry: false })
  return s ? `${s.mtimeNs}:${s.size}` : ''
}

const MAX_KEPT = 100
const kept = new Map<string, { readonly stamps: ReadonlyMap<string, string>; readonly contracts: Contracts }>()

/**
 * Sözleşmeler tek üretimde aynı modül için onlarca kez istenir ve ayrıştırma üretimin en pahalı adımıdır. Sonuç, okunan
 * dosyaların hiçbiri değişmediyse yeniden kullanılır. Bağlantıyla açılan klasör (program.ts) asıl yeriyle tanınır.
 */
export function readContracts(moduleDir: string): Contracts {
  const dir = statSync(moduleDir, { throwIfNoEntry: false }) ? realpathSync(moduleDir) : moduleDir
  const known = kept.get(dir)
  if (known && [...known.stamps].every(([path, stamp]) => stampOf(path) === stamp)) return known.contracts
  const stamps = new Map<string, string>()
  const contracts = parseContracts(dir, stamps)
  kept.delete(dir)
  if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!)
  kept.set(dir, { stamps, contracts })
  return contracts
}

function parseContracts(moduleDir: string, stamps: Map<string, string>): Contracts {
  const types = new Map<string, ts.InterfaceDeclaration | ts.TypeAliasDeclaration>()
  const constants = new Map<string, ts.Expression>()
  const functions = new Set<string>()
  const exportedNames = new Set<string>()
  for (const { source, exported } of sourcesOf(join(moduleDir, 'contracts/index.ts'), stamps))
    for (const s of source.statements) {
      if (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) types.set(s.name.text, s)
      else if (ts.isFunctionDeclaration(s) && s.name) functions.add(s.name.text)
      else if (ts.isVariableStatement(s))
        for (const d of s.declarationList.declarations)
          if (ts.isIdentifier(d.name) && d.initializer) {
            constants.set(d.name.text, unwrap(d.initializer))
            if (exported && s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) exportedNames.add(d.name.text)
          }
    }

  /** (typeof Options)[number]['value'] ve (typeof LIST)[number] */
  const literals = (node: ts.IndexedAccessTypeNode): Shape => {
    const key = ts.isLiteralTypeNode(node.indexType) && ts.isStringLiteral(node.indexType.literal) ? node.indexType.literal.text : undefined
    let object: ts.TypeNode = key === undefined ? node : node.objectType
    if (ts.isIndexedAccessTypeNode(object)) object = object.objectType
    while (ts.isParenthesizedTypeNode(object)) object = object.type
    const list = ts.isTypeQueryNode(object) && ts.isIdentifier(object.exprName) ? constants.get(object.exprName.text) : undefined
    if (!list || !ts.isArrayLiteralExpression(list)) return UNKNOWN
    const values = list.elements.map((e) => {
      const item = unwrap(e)
      if (key === undefined) return ts.isStringLiteral(item) ? item.text : undefined
      if (!ts.isObjectLiteralExpression(item)) return undefined
      const p = item.properties.find((x) => ts.isPropertyAssignment(x) && propertyName(x.name) === key)
      return p && ts.isPropertyAssignment(p) && ts.isStringLiteral(p.initializer) ? p.initializer.text : undefined
    })
    return values.length && values.every((v) => v !== undefined) ? { kind: 'enum', values: values as string[] } : UNKNOWN
  }

  const membersOf = (nodes: readonly ts.TypeElement[], depth: number): Member[] =>
    nodes.flatMap((m) => {
      const name = propertyName(m.name)
      if (!ts.isPropertySignature(m) || !name) return []
      const { shape, nullable, missing } = read(m.type, depth + 1)
      return [{ name, optional: !!m.questionToken || missing, nullable, shape }]
    })
  const merge = (parts: readonly Shape[]): Shape => {
    if (!parts.every((p) => p.kind === 'object')) return UNKNOWN
    return { kind: 'object', members: [...new Map(parts.flatMap((p) => p.members.map((m) => [m.name, m] as const))).values()] }
  }
  const names = (node: ts.TypeNode | undefined): string[] => {
    const s = node ? read(node, 0).shape : UNKNOWN
    return s.kind === 'enum' ? [...s.values] : []
  }

  function read(node: ts.TypeNode | undefined, depth: number): { shape: Shape; nullable: boolean; missing: boolean } {
    const of = (shape: Shape, nullable = false, missing = false) => ({ shape, nullable, missing })
    if (!node || depth > MAX_DEPTH) return of(UNKNOWN)
    if (ts.isParenthesizedTypeNode(node)) return read(node.type, depth)
    if (ts.isTypeOperatorNode(node)) return node.operator === ts.SyntaxKind.ReadonlyKeyword ? read(node.type, depth) : of(UNKNOWN)
    if (ts.isArrayTypeNode(node)) return of({ kind: 'array', item: read(node.elementType, depth + 1).shape })
    if (ts.isTypeLiteralNode(node)) return of({ kind: 'object', members: membersOf(node.members, depth) })
    if (ts.isLiteralTypeNode(node)) {
      if (ts.isStringLiteral(node.literal)) return of({ kind: 'enum', values: [node.literal.text] })
      if (node.literal.kind === ts.SyntaxKind.NullKeyword) return of(UNKNOWN, true)
      return of(UNKNOWN)
    }
    if (ts.isIndexedAccessTypeNode(node)) return of(literals(node))
    if (ts.isIntersectionTypeNode(node)) return of(merge(node.types.map((t) => read(t, depth).shape)))
    if (ts.isUnionTypeNode(node)) {
      const isNull = (t: ts.TypeNode) => ts.isLiteralTypeNode(t) && t.literal.kind === ts.SyntaxKind.NullKeyword
      const isMissing = (t: ts.TypeNode) => t.kind === ts.SyntaxKind.UndefinedKeyword
      const rest = node.types.filter((t) => !isNull(t) && !isMissing(t))
      const parts = rest.map((t) => read(t, depth))
      const shape: Shape =
        parts.length === 1
          ? parts[0]!.shape
          : parts.length && parts.every((p) => p.shape.kind === 'enum')
            ? { kind: 'enum', values: parts.flatMap((p) => (p.shape.kind === 'enum' ? p.shape.values : [])) }
            : UNKNOWN
      return of(shape, node.types.some(isNull) || parts.some((p) => p.nullable), node.types.some(isMissing))
    }
    if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) return reference(node.typeName.text, node.typeArguments ?? [], depth)
    if (node.kind === ts.SyntaxKind.StringKeyword) return of({ kind: 'string' })
    if (node.kind === ts.SyntaxKind.NumberKeyword) return of({ kind: 'number' })
    if (node.kind === ts.SyntaxKind.BooleanKeyword) return of({ kind: 'boolean' })
    return of(UNKNOWN)
  }

  function reference(name: string, args: readonly ts.TypeNode[], depth: number): ReturnType<typeof read> {
    const of = (shape: Shape) => ({ shape, nullable: false, missing: false })
    const local = types.get(name)
    if (local) {
      if (local.typeParameters?.length) return of(UNKNOWN)
      if (ts.isTypeAliasDeclaration(local)) return read(local.type, depth + 1)
      const parents = (local.heritageClauses ?? []).flatMap((h) =>
        h.types.map((t) => (ts.isIdentifier(t.expression) ? reference(t.expression.text, t.typeArguments ?? [], depth + 1).shape : UNKNOWN))
      )
      return of(merge([...parents, { kind: 'object', members: membersOf(local.members, depth) }]))
    }
    if (name === 'Array' || name === 'ReadonlyArray') return of({ kind: 'array', item: read(args[0], depth + 1).shape })
    if (name === 'Record') return of(args[1]?.kind === ts.SyntaxKind.NeverKeyword ? { kind: 'object', members: [] } : UNKNOWN)
    const base = args[0] ? read(args[0], depth + 1).shape : UNKNOWN
    if (base.kind !== 'object') return of(UNKNOWN)
    if (name === 'Readonly') return of(base)
    if (name === 'Partial') return of({ kind: 'object', members: base.members.map((m) => ({ ...m, optional: true })) })
    if (name === 'Required') return of({ kind: 'object', members: base.members.map((m) => ({ ...m, optional: false })) })
    if (name === 'Pick' || name === 'Omit') {
      const keys = names(args[1])
      if (!keys.length) return of(UNKNOWN)
      return of({ kind: 'object', members: base.members.filter((m) => keys.includes(m.name) === (name === 'Pick')) })
    }
    return of(UNKNOWN)
  }

  const out = { commands: [] as MessageContract[], queries: [] as MessageContract[], events: [] as EventContract[], slots: [] as SlotContract[] }
  for (const [name, e] of constants) {
    if (!exportedNames.has(name) || !ts.isCallExpression(e) || !ts.isIdentifier(e.expression)) continue
    const [id] = e.arguments
    if (!id || !ts.isStringLiteral(id)) continue
    const type = (i: number) => read(e.typeArguments?.[i], 0).shape
    if (e.expression.text === 'defineCommand') out.commands.push({ const: name, name: id.text, input: type(0), output: type(1) })
    if (e.expression.text === 'defineQuery') out.queries.push({ const: name, name: id.text, input: type(0), output: type(1) })
    if (e.expression.text === 'defineEvent')
      out.events.push({ const: name, name: id.text, payload: type(0), ...(functions.has(`parse${name}`) ? { parser: `parse${name}` } : {}) })
    if (e.expression.text === 'definePanelSlot') out.slots.push({ const: name, name: id.text, input: type(0) })
  }
  return out
}

/** Tek alanın türü ve yolu; dizi `lines[]` ile gösterilir: lines[].qty, source.id */
export interface Leaf {
  readonly path: string
  /** Yolun kendisi ve bütün üst alanları zorunlu mu */
  readonly required: boolean
  readonly optional: boolean
  readonly nullable: boolean
  readonly shape: Shape
}

/** Nesnenin doldurulabilir yaprakları; `arrays: false` dizilerin içine girmez. */
export function leavesOf(shape: Shape, options: { readonly arrays?: boolean } = {}): Leaf[] {
  const walk = (s: Shape, prefix: string, required: boolean, optional: boolean, nullable: boolean): Leaf[] => {
    if (s.kind === 'object')
      return s.members.flatMap((m) => {
        const path = prefix ? `${prefix}.${m.name}` : m.name
        const must = required && !m.optional && !m.nullable
        return walk(m.shape, path, must, optional || m.optional, nullable || m.nullable)
      })
    if (s.kind === 'array') return options.arrays === false ? [] : walk(s.item, `${prefix}[]`, required, optional, nullable)
    return [{ path: prefix, required, optional, nullable, shape: s }]
  }
  return walk(shape, '', true, false, false)
}
