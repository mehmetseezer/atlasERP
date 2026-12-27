/**
 * Yetki yönetimi: bir kullanıcının modül izinleri.
 *
 *   <form data-access-editor>
 *     <div data-access-module>                     bir modülün izinleri
 *       <button data-access-preset="role|none|view|all">
 *       <div data-access-resource>                 aynı kaydın izinleri
 *         <input type="checkbox" data-role="1" data-view="1"> <span data-access-source data-roles="…">
 *
 * Kutu, kullanıcının o işi yapıp yapamayacağını gösterir; rolden farklıysa kaynağı "kişiye özel" yazılır.
 */
import { __ } from '../lib/i18n.js'
const boxesOf = (el) => [...el.querySelectorAll('input[type=checkbox]')]

const PRESETS = {
  role: (box) => box.dataset.role === '1',
  none: () => false,
  view: (box) => box.dataset.view === '1',
  all: () => true,
}

export function applyPreset(module, preset) {
  for (const box of boxesOf(module)) if (!box.disabled) box.checked = PRESETS[preset](box)
}

/** Görüntüleyemediği kaydı düzenleyemez: işlem izni açılınca kaydın görüntüleme izni de açılır. */
export function includeViewing(box) {
  if (!box.checked || box.dataset.view === '1') return
  const view = boxesOf(box.closest('[data-access-resource]')).find((b) => b.value.endsWith('.read'))
  if (view && !view.disabled) view.checked = true
}

export function sourceText(box, roles) {
  const fromRole = box.dataset.role === '1'
  if (box.checked !== fromRole) return box.checked ? __('Kişiye özel verildi') : __('Kişiye özel kapatıldı')
  return fromRole ? __('Rolden: {roles}', { roles }) : ''
}

export function syncModule(module) {
  const boxes = boxesOf(module)
  for (const box of boxes) {
    const source = box.parentElement.querySelector('[data-access-source]')
    if (!box.disabled) source.textContent = sourceText(box, source.dataset.roles)
  }
  const granted = boxes.filter((b) => b.checked)
  const [level, count] = module.closest('.ax-section')?.querySelectorAll('.ax-section__summary b') ?? []
  if (!count) return
  count.textContent = `${granted.length} / ${boxes.length}`
  if (!granted.length) level.textContent = __('Erişim yok')
  else if (granted.length === boxes.length) level.textContent = __('Tam yetki')
  else level.textContent = granted.every((b) => /\.(read|read-all|report|export)$/.test(b.value)) ? __('Görüntüleme') : __('Kısmi')
}

export function installAccessEditor() {
  document.addEventListener('click', ({ target }) => {
    const button = target.closest?.('[data-access-preset]')
    if (!button) return
    const module = button.closest('[data-access-module]')
    applyPreset(module, button.dataset.accessPreset)
    syncModule(module)
  })
  document.addEventListener('change', ({ target }) => {
    const module = target.closest?.('[data-access-module]')
    if (!module) return
    includeViewing(target)
    syncModule(module)
  })
}
