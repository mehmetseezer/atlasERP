import { __ } from '../lib/i18n.js'

/**
 * Dosya yükleme alanı (views/components/file_drop.edge): sürükle bırak, boyut denetimi ve seçilince gönderme.
 * Denetim yalnızca erken uyarıdır; dosyanın türüne ve içeriğine sunucu karar verir.
 */

/** Seçilen dosyalar gönderilemeyecekse nedeni. İstek toplamı da sınırlıdır: sunucu iki dosya sınırı kadar kabul eder. */
export function rejectionOf(files, maxMb) {
  const limit = maxMb * 1024 * 1024
  const large = files.find((f) => f.size > limit)
  if (large) return __('{name} çok büyük (en fazla {max} MB).', { name: large.name, max: maxMb })
  if (files.reduce((sum, f) => sum + f.size, 0) > limit * 2) return __('Dosyaların toplamı çok büyük; tek seferde en çok {max} MB seçin.', { max: maxMb * 2 })
  return ''
}

/** `accept` listesine uyan dosyalar: seçme penceresi bunu kendisi süzer, sürükle bırak süzmez. */
export function acceptedBy(files, accept) {
  const types = accept.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean)
  if (!types.length) return files
  return files.filter((f) => types.some((t) => (t.startsWith('.') ? f.name.toLowerCase().endsWith(t) : t.endsWith('/*') ? f.type.startsWith(t.slice(0, -1)) : f.type === t)))
}

function update(input) {
  const drop = input.closest('[data-file-drop]')
  const files = [...input.files]
  const error = rejectionOf(files, Number(drop.dataset.maxMb))
  const status = drop.querySelector('[data-drop-status]')
  const message = drop.parentElement.querySelector('[data-drop-error]')
  message.textContent = error
  message.hidden = !error
  status.hidden = Boolean(error) || !files.length
  if (error) {
    input.value = ''
    return
  }
  if (!files.length) return
  const names = files.length === 1 ? files[0].name : __('{count} dosya', { count: files.length })
  const auto = 'auto' in drop.dataset
  status.textContent = auto ? __('{names} yükleniyor…', { names }) : names
  drop.classList.toggle('is-busy', auto)
  if (auto) input.form.requestSubmit()
}

export function installFileDrop() {
  const dropOf = (event) => event.target.closest?.('[data-file-drop]')
  const carriesFiles = (event) => event.dataTransfer?.types.includes('Files')

  document.addEventListener('change', (event) => {
    if (event.target.matches?.('[data-file-drop] input[type="file"]')) update(event.target)
  })
  document.addEventListener('dragover', (event) => {
    const drop = dropOf(event)
    for (const el of document.querySelectorAll('[data-file-drop].is-over')) if (el !== drop) el.classList.remove('is-over')
    if (!drop || !carriesFiles(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    drop.classList.add('is-over')
  })
  document.addEventListener('dragleave', (event) => {
    const drop = dropOf(event)
    if (drop && !drop.contains(event.relatedTarget)) drop.classList.remove('is-over')
  })
  document.addEventListener('drop', (event) => {
    const drop = dropOf(event)
    if (!drop || !carriesFiles(event)) return
    event.preventDefault()
    drop.classList.remove('is-over')
    const input = drop.querySelector('input[type="file"]')
    const dropped = [...event.dataTransfer.files]
    const accepted = acceptedBy(dropped, input.accept).slice(0, input.multiple ? undefined : 1)
    if (!accepted.length) {
      const message = drop.parentElement.querySelector('[data-drop-error]')
      message.textContent = __('Bu dosya türü buraya yüklenemez.')
      message.hidden = false
      return
    }
    const chosen = new DataTransfer()
    for (const file of accepted) chosen.items.add(file)
    input.files = chosen.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
