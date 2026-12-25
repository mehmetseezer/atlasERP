/**
 * Koşullu alanlar: `<fieldset data-when="tür" data-when-in="a,b">` yalnızca aynı formdaki alan bu değerlerden
 * birindeyken görünür. Gizli alan `disabled` olur, gönderilmez; sunucu da boş kaydeder. İlk hâlini sunucu çizer.
 */
export function syncConditions(form) {
  for (const el of form.querySelectorAll('[data-when]')) {
    const by = form.elements.namedItem(el.dataset.when)
    if (!by) continue
    const value = by.type === 'checkbox' ? String(by.checked) : by.value
    const shown = el.dataset.whenIn.split(',').includes(value)
    el.hidden = !shown
    el.disabled = !shown
  }
}

export function installShowWhen() {
  document.addEventListener('change', (event) => {
    const { form } = event.target
    if (form) syncConditions(form)
  })
}
