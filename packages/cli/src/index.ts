/** @atlas/cli — atlas CLI (Bölüm 9) ve module builder üreteçleri (Modül Kitapçığı "Module builder"). */
export { run, parseArgs, type CliIo } from './cli.ts'
export { moduleNew, type ModuleOptions } from './generators/module.ts'
export { makeEntity, type EntityOptions } from './generators/entity.ts'
export { parseFields, FIELD_TYPES, type Field, type FieldType } from './fields.ts'
export { Plan, PlanError } from './plan.ts'
export { makeEvent, makeMessage, makeMigration, makePermission } from './generators/parts.ts'
export { discoverModules, validateModule, CHECK_TITLES, type ModuleReport, type CheckResult } from './validate.ts'
