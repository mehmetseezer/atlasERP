/**
 * YALNIZCA GELİŞTİRME: Modül Oluşturucu listelerinde sözleşme adlarının Türkçesi. Tanım dosyasına yazılan değer
 * değişmez (`contacts.partner`, `finance.create-invoice.v1`); burada yalnızca ekranda görünen ad kurulur. Oluşturucuyla
 * yapılmış kayıtların adı kendi tanımından, elle yazılmışlarınki aşağıdaki listeden gelir; bilinmeyen ad olduğu gibi kalır.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describeModule, type ContractChoices, type EntitySummary, type RelationChoice } from '@atlas/cli'
import { definitionsOf, locate, locations, manifestOf } from './builder_places.ts'

const RECORDS: Readonly<Record<string, string>> = {
  'accounting.account': 'Hesap',
  'accounting.cost-center': 'Masraf merkezi',
  'accounting.fiscal-year': 'Mali yıl',
  'accounting.journal-entry': 'Yevmiye fişi',
  'accounting.mapping-rule': 'Hesap eşleme kuralı',
  'accounting.posting-event': 'Muhasebeleşme olayı',
  'accounting.recurring-entry': 'Yinelenen fiş',
  'accounting.vat-return': 'KDV beyannamesi',
  'base.approval-request': 'Onay isteği',
  'base.approval-rule': 'Onay kuralı',
  'base.payment-term': 'Ödeme koşulu',
  'base.role': 'Rol',
  'base.tax': 'Vergi',
  'base.tax-office': 'Vergi dairesi',
  'base.user': 'Kullanıcı',
  'contacts.partner': 'Cari',
  'contacts.partner-group': 'Cari grubu',
  'edocument.e-document': 'e-Belge',
  'finance.balance-letter': 'Mutabakat mektubu',
  'finance.bank-statement': 'Banka ekstresi',
  'finance.cash-entry': 'Kasa fişi',
  'finance.fx-revaluation': 'Kur değerlemesi',
  'finance.invoice': 'Fatura',
  'finance.payment': 'Ödeme',
  'finance.payment-run': 'Ödeme listesi',
  'finance.vendor-bill': 'Alış faturası',
  'payroll.slip': 'Bordro pusulası',
  'product.category': 'Ürün kategorisi',
  'product.pricelist': 'Fiyat listesi',
  'product.product': 'Ürün',
  'product.variant': 'Ürün varyantı',
  'purchase.agreement': 'Satın alma sözleşmesi',
  'purchase.order': 'Satın alma siparişi',
  'purchase.purchase-order': 'Satın alma siparişi',
  'purchase.purchase-requisition': 'Satın alma talebi',
  'purchase.requisition': 'Satın alma talebi',
  'purchase.purchase-return': 'Satın alma iadesi',
  'purchase.rfq': 'Teklif isteği',
  'purchase.supplier-price': 'Tedarikçi fiyatı',
  'purchase.supplier-price-record': 'Tedarikçi fiyat kaydı',
  'sales.order': 'Satış siparişi',
  'sales.quotation': 'Satış teklifi',
  'sales.sales-order': 'Satış siparişi',
  'sales.sales-return': 'Satış iadesi',
  'stock.count': 'Sayım',
  'stock.location': 'Stok yeri',
  'stock.transfer': 'Stok transferi',
  'stock.warehouse': 'Depo',
}

/** Komut adının fiili ve olay adının sonu */
const VERBS: Readonly<Record<string, string>> = {
  create: 'yeni kayıt aç',
  update: 'güncelle',
  delete: 'sil',
  cancel: 'iptal et',
  confirm: 'onayla',
  approve: 'onayla',
  reject: 'reddet',
  post: 'kesinleştir',
  submit: 'gönder',
  send: 'gönder',
  close: 'kapat',
  complete: 'tamamla',
  start: 'başlat',
  reopen: 'yeniden aç',
  archive: 'arşivle',
}
const PAST: Readonly<Record<string, string>> = {
  created: 'açıldı',
  updated: 'güncellendi',
  deleted: 'silindi',
  cancelled: 'iptal edildi',
  confirmed: 'onaylandı',
  approved: 'onaylandı',
  rejected: 'reddedildi',
  posted: 'kesinleşti',
  sent: 'gönderildi',
  closed: 'kapandı',
  done: 'tamamlandı',
  paid: 'ödendi',
  won: 'kazanıldı',
  lost: 'kaybedildi',
}

/** Bağlı kayıttan okunan, elle yazılmış sözleşme alanları */
const FIELDS: Readonly<Record<string, string>> = {
  address: 'Adres',
  amount: 'Tutar',
  barcode: 'Barkod',
  code: 'Kod',
  currency: 'Para birimi',
  currencyCode: 'Para birimi',
  customerName: 'Müşteri adı',
  date: 'Tarih',
  description: 'Açıklama',
  displayName: 'Ad',
  dueDate: 'Vade',
  email: 'E-posta',
  invoiceDate: 'Fatura tarihi',
  isActive: 'Etkin',
  name: 'Ad',
  notes: 'Notlar',
  number: 'Numara',
  orderDate: 'Sipariş tarihi',
  partnerName: 'Cari adı',
  phone: 'Telefon',
  shortName: 'Kısa ad',
  status: 'Durum',
  supplierName: 'Tedarikçi adı',
  taxNumber: 'Vergi no',
  title: 'Başlık',
  total: 'Toplam',
  uomCode: 'Birim',
  website: 'Web adresi',
  weight: 'Ağırlık',
}

interface Known {
  readonly name: string
  readonly records: ReadonlyMap<string, string>
  readonly entities: readonly EntitySummary[]
}
/** İstek boyunca modülün adı ve kayıtları bir kez okunur. */
function reader() {
  const read = new Map<string, Known>()
  return (id: string): Known => {
    let known = read.get(id)
    if (!known) {
      const at = locations().find((l) => existsSync(join(l.root, l.addons, id, 'module.json')))
      const entities = at ? describeModule(join(at.root, at.addons), id).entities : []
      const records = new Map(Object.entries(RECORDS).flatMap(([key, label]) => (key.startsWith(`${id}.`) ? [[key.slice(id.length + 1), label] as const] : [])))
      for (const e of entities) records.set(e.name, e.label)
      known = { name: at ? manifestOf(at, id).name : id, records, entities }
      read.set(id, known)
    }
    return known
  }
}

/** Modüle göre bağlantı hedefinin adı: aynı modülde "Müşteri", başka modülde "Cariler: Cari" */
export function targetNames(moduleId: string): (target: string) => string {
  const of = reader()
  return (target) => {
    const [module, record] = target.includes('.') ? (target.split('.') as [string, string]) : [moduleId, target]
    const known = of(module)
    const label = known.records.get(record) ?? record
    return module === moduleId ? label : `${known.name}: ${label}`
  }
}

export type NamedRelation = RelationChoice & { readonly label: string; readonly names: Readonly<Record<string, string>> }

export function relationNames(relations: readonly RelationChoice[], moduleId: string): NamedRelation[] {
  const label = targetNames(moduleId)
  return relations.map((r) => {
    const at = locate(r.module)
    const own = at && definitionsOf(at, r.module).find((d) => d.name === r.target.split('.').at(-1))
    const names = new Map(own?.fields.map((f) => [f.name, f.label ?? f.name]))
    return { ...r, label: label(r.target), names: Object.fromEntries(r.fields.flatMap((f) => { const known = names.get(f) ?? FIELDS[f]; return known ? [[f, known]] : [] })) }
  })
}

/** "fatura": sondaki en uzun bilinen kayıt adı; `create-sales-order` içinde önce sales-order aranır. */
const longest = (records: ReadonlyMap<string, string>, fits: (record: string) => boolean) =>
  [...records.keys()].filter(fits).sort((a, b) => b.length - a.length)[0]

function commandLabel(known: Known, local: string): string | undefined {
  const record = longest(known.records, (r) => local.endsWith(`-${r}`))
  if (!record) return undefined
  const verb = local.slice(0, -record.length - 1)
  const step = known.entities.find((e) => e.name === record)?.steps.find((s) => s.id === verb)
  const does = step?.label ?? VERBS[verb]
  return does && `${known.records.get(record)!} · ${does}`
}
function eventLabel(known: Known, local: string): string | undefined {
  const record = longest(known.records, (r) => local.startsWith(`${r}-`))
  const did = record && PAST[local.slice(record.length + 1)]
  return did && `${known.records.get(record)!} ${did}`
}
const slotLabel = (known: Known, local: string): string | undefined => {
  const label = known.records.get(local.replace(/-panel$/, ''))
  return label && `${label} ekranı`
}

export function contractNames(c: ContractChoices) {
  const of = reader()
  const named = <T extends { readonly name: string }>(list: readonly T[], find: (known: Known, local: string) => string | undefined) =>
    list.map((x) => {
      const [module = '', local = ''] = x.name.split('.')
      const known = of(module)
      const label = find(known, local)
      return label ? { ...x, label: `${known.name}: ${label}` } : x
    })
  return { commands: named(c.commands, commandLabel), events: named(c.events, eventLabel), slots: named(c.slots, slotLabel) }
}
