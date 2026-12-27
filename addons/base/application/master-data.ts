import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { auditDiff, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ConvertQuantity,
  CreateBank,
  CreateTaxOffice,
  CreateUom,
  GetUom,
  ListBanks,
  ListCities,
  ListCountries,
  ListDistricts,
  GetTaxOffice,
  ListTaxOffices,
  ListUomCategories,
  ListUoms,
  UpdateBank,
  UpdateTaxOffice,
  UpdateUom,
  type BankDto,
  type BankInput,
  type CityDto,
  type CountryDto,
  type DistrictDto,
  type TaxOfficeDto,
  type TaxOfficeInput,
  type UomCategoryDto,
  type UomDto,
  type UomInput,
  type UomUpdateInput,
} from '../contracts/index.ts'
import { convertQuantity } from '../domain/uom.ts'
import type { BankRow, MasterDataTables, TaxOfficeRow, UomCategoryRow, UomRow } from './ports/master-data-store.ts'
import { ID, InputReader } from './validate.ts'

/** Genel ana veri handler'larının bağımlılıkları (composition root'ta kurulur). */
export interface MasterDataDeps {
  readonly m: MasterDataTables
}

const MANAGE = { permission: 'base.master-data.manage' } as const
/** Referans listeler hassas değildir; her modül ve kullanıcı okuyabilir. Ekranlar ayrıca base.master-data.read ister. */
const REFERENCE = { public: true } as const

const TAX_OFFICE_CODE = /^\d{3,6}$/
const EFT_CODE = /^\d{4}$/
const SWIFT = /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/i
const UOM_CODE = /^[A-Z0-9]{1,3}$/i
const CITY_CODE = /^[A-Z]{2}-[0-9A-Z]{1,3}$/
const COUNTRY_CODE = /^[A-Z]{2}$/
const DECIMAL = /^-?\d+(\.\d+)?$/

const flag = (v: unknown) => v === true || v === 'true' || v === '1'
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

const taxOfficeNotFound = (id: string) => new NotFoundError(__('Vergi dairesi bulunamadı.'), { details: { id } })
const bankNotFound = (id: string) => new NotFoundError(__('Banka bulunamadı.'), { details: { id } })
const uomNotFound = (code: string) => new NotFoundError(__('Ölçü birimi bulunamadı: {code}', { code }), { details: { code } })

// --- Eşleme ------------------------------------------------------------------------------

async function cityNames(deps: MasterDataDeps): Promise<Map<string, string>> {
  return new Map((await deps.m.cities.find({})).map((c) => [c.code, c.name]))
}

function toTaxOfficeDto(r: TaxOfficeRow, cities: Map<string, string>): TaxOfficeDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    cityCode: r.city_code,
    cityName: cities.get(r.city_code) ?? '',
    isActive: r.is_active === 1,
    version: r.version,
  }
}

function toBankDto(r: BankRow): BankDto {
  return {
    id: r.id,
    eftCode: r.eft_code,
    name: r.name,
    swift: r.swift,
    isActive: r.is_active === 1,
    version: r.version,
  }
}

function toCategoryDto(r: UomCategoryRow): UomCategoryDto {
  return { code: r.code, name: r.name, isConvertible: r.is_convertible === 1 }
}

function toUomDto(r: UomRow, categories: Map<string, UomCategoryRow>): UomDto {
  return {
    code: r.code,
    categoryCode: r.category_code,
    categoryName: categories.get(r.category_code)?.name ?? r.category_code,
    name: r.name,
    symbol: r.symbol,
    factor: { numerator: r.factor_numerator, denominator: r.factor_denominator },
    isReference: r.is_reference === 1,
    rounding: r.rounding,
    isActive: r.is_active === 1,
    version: r.version,
  }
}

async function categoryMap(deps: MasterDataDeps): Promise<Map<string, UomCategoryRow>> {
  return new Map((await deps.m.uomCategories.find({})).map((c) => [c.code, c]))
}

// --- Doğrulama ---------------------------------------------------------------------------

function readTaxOffice(r: InputReader): TaxOfficeInput {
  const code =
    r.text('code', { required: true, max: 6, pattern: TAX_OFFICE_CODE, patternMessage: __('3–6 haneli rakam olmalı') }) ??
    ''
  const name = r.text('name', { required: true, max: 120 }) ?? ''
  const cityCode = r.text('cityCode', { max: 6, pattern: CITY_CODE, patternMessage: __('geçerli bir il kodu değil') })
  const isActive = r.bool('isActive')
  return {
    code,
    name,
    ...(cityCode !== undefined ? { cityCode } : {}),
    ...(isActive !== undefined ? { isActive } : {}),
  }
}

function readBank(r: InputReader): BankInput {
  const eftCode =
    r.text('eftCode', { required: true, max: 4, pattern: EFT_CODE, patternMessage: __('4 haneli rakam olmalı') }) ?? ''
  const name = r.text('name', { required: true, max: 120 }) ?? ''
  const swift = r.text('swift', {
    max: 11,
    pattern: SWIFT,
    patternMessage: __('8 ya da 11 karakterlik SWIFT/BIC kodu olmalı'),
  })
  const isActive = r.bool('isActive')
  return {
    eftCode,
    name,
    ...(swift !== undefined ? { swift: swift.toUpperCase() } : {}),
    ...(isActive !== undefined ? { isActive } : {}),
  }
}

async function assertCity(deps: MasterDataDeps, cityCode: string | undefined): Promise<void> {
  if (cityCode && !(await deps.m.cities.findOne({ code: cityCode }))) {
    throw new ValidationError(__('Geçersiz il.'), [{ path: 'cityCode', message: __('tanımlı bir il değil') }])
  }
}

// --- Komutlar ----------------------------------------------------------------------------

export function masterDataCommandHandlers(deps: MasterDataDeps) {
  const createTaxOffice: CommandHandlerRegistration<TaxOfficeInput, TaxOfficeDto> = {
    command: CreateTaxOffice,
    access: MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const value = readTaxOffice(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      if (await deps.m.taxOffices.findOne({ code: input.code })) {
        throw new ConflictError(__('{code} kodlu bir vergi dairesi zaten var.', { code: input.code }))
      }
      await assertCity(deps, input.cityCode)
      const now = ctx.now().toISOString()
      const row: TaxOfficeRow = {
        id: ctx.newId(),
        code: input.code,
        name: input.name,
        city_code: input.cityCode ?? '',
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.m.taxOffices.insert(row)
      ctx.audit.resource('tax-office', row.id)
      return toTaxOfficeDto(row, await cityNames(deps))
    },
  }

  const updateTaxOffice: CommandHandlerRegistration<TaxOfficeInput & { id: string; version: number }, TaxOfficeDto> = {
    command: UpdateTaxOffice,
    access: MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readTaxOffice(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await deps.m.taxOffices.findOne({ id: input.id })
      if (!before) throw taxOfficeNotFound(input.id)
      const clash = await deps.m.taxOffices.findOne({ code: input.code })
      if (clash && clash.id !== input.id) throw new ConflictError(__('{code} kodlu bir vergi dairesi zaten var.', { code: input.code }))
      await assertCity(deps, input.cityCode)
      const patch = {
        code: input.code,
        name: input.name,
        city_code: input.cityCode ?? before.city_code,
        is_active: input.isActive === undefined ? before.is_active : input.isActive ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      const version = await deps.m.taxOffices.updateVersioned({ id: input.id }, input.version, patch)
      ctx.audit.resource(
        'tax-office',
        input.id,
        auditDiff(before, { ...before, ...patch }, ['code', 'name', 'city_code', 'is_active'])
      )
      return toTaxOfficeDto({ ...before, ...patch, version }, await cityNames(deps))
    },
  }

  const createBank: CommandHandlerRegistration<BankInput, BankDto> = {
    command: CreateBank,
    access: MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const value = readBank(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      if (await deps.m.banks.findOne({ eft_code: input.eftCode })) {
        throw new ConflictError(__('{eftCode} EFT kodlu bir banka zaten var.', { eftCode: input.eftCode }))
      }
      const now = ctx.now().toISOString()
      const row: BankRow = {
        id: ctx.newId(),
        eft_code: input.eftCode,
        name: input.name,
        swift: input.swift ?? '',
        is_active: input.isActive === false ? 0 : 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.m.banks.insert(row)
      ctx.audit.resource('bank', row.id)
      return toBankDto(row)
    },
  }

  const updateBank: CommandHandlerRegistration<BankInput & { id: string; version: number }, BankDto> = {
    command: UpdateBank,
    access: MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readBank(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await deps.m.banks.findOne({ id: input.id })
      if (!before) throw bankNotFound(input.id)
      const clash = await deps.m.banks.findOne({ eft_code: input.eftCode })
      if (clash && clash.id !== input.id) throw new ConflictError(__('{eftCode} EFT kodlu bir banka zaten var.', { eftCode: input.eftCode }))
      const patch = {
        eft_code: input.eftCode,
        name: input.name,
        swift: input.swift ?? before.swift,
        is_active: input.isActive === undefined ? before.is_active : input.isActive ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      const version = await deps.m.banks.updateVersioned({ id: input.id }, input.version, patch)
      ctx.audit.resource(
        'bank',
        input.id,
        auditDiff(before, { ...before, ...patch }, ['eft_code', 'name', 'swift', 'is_active'])
      )
      return toBankDto({ ...before, ...patch, version })
    },
  }

  const createUom: CommandHandlerRegistration<UomInput, UomDto> = {
    command: CreateUom,
    access: MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const code =
        r.text('code', { required: true, max: 3, pattern: UOM_CODE, patternMessage: __('en çok 3 harf ya da rakam') }) ?? ''
      const categoryCode = r.text('categoryCode', { required: true, max: 20, pattern: ID }) ?? ''
      const name = r.text('name', { required: true, max: 60 }) ?? ''
      const symbol = r.text('symbol', { max: 12 })
      const factorNumerator = r.int('factorNumerator', { required: true, min: 1, max: 1_000_000_000 }) ?? 1
      const factorDenominator = r.int('factorDenominator', { required: true, min: 1, max: 1_000_000_000 }) ?? 1
      const rounding = r.int('rounding', { min: 0, max: 6 })
      r.done()
      return {
        code: code.toUpperCase(),
        categoryCode,
        name,
        factorNumerator,
        factorDenominator,
        ...(symbol !== undefined ? { symbol } : {}),
        ...(rounding !== undefined ? { rounding } : {}),
      }
    },
    async handle(input, ctx) {
      if (await deps.m.uoms.findOne({ code: input.code })) {
        throw new ConflictError(__('{code} kodlu bir ölçü birimi zaten var.', { code: input.code }))
      }
      const categories = await categoryMap(deps)
      const category = categories.get(input.categoryCode)
      if (!category)
        throw new ValidationError(__('Geçersiz kategori.'), [{ path: 'categoryCode', message: __('tanımlı değil') }])
      if (category.is_convertible === 0 && (input.factorNumerator !== 1 || input.factorDenominator !== 1)) {
        throw new ValidationError(__('Bu kategoride oran tanımlanmaz.'), [
          { path: 'factorNumerator', message: __('{name} birimlerinin oranı 1 olmalı', { name: category.name }) },
        ])
      }
      const now = ctx.now().toISOString()
      const row: UomRow = {
        code: input.code,
        category_code: input.categoryCode,
        name: input.name,
        symbol: input.symbol ?? '',
        factor_numerator: input.factorNumerator,
        factor_denominator: input.factorDenominator,
        is_reference: 0,
        rounding: input.rounding ?? 0,
        is_active: 1,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await deps.m.uoms.insert(row)
      ctx.audit.resource('uom', row.code)
      return toUomDto(row, categories)
    },
  }

  const updateUom: CommandHandlerRegistration<UomUpdateInput, UomDto> = {
    command: UpdateUom,
    access: MANAGE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const code = r.text('code', { required: true, max: 3, pattern: UOM_CODE }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const name = r.text('name', { max: 60 })
      const symbol = r.text('symbol', { max: 12 })
      const rounding = r.int('rounding', { min: 0, max: 6 })
      const isActive = r.bool('isActive')
      if (name === '') r.issues.push({ path: 'name', message: __('zorunlu') })
      r.done()
      return {
        code: code.toUpperCase(),
        version,
        ...(name !== undefined ? { name } : {}),
        ...(symbol !== undefined ? { symbol } : {}),
        ...(rounding !== undefined ? { rounding } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
      }
    },
    async handle(input, ctx) {
      const before = await deps.m.uoms.findOne({ code: input.code })
      if (!before) throw uomNotFound(input.code)
      if (input.isActive === false && before.is_reference === 1) {
        throw new ConflictError(__('Kategorinin referans birimi pasife alınamaz.'))
      }
      const patch = {
        name: input.name ?? before.name,
        symbol: input.symbol ?? before.symbol,
        rounding: input.rounding ?? before.rounding,
        is_active: input.isActive === undefined ? before.is_active : input.isActive ? 1 : 0,
        updated_at: ctx.now().toISOString(),
      }
      const version = await deps.m.uoms.updateVersioned({ code: input.code }, input.version, patch)
      ctx.audit.resource(
        'uom',
        input.code,
        auditDiff(before, { ...before, ...patch }, ['name', 'symbol', 'rounding', 'is_active'])
      )
      return toUomDto({ ...before, ...patch, version }, await categoryMap(deps))
    },
  }

  return [createTaxOffice, updateTaxOffice, createBank, updateBank, createUom, updateUom]
}

// --- Sorgular ----------------------------------------------------------------------------

export function masterDataQueryHandlers(deps: MasterDataDeps) {
  const listCountries: QueryHandlerRegistration<Record<string, never>, CountryDto[]> = {
    query: ListCountries,
    access: REFERENCE,
    requiresCompany: false,
    async handle() {
      const rows = await deps.m.countries.find({ is_active: 1 }, { orderBy: [['name', 'asc']] })
      return rows.map((r) => ({ code: r.code, alpha3: r.alpha3, numericCode: r.numeric_code, name: r.name }))
    },
  }

  const listCities: QueryHandlerRegistration<{ countryCode?: string }, CityDto[]> = {
    query: ListCities,
    access: REFERENCE,
    requiresCompany: false,
    async handle(input) {
      const countryCode = text(input?.countryCode).toUpperCase() || 'TR'
      if (!COUNTRY_CODE.test(countryCode)) return []
      const rows = await deps.m.cities.find(
        { country_code: countryCode, is_active: 1 },
        { orderBy: [['plate_code', 'asc']] }
      )
      return rows.map((r) => ({ code: r.code, countryCode: r.country_code, plateCode: r.plate_code, name: r.name }))
    },
  }

  const listDistricts: QueryHandlerRegistration<{ cityCode: string }, DistrictDto[]> = {
    query: ListDistricts,
    access: REFERENCE,
    requiresCompany: false,
    async handle(input) {
      const cityCode = text(input?.cityCode).toUpperCase()
      if (!CITY_CODE.test(cityCode)) return []
      const rows = await deps.m.districts.find({ city_code: cityCode, is_active: 1 }, { orderBy: [['id', 'asc']] })
      return rows.map((r) => ({ id: r.id, cityCode: r.city_code, name: r.name }))
    },
  }

  const listTaxOffices: QueryHandlerRegistration<{ cityCode?: string; includeInactive?: boolean }, TaxOfficeDto[]> = {
    query: ListTaxOffices,
    access: REFERENCE,
    requiresCompany: false,
    async handle(input) {
      const cityCode = text(input?.cityCode).toUpperCase()
      const where = {
        ...(cityCode ? { city_code: cityCode } : {}),
        ...(flag(input?.includeInactive) ? {} : { is_active: 1 }),
      }
      const [rows, cities] = await Promise.all([
        deps.m.taxOffices.find(where, { orderBy: [['name', 'asc']] }),
        cityNames(deps),
      ])
      return rows.map((r) => toTaxOfficeDto(r, cities))
    },
  }

  const getTaxOffice: QueryHandlerRegistration<{ id: string }, TaxOfficeDto> = {
    query: GetTaxOffice,
    access: REFERENCE,
    requiresCompany: false,
    async handle(input) {
      const id = text(input?.id)
      const row = await deps.m.taxOffices.findOne({ id })
      if (!row) throw taxOfficeNotFound(id)
      return toTaxOfficeDto(row, await cityNames(deps))
    },
  }

  const listBanks: QueryHandlerRegistration<{ includeInactive?: boolean }, BankDto[]> = {
    query: ListBanks,
    access: REFERENCE,
    requiresCompany: false,
    async handle(input) {
      const rows = await deps.m.banks.find(flag(input?.includeInactive) ? {} : { is_active: 1 }, {
        orderBy: [['name', 'asc']],
      })
      return rows.map(toBankDto)
    },
  }

  const listUomCategories: QueryHandlerRegistration<Record<string, never>, UomCategoryDto[]> = {
    query: ListUomCategories,
    access: REFERENCE,
    requiresCompany: false,
    async handle() {
      return (await deps.m.uomCategories.find({}, { orderBy: [['sequence', 'asc']] })).map(toCategoryDto)
    },
  }

  const listUoms: QueryHandlerRegistration<{ categoryCode?: string; includeInactive?: boolean }, UomDto[]> = {
    query: ListUoms,
    access: REFERENCE,
    requiresCompany: false,
    async handle(input) {
      const categoryCode = text(input?.categoryCode)
      const where = {
        ...(categoryCode ? { category_code: categoryCode } : {}),
        ...(flag(input?.includeInactive) ? {} : { is_active: 1 }),
      }
      const categories = await categoryMap(deps)
      const rows = await deps.m.uoms.find(where)
      const order = (r: UomRow) => categories.get(r.category_code)?.sequence ?? 999
      return rows
        .sort((a, b) => order(a) - order(b) || b.is_reference - a.is_reference || a.name.localeCompare(b.name, 'tr'))
        .map((r) => toUomDto(r, categories))
    },
  }

  const getUom: QueryHandlerRegistration<{ code: string }, UomDto> = {
    query: GetUom,
    access: REFERENCE,
    requiresCompany: false,
    async handle(input) {
      const code = text(input?.code).toUpperCase()
      const row = UOM_CODE.test(code) ? await deps.m.uoms.findOne({ code }) : undefined
      if (!row) throw uomNotFound(code)
      return toUomDto(row, await categoryMap(deps))
    },
  }

  const convert: QueryHandlerRegistration<
    { quantity: string; from: string; to: string },
    { quantity: string; unit: string; scale: number }
  > = {
    query: ConvertQuantity,
    access: REFERENCE,
    requiresCompany: false,
    validate(input) {
      const r = new InputReader(input)
      const quantity =
        r.text('quantity', { required: true, max: 40, pattern: DECIMAL, patternMessage: __('ondalık sayı olmalı') }) ?? ''
      const from = r.text('from', { required: true, max: 3, pattern: UOM_CODE }) ?? ''
      const to = r.text('to', { required: true, max: 3, pattern: UOM_CODE }) ?? ''
      r.done()
      return { quantity, from: from.toUpperCase(), to: to.toUpperCase() }
    },
    async handle(input) {
      const [from, to] = await Promise.all([
        deps.m.uoms.findOne({ code: input.from }),
        deps.m.uoms.findOne({ code: input.to }),
      ])
      if (!from) throw uomNotFound(input.from)
      if (!to) throw uomNotFound(input.to)
      const category = await deps.m.uomCategories.findOne({ code: from.category_code })
      const factor = (r: UomRow) => ({
        code: r.code,
        categoryCode: r.category_code,
        numerator: r.factor_numerator,
        denominator: r.factor_denominator,
        rounding: r.rounding,
      })
      const result = convertQuantity(input.quantity, factor(from), factor(to), {
        convertible: category?.is_convertible === 1,
      })
      return { quantity: result.toDecimalString(), unit: result.unit, scale: result.scale }
    },
  }

  return [
    listCountries,
    listCities,
    listDistricts,
    listTaxOffices,
    getTaxOffice,
    listBanks,
    listUomCategories,
    listUoms,
    getUom,
    convert,
  ]
}
