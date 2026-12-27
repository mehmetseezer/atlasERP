/**
 * Module builder · erişim ve paylaşım: ekip görünürlüğü, izne bağlı alan, listede toplu işlem (ADR-0023) ve kayda
 * bağlı yazışma (ADR-0024). Kurallar sunucudadır; burada yalnızca uygun seçenekler sunulur.
 */
import { __ } from '../lib/i18n.js'
/** Ekip alanı yerine kaydın kendisi */
const SELF = 'id'
const NOT_GUARDED = ['number', 'code', 'secret', 'bool']
const kebab = (name) => name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)

export const sharingState = () => ({
  /** Modülün builder kayıtları: { name, label, links: [kayıt], users: [{ name, label }] } */
  entities: [],
  /** members üyelik kaydının, lead ekip kaydındaki kullanıcı alanının adıdır. */
  team: { on: false, existing: false, field: '', members: '', lead: '' },
  bulkDelete: false,
  messages: { on: false, existing: false, email: '' },
})

export const guardState = (input = {}, existing = false) => ({
  guard: { on: Boolean(input.permission), existing: existing && Boolean(input.permission), code: input.permission || '' },
})

export const sharingMethods = {
  // --- İzne bağlı alan ---
  isOpen: (f) => !f.guard.on,
  canGuard(f) {
    return !NOT_GUARDED.includes(f.type) && !f.required && !f.show.on && !(this.ownership.on && this.ownership.field === f.key) && !this.fields.some((x) => x.show.on && x.show.by === f.key)
  },
  guardToggled(f) {
    if (!f.guard.on) return
    f.guard.code ||= kebab(f.name.trim())
    // Varsayılan, izni olmayan kullanıcının kaydına yazılmaz.
    if (!f.readOnly) f.default = ''
  },
  guardText(f) {
    return f.guard.on && this.canGuard(f) ? f.guard.code.trim() : undefined
  },

  // --- Ekip ---
  teamFields() {
    const links = this.fields.filter((f) => f.name && f.type === 'relation' && f.target && !f.target.includes('.') && f.target !== this.head.name && this.isOpen(f) && !f.readOnly && !f.show.on && !f.copy.on)
    return [
      ...links.map((f) => ({ value: f.key, label: f.label || f.name })).filter((x) => this.memberChoices(x.value).length),
      ...(this.memberChoices(SELF).length ? [{ value: SELF, label: __('Bu kaydın kendisi ekip') }] : []),
    ]
  },
  teamEntity(field = this.team.field) {
    return field === SELF ? this.head.name : this.fields.find((f) => f.key === field)?.target || ''
  },
  /** Üyelik kaydı: bu ekibe ve kullanıcıya birer bağlantısı olan kayıt */
  memberChoices(field = this.team.field) {
    const group = this.teamEntity(field)
    return group ? this.entities.filter((e) => e.users.length === 1 && e.links.filter((l) => l === group).length === 1) : []
  },
  leadChoices() {
    if (this.team.field !== SELF) return this.entities.find((e) => e.name === this.teamEntity())?.users || []
    return this.userFields().filter((f) => f.key !== this.ownership.field).map((f) => ({ name: f.name, label: f.label || f.name }))
  },
  teamToggled() {
    if (this.team.on && !this.team.field) this.team.field = this.teamFields()[0]?.value || ''
    this.teamFieldChanged()
  },
  teamFieldChanged() {
    if (!this.memberChoices().some((e) => e.name === this.team.members)) this.team.members = this.memberChoices()[0]?.name || ''
    if (!this.leadChoices().some((f) => f.name === this.team.lead)) this.team.lead = ''
  },
  teamPayload() {
    const { on, field, members, lead } = this.team
    return on ? { team: { field: field === SELF ? SELF : this.fieldName(field), members, ...(lead ? { lead } : {}) } } : {}
  },

  // --- Yazışma ---
  emailFields() {
    return this.fields.filter((f) => f.name && f.type === 'text' && this.isOpen(f))
  },
  messagesToggled() {
    if (this.messages.on) this.messages.email ||= this.emailFields().find((f) => f.textFormat === 'email' || /e-?mail|e-?posta/i.test(f.name + f.label))?.key || ''
  },

  loadSharing(d) {
    const team = d.ownership?.team
    if (team) this.team = { on: true, existing: true, field: team.field === SELF ? SELF : this.fieldKey(team.field), members: team.members, lead: team.lead || '' }
    this.bulkDelete = Boolean(d.bulkDelete)
    if (d.messages) this.messages = { on: true, existing: true, email: this.fieldKey(d.messages.email) }
  },
  sharingPayload() {
    const email = this.fieldName(this.messages.email)
    return {
      ...(this.bulkDelete ? { bulkDelete: true } : {}),
      ...(this.messages.on ? { messages: email ? { email } : {} } : {}),
    }
  },
}
