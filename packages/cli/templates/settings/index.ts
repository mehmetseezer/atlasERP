/**
 * make:settings şablonları: şirket başına tek satırlık ayarlar. Kalıp accounting "Muhasebe
 * parametreleri" ekranıdır; satır ilk kayıtta açılır, o zamana kadar varsayılanlar okunur (version 0).
 */
import { dtoType, isTextual, rowType, sqlColumn, textFormat, type Field } from '../../src/fields.ts'
import { pascal, q } from '../../src/naming.ts'
import { columnValue, formControl, formSections, inputEntry, inputHelpers, literal, readLine, sample } from '../entity/index.ts'

export interface SettingsContext {
  readonly module: { readonly id: string; readonly name: string }
  /** SalesSettings */
  readonly pascal: string
  readonly label: string
  readonly table: string
  readonly permission: string
  readonly fields: readonly Field[]
}

const selects = (c: SettingsContext) => c.fields.filter((f) => f.type === 'select')
const selectType = (c: SettingsContext, f: Field) => `${c.pascal}${pascal(f.name)}`
const optionsName = (c: SettingsContext, f: Field) => `${selectType(c, f)}Options`
const typeOf = (c: SettingsContext, f: Field) => dtoType(f, selectType(c, f))
const query = (c: SettingsContext) => `Get${c.pascal}`
const command = (c: SettingsContext) => `Update${c.pascal}`

/** Hiç kaydedilmemiş ayarın değeri */
function initial(f: Field): string {
  if (f.default) return literal(f, f.default)
  if (f.type === 'bool') return 'false'
  return isTextual(f) ? "''" : 'null'
}

export const migration = (c: SettingsContext) => `-- ${c.module.id} · ${c.label} (üreten: atlas make:settings)
CREATE TABLE ${c.table} (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
${c.fields.map((f) => `  ${sqlColumn(f)},`).join('\n')}
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
-- Şirket başına tek satır
CREATE UNIQUE INDEX ${c.table}_uq ON ${c.table} (company_id);
`

/** Üretilmiş ayarlara eklenen kolonlar (updateSettingsFrom). */
export const alterMigration = (
  c: SettingsContext,
  columns: ReadonlyArray<{ readonly sql: string }>
) => `-- ${c.module.id} · ${c.label}: yeni ayarlar (üreten: atlas make:settings --update)
${columns.map((x) => `ALTER TABLE ${c.table} ADD COLUMN ${x.sql};`).join('\n')}
`

export const contracts = (c: SettingsContext) => `/** ${c.label} (üreten: atlas make:settings). İzin: ${c.permission} */
import { defineCommand, defineQuery } from '@atlas/sdk'

${selects(c)
  .map(
    (f) => `/** ${f.label} seçenekleri */
export const ${optionsName(c, f)} = [
${f.options!.map((o) => `  { value: ${q(o.value)}, label: ${q(o.label)} },`).join('\n')}
] as const
export type ${selectType(c, f)} = (typeof ${optionsName(c, f)})[number]['value']

`
  )
  .join('')}export interface ${c.pascal}Dto {
${c.fields.map((f) => `  /** ${f.label} */\n  readonly ${f.name}: ${typeOf(c, f)}`).join('\n')}
  /** Hiç kaydedilmediyse 0 */
  readonly version: number
}

export const ${query(c)} = defineQuery<Record<string, never>, ${c.pascal}Dto>(${q(`${c.module.id}.get-settings.v1`)})
/** Bütün alanlar birlikte yazılır; eşzamanlı düzenlemeye karşı version zorunludur. */
export const ${command(c)} = defineCommand<
  Partial<{ [K in keyof ${c.pascal}Dto]: NonNullable<${c.pascal}Dto[K]> }> & { readonly version: number },
  ${c.pascal}Dto
>(${q(`${c.module.id}.update-settings.v1`)})
`

export function application(c: SettingsContext): string {
  const helpers = inputHelpers(c.fields)
  const value = (f: Field) =>
    f.type === 'bool'
      ? `row.${f.column} === 1`
      : f.type === 'select'
        ? `row.${f.column} as ${typeOf(c, f)}`
        : `row.${f.column}`
  return `/** ${c.label}: oku ve güncelle (üreten: atlas make:settings). İş kuralları bu dosyaya eklenir. */
import { ConflictError } from '@atlas/kernel'
import {
  InputReader,${c.fields.some(textFormat) ? '\n  TEXT_FORMATS,' : ''}
  type CommandHandlerRegistration,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  ${[query(c), command(c), ...selects(c).map((f) => `type ${selectType(c, f)}`), `type ${c.pascal}Dto`].join(',\n  ')},
} from '../contracts/index.ts'

export type SettingsRow = {
  id: string
  company_id: string
${c.fields.map((f) => `  ${f.column}: ${rowType(f)}`).join('\n')}
  version: number
  updated_at: string
}

const MANAGE = { permission: ${q(c.permission)} } as const
const RESOURCE = ${q(`${c.module.id}.settings`)}
${helpers.length ? `${helpers.join('\n')}\n` : ''}
/** Kaydedilmemiş şirkette geçerli olan değerler */
export const SETTINGS_DEFAULTS: ${c.pascal}Dto = {
${c.fields.map((f) => `  ${f.name}: ${initial(f)},`).join('\n')}
  version: 0,
}

/** Modülün iş kuralları ayarı buradan okur. */
export async function loadSettings(table: ScopedTable<SettingsRow>): Promise<${c.pascal}Dto> {
  const row = await table.findOne({})
  if (!row) return SETTINGS_DEFAULTS
  return {
${c.fields.map((f) => `    ${f.name}: ${value(f)},`).join('\n')}
    version: row.version,
  }
}

type Input = Partial<{ [K in keyof ${c.pascal}Dto]: NonNullable<${c.pascal}Dto[K]> }> & { version: number }

export function readSettingsInput(r: InputReader) {
  ${c.fields.map(readLine).join('\n  ')}
  return {
    ${c.fields.map((f) => inputEntry(f, f.type === 'select' ? selectType(c, f) : undefined)).join(',\n    ')},
  }
}

export const getSettings = (
  table: ScopedTable<SettingsRow>
): QueryHandlerRegistration<Record<string, never>, ${c.pascal}Dto> => ({
  query: ${query(c)},
  access: MANAGE,
  handle: () => loadSettings(table),
})

export function updateSettings(table: ScopedTable<SettingsRow>): CommandHandlerRegistration<Input, ${c.pascal}Dto> {
  return {
    command: ${command(c)},
    access: MANAGE,
    validate(raw) {
      const r = new InputReader(raw)
      const version = r.int('version', { required: true, min: 0 }) ?? 0
      const value = readSettingsInput(r)
      r.done()
      return { ...value, version }
    },
    async handle(raw, ctx) {
      const input = raw as ReturnType<typeof readSettingsInput> & { version: number }
      const row = await table.findOne({})
      if ((row?.version ?? 0) !== input.version)
        throw new ConflictError('Ayarlar siz düzenlerken değişti; sayfayı yenileyin.')
      const values = {
${c.fields.map((f) => `        ${f.column}: ${columnValue({ ...f, required: f.required || isTextual(f) })},`).join('\n')}
        updated_at: ctx.now().toISOString(),
      }
      if (row) await table.updateVersioned({ id: row.id }, input.version, values)
      else await table.insert({ id: ctx.newId(), company_id: ctx.companyId!, ...values, version: 1 })
      ctx.audit.resource(RESOURCE, ctx.companyId!)
      return loadSettings(table)
    },
  }
}
`
}

export function controller(c: SettingsContext): string {
  const formValue = (f: Field) =>
    f.type === 'bool'
      ? `s.${f.name} ? 'true' : ''`
      : f.type === 'int'
        ? `s.${f.name} === null ? '' : String(s.${f.name})`
        : isTextual(f)
          ? `s.${f.name}`
          : `s.${f.name} ?? ''`
  const inputValue = (f: Field) =>
    f.type === 'bool'
      ? `${f.name}: v.${f.name} === 'true'`
      : f.type === 'select'
        ? `...(v.${f.name} ? { ${f.name}: v.${f.name} as ${selectType(c, f)} } : {})`
        : f.type === 'int'
          ? `...(v.${f.name} ? { ${f.name}: Number(v.${f.name}) } : {})`
          : isTextual(f)
            ? `${f.name}: v.${f.name}`
            : `...(v.${f.name} ? { ${f.name}: v.${f.name} } : {})`
  const bools = c.fields.some((f) => f.type === 'bool')
  const texts = c.fields.some((f) => f.type !== 'bool')
  return `/** ${c.module.name} · ${c.label} ekranı (üreten: atlas make:settings). */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ${[query(c), command(c), ...selects(c).flatMap((f) => [optionsName(c, f), `type ${selectType(c, f)}`]), `type ${c.pascal}Dto`].join(',\n  ')},
} from '../../../contracts/index.ts'
import { ${[...(bools ? ['flag'] : []), 'formFailure', ...(texts ? ['str'] : []), 'type FormFailure'].join(', ')} } from '../form-errors.ts'

interface Values {
${c.fields.map((f) => `  ${f.name}: string`).join('\n')}
}

const valuesOf = (s: ${c.pascal}Dto): Values => ({
${c.fields.map((f) => `  ${f.name}: ${formValue(f)},`).join('\n')}
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(${query(c)}, {})
  return respond.view(
    ${q(`${c.module.id}::settings`)},
    {
      values: valuesOf(settings),
      version: settings.version,
      editable: true,
      options: {${selects(c)
        .map((f) => ` ${f.name}: ${optionsName(c, f)},`)
        .join('')} },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: 'Ayarlar kaydedildi.' } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
${c.fields.map((f) => `    ${f.name}: ${f.type === 'bool' ? `flag(ctx.body.${f.name}) ? 'true' : ''` : `str(ctx.body.${f.name}).trim()`},`).join('\n')}
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(${command(c)}, {
      ${c.fields.map(inputValue).join(',\n      ')},
      version,
    })
    return respond.redirect(\`\${ctx.url('settings.show')}?saved=1\`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
`
}

export const view = (c: SettingsContext) => `{{-- ${c.module.name} · ${c.label} (üreten: atlas make:settings) --}}
@let(err = (k) => typeof failure !== 'undefined' && failure && failure.fields[k])
@component('ui::components/layout')
  @!component('ui::components/action_pane', {
    tabs: [{ label: ${q(c.label)}, active: true }],
    groups: [{ caption: 'Kayıt', items: [{ text: 'Kaydet', icon: 'ti ti-device-floppy', variant: 'primary', type: 'submit', form: 'settings-form' }] }]
  })
  @!component('ui::components/page_header', { title: ${q(c.label)}, breadcrumbs: [{ label: ${q(c.module.name)} }, { label: ${q(c.label)} }] })
  @include(${q(`${c.module.id}::partials/_messages`)})
  <form id="settings-form" method="POST" action="{{ links.action }}" data-turbo="false">
    {{ csrfField() }}
    <input type="hidden" name="version" value="{{ version }}" />
    @component('ui::components/accordion', { title: 'Genel', open: true })
      <div class="ax-form-grid">
${formSections(c.fields, c.label, c.label)
  .map(([title, fields]) => `        @component('ui::components/field_group', { title: ${q(title)} })
${fields.map((f) => `          ${formControl(f)}`).join('\n')}
        @end`)
  .join('\n')}
      </div>
    @end
  </form>
@end
`

export const unitTest = (c: SettingsContext) => `/** ${c.label} girdi doğrulaması (üreten: atlas make:settings). */
import { describe, expect, it } from 'vitest'
import { InputReader } from '@atlas/sdk'
import { readSettingsInput, SETTINGS_DEFAULTS } from '../../application/settings.ts'

describe(${q(`${c.module.id} · ayarlar`)}, () => {
  it('geçerli girdiyi kabul eder', () => {
    const r = new InputReader({ ${c.fields.map((f) => `${f.name}: ${sample(f)}`).join(', ')} })
    readSettingsInput(r)
    expect(r.issues).toEqual([])
  })

  it('varsayılanlar kaydedilebilir', () => {
    const r = new InputReader(SETTINGS_DEFAULTS)
    readSettingsInput(r)
    expect(r.issues).toEqual([])
    expect(SETTINGS_DEFAULTS.version).toBe(0)
  })
})
`
