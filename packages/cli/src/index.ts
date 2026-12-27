/** @atlas/cli — atlas CLI (Bölüm 9) ve module builder üreteçleri (Modül Kitapçığı "Module builder"). */
export { run, parseArgs, type CliIo } from './cli.ts'
export { moduleNew, type ModuleOptions } from './generators/module.ts'
export { ICON_COLORS, ICON_SHAPES, isIconColor, isIconShape, moduleIcon } from '../templates/module/icon.ts'
export { contractChoices, makeEntity, makeEntityFrom, moduleLayout, relationChoices, updateEntityFrom, type EntityOptions } from './generators/entity.ts'
export { makeSettings, makeSettingsFrom, updateSettingsFrom, type SettingsOptions } from './generators/settings.ts'
export {
  readDefinition,
  readSettingsDefinition,
  checkDefinition,
  SETTINGS_FILE,
  type EntityDefinition,
  type SettingsDefinition,
  type Seed,
} from './definition.ts'
export { makeToursFrom, toursOf } from './generators/tours.ts'
export { makeTranslationsFrom, TRANSLATIONS_FILE } from './generators/translations.ts'
export { moduleTranslations, platformLocales, type ModuleText } from './i18n/module_catalog.ts'
export { parseFields, FieldSpecError, FIELD_TYPES, type Field, type FieldType } from './fields.ts'
export { teamChoices, type FeaturesInput, type TeamChoice } from './features.ts'
export { NOT_IN_LINES } from './lines.ts'
export { type RelationChoice } from './relations.ts'
export { makePageFrom, pageSources, resolvePageInput, updatePageFrom } from './generators/page.ts'
export { CONTRACT_FIELDS, CONTRACT_RECORDS } from './contract-names.ts'
export { joinedSources, type JoinInput } from './page-joins.ts'
export { PAGE_STYLES } from './page-code.ts'
export { MAX_DEPTH, pageBlocks, pagePath, PROGRESS_COLORS, readPageInput, STAT_COLORS, type PageInput, type SourceChoice } from './pages.ts'
export { diffLines, type DiffLine } from './merge.ts'
export { type Backfill } from './evolve.ts'
export { Plan, PlanError, assertNoConflicts, writeFiles, type PlanAction, type PlannedFile } from './plan.ts'
export { makeEvent, makeMessage, makeMigration, makePermission } from './generators/parts.ts'
export { discoverModules, validateModule, CHECK_TITLES, type ModuleReport, type CheckResult } from './validate.ts'
export { type ContractChoice, type ContractChoices, type ContractLeaf } from './access.ts'
export { inOrder, makeProgram, overviewPage, readProgram, type ProgramInput } from './program.ts'
export { PROGRAM_TEMPLATES, type ProgramTemplate } from '../templates/programs/index.ts'
export { describeModule, moduleMap, type EntitySummary, type ModuleSummary } from './overview.ts'
