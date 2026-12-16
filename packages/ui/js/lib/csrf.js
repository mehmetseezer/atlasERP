/**
 * CSRF token helper — reads <meta name="csrf-token"> or the _csrf hidden input.
 *
 * Extracted verbatim from the legacy resources/js/app.js.
 */

export function getCsrfToken() {
  const meta = document.querySelector('meta[name="csrf-token"]')
  if (meta && meta.content) return meta.content
  const input = document.querySelector('input[name="_csrf"]')
  return input ? input.value : ''
}
