/**
 * @atlas/ui — browser entrypoint.
 *
 * Wires Turbo + Alpine.js + SortableJS (PDF v2.1, Bölüm 14) and registers every
 * client behavior used by the Edge partials in ../views. Each behavior lives in
 * its own file; this module only decides the registration order, which mirrors
 * the legacy resources/js/app.js exactly.
 */
import * as Turbo from '@hotwired/turbo'
import Alpine from 'alpinejs'
import focus from '@alpinejs/focus'
import morph from '@alpinejs/morph'
import Sortable from 'sortablejs'

import { installIconResolver } from './behaviors/icon_resolver.js'
import { installCsvExport } from './behaviors/csv_export.js'
import { installShareLink } from './behaviors/share_link.js'
import { installKanbanDnd } from './behaviors/kanban_dnd.js'
import { installScheduleDnd } from './behaviors/schedule_dnd.js'
import { initFluentConfirmDialog } from './modules/confirm_dialog.js'
import { initWorkspaceTabs } from './modules/workspace_tabs.js'
import { initRealtime } from './modules/realtime.js'
import { registerUiStore } from './stores/ui.js'
import { registerToastStore } from './stores/toasts.js'
import { registerLoadingStore } from './stores/loading.js'
import { registerChart } from './components/chart.js'
import { registerDataGrid } from './components/data_grid.js'
import { registerGridOptions } from './components/grid_options.js'
import { registerLookup } from './components/lookup.js'
import { registerDatePicker } from './components/date_picker.js'
import { registerModuleNav } from './components/module_nav.js'
import { registerKanbanBoard } from './components/kanban_board.js'
import { registerGanttTimeline } from './components/gantt_timeline.js'
import { registerListFactbox } from './components/list_factbox.js'
import { registerModuleBuilder } from './components/module_builder.js'
import { registerPageBuilder } from './components/page_builder.js'
import { registerQueryDesigner } from './components/query_designer.js'
import { registerTourEditor } from './components/tour_editor.js'
import { registerTranslationEditor } from './components/translation_editor.js'
import { registerProgramBuilder } from './components/program_builder.js'
import { registerLineRows } from './components/line_rows.js'
import { registerHomeEditor } from './components/home_editor.js'
import { registerPosTerminal } from './components/pos_terminal.js'
import { registerScanInput } from './components/scan_input.js'
import { installPageTour } from './modules/page_tour.js'
import { installPageScripts } from './modules/page_scripts.js'
import { installShowWhen } from './modules/show_when.js'
import { installFileDrop } from './modules/file_drop.js'
import { installBulkSelect } from './modules/bulk_select.js'
import { installFormGuard } from './modules/form_guard.js'
import { installGridLayout } from './modules/grid_layout.js'
import { installNotices } from './modules/notices.js'
import { installPageRefresh } from './modules/page_refresh.js'
import { installScrollMemory } from './modules/scroll_memory.js'
import { installShortcuts } from './modules/shortcuts.js'
import { installAccessEditor } from './modules/access_editor.js'
import { installRestartWatch } from './modules/restart_watch.js'
import { installTurboHooks } from './lifecycle/turbo_hooks.js'
import { installSubmitGuard } from './lifecycle/submit_guard.js'

window.Alpine = Alpine
// Yerleşim bunu ilk boyamadan önce ekler; kendi yerleşimini kullanan sayfada burada eklenir (components/chart.css).
document.documentElement.classList.add('js')
Turbo.config.drive.progressBarDelay = 150
Alpine.plugin(focus)
Alpine.plugin(morph)
window.Sortable = Sortable

// Global window helpers used from inline Edge markup
installIconResolver()
installCsvExport()
installKanbanDnd()
installScheduleDnd()
installShareLink()

// Onay penceresinden önce kurulur: kaydedilmemiş değişiklik sorusu, formun kendi onayından önce gelir.
installFormGuard(Alpine)

// Legacy modules
initFluentConfirmDialog()
initWorkspaceTabs(Alpine)

// Alpine stores
registerUiStore(Alpine)
registerToastStore(Alpine)
initRealtime(Alpine)

// Alpine components (x-data="…")
registerChart(Alpine)
registerDataGrid(Alpine)
registerGridOptions(Alpine)
registerLookup(Alpine)
registerDatePicker(Alpine)
registerModuleNav(Alpine)
registerKanbanBoard(Alpine)
registerGanttTimeline(Alpine)
registerListFactbox(Alpine)
registerModuleBuilder(Alpine)
registerPageBuilder(Alpine)
registerQueryDesigner(Alpine)
registerProgramBuilder(Alpine)
registerTourEditor(Alpine)
registerTranslationEditor(Alpine)
registerLineRows(Alpine)
registerPosTerminal(Alpine)
registerScanInput(Alpine)
registerHomeEditor(Alpine)

registerLoadingStore(Alpine)
installPageTour(Alpine)

// Document-level lifecycle
installTurboHooks(Alpine)
installSubmitGuard(Alpine)
installPageScripts()
installShowWhen()
installFileDrop()
installBulkSelect()
installGridLayout()
installNotices(Alpine)
installPageRefresh(Alpine, Turbo)
installScrollMemory(Alpine)
installShortcuts()
installAccessEditor()
installRestartWatch()

Alpine.start()
