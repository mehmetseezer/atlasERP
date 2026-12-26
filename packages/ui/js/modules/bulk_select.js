/**
 * Listede satır seçimi ve toplu işlem (ADR-0023).
 *
 *   <input data-bulk-all>                                       başlıktaki "tümünü seç"
 *   <input data-bulk-pick="approve delete" name="pick_7" value="3">   satır: yapılabilen işlemler ve kaydın sürümü
 *   <button data-bulk-button="approve">                         seçilenlerden en az birinde yapılabiliyorsa açılır
 *   <form data-bulk>                                            gönderilirken seçilen satırlar eklenir
 */
const picks = () => [...document.querySelectorAll('[data-bulk-pick]')]
const checked = () => picks().filter((x) => x.checked)
// Sütun filtresinin gizlediği satır "tümünü seç" ile seçilmez.
const visible = (box) => box.closest('tr')?.style.display !== 'none'

export function syncBulk() {
  const chosen = checked()
  for (const button of document.querySelectorAll('[data-bulk-button]'))
    button.disabled = !chosen.some((x) => x.dataset.bulkPick.split(' ').includes(button.dataset.bulkButton))
  for (const el of document.querySelectorAll('[data-bulk-count]')) el.textContent = String(chosen.length)
  const shown = picks().filter(visible)
  for (const all of document.querySelectorAll('[data-bulk-all]')) {
    all.checked = shown.length > 0 && shown.every((x) => x.checked)
    all.indeterminate = !all.checked && chosen.length > 0
  }
}

export function fillBulkForm(form) {
  for (const old of form.querySelectorAll('[data-bulk-added]')) old.remove()
  for (const box of checked()) {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = box.name
    input.value = box.value
    input.dataset.bulkAdded = ''
    form.append(input)
  }
}

export function installBulkSelect() {
  document.addEventListener('change', ({ target }) => {
    if (target.matches?.('[data-bulk-all]')) for (const box of picks().filter(visible)) box.checked = target.checked
    if (target.matches?.('[data-bulk-all], [data-bulk-pick]')) syncBulk()
  })
  document.addEventListener('submit', ({ target }) => {
    if (target.matches?.('form[data-bulk]')) fillBulkForm(target)
  })
  // Tarayıcı geri dönüşte seçimi hatırlayabilir; düğmeler ona göre açılır.
  for (const event of ['turbo:load', 'turbo:render', 'pageshow']) window.addEventListener(event, syncBulk)
}
