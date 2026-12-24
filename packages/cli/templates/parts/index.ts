/**
 * make:command, make:query, make:event, make:migration şablonları (Mimari Kitapçık 9.3–9.4).
 *
 * Builder iş kuralını üretmez (Modül Kitapçığı 02 · Module builder): işleyici gövdesinde bilerek
 * derlenmeyen bir yer tutucu (`IS_KURALI_YAZILMADI`) bırakılır. Tip denetimi, kural yazılıp bu
 * satır silinene kadar hata verir; böylece "TODO" gibi unutulamaz.
 */
import { inputType, isTextual, type Field } from '../../src/fields.ts'
import { q } from '../../src/naming.ts'
import { inputEntry, inputHelpers, readLine } from '../entity/index.ts'

export const PLACEHOLDER = 'IS_KURALI_YAZILMADI'

export interface MessageContext {
  readonly module: { readonly id: string; readonly name: string }
  /** kebab: close-warehouse */
  readonly name: string
  readonly pascal: string
  readonly camel: string
  /** depo.close-warehouse.v1 */
  readonly message: string
  readonly kind: 'command' | 'query'
  /** null: açıkça public */
  readonly permission: string | null
  readonly fields: readonly Field[]
  /** Tablo arayüzü (DepoTables) ve application/ altındaki dosyası (tables.ts ya da rows.ts) */
  readonly tablesType: string
  readonly tablesFile: string
}

const inputTypeName = (c: MessageContext) => `${c.pascal}Input`
const resultTypeName = (c: MessageContext) => `${c.pascal}Result`

export function messageContract(c: MessageContext): string {
  const input = c.fields.length
    ? `export interface ${inputTypeName(c)} {
${c.fields.map((f) => `  readonly ${f.name}${f.required ? '' : '?'}: ${inputType(f)}`).join('\n')}
}`
    : `export type ${inputTypeName(c)} = Record<string, never>`
  const result =
    c.kind === 'command'
      ? `export type ${resultTypeName(c)} = void`
      : `/** Sorgunun döndürdüğü biçim; ihtiyaca göre daraltın. */
export type ${resultTypeName(c)} = Record<string, unknown>`
  const define = c.kind === 'command' ? 'defineCommand' : 'defineQuery'
  return `/** ${c.module.name} · ${c.message} sözleşmesi (üreten: atlas make:${c.kind}). */
import { ${define} } from '@atlas/sdk'

${input}

${result}

/** ${c.permission ? `İzin: ${c.permission}` : 'Açık (public): oturum gerektirmez.'} */
export const ${c.pascal} = ${define}<${inputTypeName(c)}, ${resultTypeName(c)}>(${q(c.message)})
`
}

export function messageHandler(c: MessageContext): string {
  const Reg = c.kind === 'command' ? 'CommandHandlerRegistration' : 'QueryHandlerRegistration'
  const access = c.permission ? `{ permission: ${q(c.permission)} }` : '{ public: true }'
  const reads = c.fields.map(readLine).join('\n      ')
  const value = c.fields.length
    ? `{\n        ${c.fields.map((f) => inputEntry(f)).join(',\n        ')},\n      }`
    : '{}'
  const helpers = inputHelpers(c.fields)
  return `/**
 * ${c.message} işleyicisi (üreten: atlas make:${c.kind}). Doğrulama hazırdır; iş kuralını siz yazarsınız.
 */
import { ${c.fields.some((f) => f.type === 'relation') ? 'ID, ' : ''}InputReader, type ${Reg} } from '@atlas/sdk'
import { ${c.pascal}, type ${inputTypeName(c)}, type ${resultTypeName(c)} } from '../../contracts/index.ts'
import type { ${c.tablesType} } from '../${c.tablesFile}'
${helpers.length ? `\n${helpers.join('\n')}\n` : ''}
export function ${c.camel}Handler(t: ${c.tablesType}): ${Reg}<${inputTypeName(c)}, ${resultTypeName(c)}> {
  return {
    ${c.kind}: ${c.pascal},
    access: ${access},
    validate(input) {
      const r = new InputReader(input)
      ${reads ? `${reads}\n      ` : ''}r.done()
      return ${value} as ${inputTypeName(c)}
    },
    async handle(input, ctx) {
      // Builder iş kuralını üretmez. Bu satır bilerek derlenmez: kuralı yazın ve satırı silin.
      return ${PLACEHOLDER}({ input, ctx, t })
    },
  }
}
`
}

/** Doğrulama için geçerli örnek değer. */
function sample(f: Field): string {
  switch (f.type) {
    case 'code':
      return q('A-01')
    case 'bool':
      return 'true'
    case 'int':
      return '3'
    case 'date':
      return q('2026-01-31')
    case 'decimal':
    case 'money':
      return q('12.5')
    case 'select':
      return q(f.options![0]!.value)
    case 'relation':
      return q('kayit-1')
    default:
      return q(`Örnek ${f.label}`)
  }
}

export function messageTest(c: MessageContext): string {
  const valid = `{ ${c.fields.map((f) => `${f.name}: ${sample(f)}`).join(', ')} }`
  const required = c.fields.filter((f) => f.required && f.type !== 'bool')
  return `/** ${c.message} girdi doğrulaması (üreten: atlas make:${c.kind}). */
import { describe, expect, it } from 'vitest'
import { ${c.camel}Handler } from '../../application/${c.kind === 'command' ? 'commands' : 'queries'}/${c.name}.ts'

const handler = ${c.camel}Handler({} as never)
const validate = (input: unknown) => handler.validate!(input)

describe(${q(c.message)}, () => {
  it('${c.permission ? `izin ister: ${c.permission}` : 'açıkça public'}', () => {
    expect(handler.access).toEqual(${c.permission ? `{ permission: ${q(c.permission)} }` : '{ public: true }'})
  })

  it('geçerli girdiyi kabul eder, bilinmeyen alanı reddeder', () => {
    expect(() => validate(${valid})).not.toThrow()
    expect(() => validate({ ...${valid}, bilinmeyen: 1 })).toThrow()
  })
${
  required.length
    ? `
  it('zorunlu alanlar boşsa reddeder', () => {
    expect(() => validate({})).toThrow()
  })
`
    : ''
}})
`
}

// --- Olay ---------------------------------------------------------------------------------------

export interface EventContext {
  readonly module: { readonly id: string; readonly name: string }
  /** kebab: warehouse-closed */
  readonly name: string
  /** WarehouseClosedV1 */
  readonly pascal: string
  /** depo.warehouse-closed.v1 */
  readonly event: string
  readonly fields: readonly Field[]
}

function payloadCheck(f: Field): string {
  const t = f.type === 'bool' ? 'boolean' : f.type === 'int' ? 'number' : 'string'
  if (f.type === 'select') {
    const known = `[${f.options!.map((o) => q(o.value)).join(', ')}].includes(v.${f.name} as string)`
    return `  if (${f.required ? '' : `v.${f.name} !== undefined && `}!${known}) throw new Error(${q(`${f.name} listedeki değerlerden biri olmalı`)})`
  }
  const nonEmpty = f.required && (isTextual(f) || f.type === 'relation') ? ` || v.${f.name}.length === 0` : ''
  const message = `${f.name} ${t === 'string' ? (nonEmpty ? 'boş olmayan metin' : 'metin') : t === 'number' ? 'sayı' : 'mantıksal değer'} olmalı`
  return f.required
    ? `  if (typeof v.${f.name} !== '${t}'${nonEmpty}) throw new Error(${q(message)})`
    : `  if (v.${f.name} !== undefined && typeof v.${f.name} !== '${t}') throw new Error(${q(message)})`
}

export function eventContract(c: EventContext): string {
  return `/**
 * Integration event sözleşmesi: ${c.event} (üreten: atlas make:event; Mimari Kitapçık 4.4, 6.3).
 * Geriye uyumlu alan ekleme aynı sürümde kalır; uyumsuz değişiklik v2 ister.
 */
import { defineEvent } from '@atlas/sdk'

export interface ${c.pascal}Payload {
${c.fields.map((f) => `  readonly ${f.name}${f.required ? '' : '?'}: ${inputType(f)}`).join('\n')}
}

export const ${c.pascal} = defineEvent<${c.pascal}Payload>(${q(c.event)})

/** Yayımlayanın şeması: yayım anında uygulanır ve tüketici sözleşme testlerinde kaynaktır. */
export function parse${c.pascal}(payload: unknown): ${c.pascal}Payload {
  const v = (payload ?? {}) as Partial<${c.pascal}Payload>
${c.fields.map(payloadCheck).join('\n')}
  return {
    ${c.fields.map((f) => (f.required ? `${f.name}: v.${f.name}!` : `...(v.${f.name} !== undefined ? { ${f.name}: v.${f.name} } : {})`)).join(',\n    ')},
  }
}
`
}

export function eventTest(c: EventContext): string {
  const valid = `{ ${c.fields.map((f) => `${f.name}: ${sample(f)}`).join(', ')} }`
  const first = c.fields.find((f) => f.required)
  return `/** ${c.event} sözleşme testi (üreten: atlas make:event). */
import { describe, expect, it } from 'vitest'
import { parse${c.pascal} } from '../../contracts/events/${c.name}.v1.ts'

describe(${q(c.event)}, () => {
  it('geçerli yükü olduğu gibi döner', () => {
    expect(parse${c.pascal}(${valid})).toEqual(${valid})
  })
${
  first
    ? `
  it('eksik zorunlu alanı reddeder', () => {
    expect(() => parse${c.pascal}({ ...${valid}, ${first.name}: undefined })).toThrow()
  })
`
    : ''
}})
`
}

// --- Migration ----------------------------------------------------------------------------------

export function emptyMigration(module: { id: string; name: string }, title: string): string {
  return `-- ${module.id} · ${title} (üreten: atlas make:migration)
-- Kurallar (Mimari Kitapçık 5.7, 7.3): yalnızca "${module.id}_" önekli tablolara dokunun; yeni tabloyu
-- module.json data.tables listesine ekleyin; şirket kapsamlı tabloda company_id TEXT NOT NULL ve
-- company_id ile başlayan bir indeks olsun. Taşınabilir türler: TEXT, INTEGER. Denetim: atlas module:validate
`
}
