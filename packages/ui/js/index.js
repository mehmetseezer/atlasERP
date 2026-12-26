/**
 * @atlas/ui — browser entrypoint.
 *
 * Wires Turbo + Alpine.js + SortableJS (PDF v2.1, Bölüm 14) and registers every
 * client behavior used by the Edge partials in ../views. Each behavior lives in
 * its own file; this module only decides the registration order, which mirrors
 * the legacy resources/js/app.js exactly.
 */
import '@hotwired/turbo'
import Alpine from 'alpinejs'
import focus from '@alpinejs/focus'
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
import { registerDataGrid } from './components/data_grid.js'
import { registerLookup } from './components/lookup.js'
import { registerDatePicker } from './components/date_picker.js'
import { registerKanbanBoard } from './components/kanban_board.js'
import { registerGanttTimeline } from './components/gantt_timeline.js'
import { registerListFactbox } from './components/list_factbox.js'
import { registerModuleBuilder } from './components/module_builder.js'
import { registerPageBuilder } from './components/page_builder.js'
import { registerLineRows } from './components/line_rows.js'
import { registerHomeEditor } from './components/home_editor.js'
import { registerPosTerminal } from './components/pos_terminal.js'
import { installPageScripts } from './modules/page_scripts.js'
import { installShowWhen } from './modules/show_when.js'
import { installBulkSelect } from './modules/bulk_select.js'
import { installAccessEditor } from './modules/access_editor.js'
import { installRestartWatch } from './modules/restart_watch.js'
import { installTurboHooks } from './lifecycle/turbo_hooks.js'
import { installSubmitGuard } from './lifecycle/submit_guard.js'

window.Alpine = Alpine
Alpine.plugin(focus)
window.Sortable = Sortable

// Global window helpers used from inline Edge markup
installIconResolver()
installCsvExport()
installKanbanDnd()
installScheduleDnd()
installShareLink()

// Legacy modules
initFluentConfirmDialog()
initWorkspaceTabs(Alpine)

// Alpine stores
registerUiStore(Alpine)
registerToastStore(Alpine)
initRealtime(Alpine)

// Alpine components (x-data="…")
registerDataGrid(Alpine)
registerLookup(Alpine)
registerDatePicker(Alpine)
registerKanbanBoard(Alpine)
registerGanttTimeline(Alpine)
registerListFactbox(Alpine)
registerModuleBuilder(Alpine)
registerPageBuilder(Alpine)
registerLineRows(Alpine)
registerPosTerminal(Alpine)
registerHomeEditor(Alpine)

registerLoadingStore(Alpine)

// Document-level lifecycle
installTurboHooks(Alpine)
installSubmitGuard(Alpine)
installPageScripts()
installShowWhen()
installBulkSelect()
installAccessEditor()
installRestartWatch()

Alpine.start()
