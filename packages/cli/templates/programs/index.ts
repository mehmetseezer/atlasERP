/**
 * Hazır programlar: modül oluşturucunun tek adımda ürettiği, birbirine bağlı kayıt türleri (ADR-0059). Her program
 * builder'ın kendi tanım biçimindedir; üretildikten sonra her kayıt türü düzenleyicide değiştirilir.
 */
import type { EntityDefinition, Seed } from '../../src/definition.ts'
import type { FieldInput } from '../../src/fields.ts'
import { labelWords } from '../../src/naming.ts'

export interface ProgramTemplate {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly iconShape: string
  readonly iconColor: string
  /** Kime uygun olduğu; galeride görünür */
  readonly suits: string
  readonly entities: readonly EntityDefinition[]
}

type Extra = Omit<FieldInput, 'name' | 'type' | 'label' | 'options'> & { readonly options?: readonly string[]; readonly name?: string }
const code = (label: string) => labelWords(label)
const camelOf = (label: string) => code(label).map((w, i) => (i ? w[0]!.toUpperCase() + w.slice(1) : w)).join('')
/** Alan: adı etiketten türetilir */
const f = (label: string, type: string, { options, name, ...extra }: Extra = {}): FieldInput => ({
  name: name ?? camelOf(label),
  type,
  label,
  ...extra,
  ...(options ? { options: options.map((o) => ({ value: code(o).join('-'), label: o })) } : {}),
})
const must = { required: true } as const
const link = (label: string, target: string, extra: Extra = {}) => f(label, 'relation', { target, name: `${camelOf(label)}Id`, ...extra })
const me = (label: string) => link(label, 'base.user', { default: 'me' })

const entity = (label: string, pluralLabel: string, d: Omit<EntityDefinition, 'version' | 'name' | 'plural' | 'label' | 'pluralLabel'>): EntityDefinition => ({
  version: 1,
  name: code(label).join('-'),
  plural: code(pluralLabel).join('-'),
  label,
  pluralLabel,
  ...d,
})
/** Bağlı kaydın ekranında liste olarak görünür: müşterinin servis kayıtları */
const listedOn = (module: string, parent: string, field: string) => {
  const key = camelOf(parent)
  return { slot: `${module}.${code(parent).join('-')}-panel`, input: `${key}Id`, field }
}
const kod = (codeValue: string, ad: string, more: Seed = {}): Seed => ({ kod: codeValue, ad, ...more })

const contact = [
  f('Ad', 'text', { ...must, help: 'Kişinin ya da firmanın adı' }),
  f('Telefon', 'text', { format: 'phone' }),
  f('E-posta', 'text', { format: 'email' }),
]

export const PROGRAM_TEMPLATES: readonly ProgramTemplate[] = [
  {
    id: 'servis',
    name: 'Servis takibi',
    description: 'Müşterinin cihazı servise alınır, arıza çözülür, parça ve işçilik satır satır yazılıp teslim edilir.',
    suits: 'Teknik servis, beyaz eşya, bilgisayar ve telefon onarımı, oto servis',
    iconShape: 'prism',
    iconColor: 'orange',
    entities: [
      entity('Müşteri', 'Müşteriler', { icon: 'ti ti-users', menu: 'Tanımlar', fields: [...contact, f('Adres', 'textarea')], panelSlot: true }),
      entity('Cihaz', 'Cihazlar', {
        icon: 'ti ti-package',
        menu: 'Tanımlar',
        fields: [f('Cihaz adı', 'text', must), link('Müşteri', 'musteri', must), f('Marka', 'text'), f('Model', 'text'), f('Seri no', 'text'), f('Garanti bitişi', 'date')],
        panelSlot: true,
        panels: [listedOn('servis', 'Müşteri', 'musteriId')],
      }),
      entity('Servis kaydı', 'Servis kayıtları', {
        icon: 'ti ti-tool',
        menu: 'İşlemler',
        fields: [
          f('Servis no', 'number', { pattern: 'SRV-{YYYY}-{SEQ:5}' }),
          f('Konu', 'text', must),
          link('Müşteri', 'musteri', must),
          link('Cihaz', 'cihaz'),
          f('Öncelik', 'select', { ...must, options: ['Normal', 'Acil'], default: 'normal' }),
          me('Teknisyen'),
          f('Kabul tarihi', 'date', { ...must, default: 'today' }),
          f('Söz verilen tarih', 'date'),
          f('Arıza', 'textarea'),
          f('Yapılan iş', 'textarea', { readOnly: true }),
          f('Teslim tarihi', 'date', { readOnly: true }),
        ],
        lines: {
          label: 'Parça ve işçilik',
          fields: [f('Açıklama', 'text', must), f('Miktar', 'decimal', { ...must, default: '1', min: '0' }), f('Birim fiyat', 'money', { ...must, min: '0' })],
          amount: { label: 'Tutar', quantity: 'miktar', price: 'birimFiyat' },
          totals: [{ field: 'amount', label: 'Genel toplam' }],
        },
        states: [
          { id: 'kabul', label: 'Kabul edildi' },
          { id: 'onarimda', label: 'Onarımda', tone: 'info', editable: true },
          { id: 'hazir', label: 'Teslime hazır', tone: 'warning', editable: true },
          { id: 'teslim', label: 'Teslim edildi', tone: 'success' },
          { id: 'iptal', label: 'İptal', tone: 'danger', aside: true },
        ],
        transitions: [
          { id: 'basla', label: 'Onarıma başla', from: ['kabul'], to: 'onarimda', when: [{ field: 'teknisyenId', op: 'filled', message: 'Önce teknisyeni seçip kaydedin.' }] },
          { id: 'bitir', label: 'Onarımı bitir', from: ['onarimda'], to: 'hazir', ask: [{ field: 'yapilanIs', required: true }] },
          { id: 'teslim-et', label: 'Teslim et', from: ['hazir'], to: 'teslim', set: { teslimTarihi: '$today' } },
          { id: 'iptal-et', label: 'İptal et', from: ['kabul', 'onarimda'], to: 'iptal' },
        ],
        checks: [{ field: 'sozVerilenTarih', op: 'gte', other: 'kabulTarihi' }],
        list: { columns: ['servisNo', 'konu', 'musteriId', 'oncelik', 'teknisyenId', 'sozVerilenTarih'] },
        board: { by: 'status', amount: 'amountTotal', fields: ['musteriId', 'sozVerilenTarih'] },
        calendar: { date: 'sozVerilenTarih' },
        timeline: true,
        copy: true,
        panels: [listedOn('servis', 'Müşteri', 'musteriId'), listedOn('servis', 'Cihaz', 'cihazId')],
        export: true,
        reports: [{ id: 'ozet', label: 'Servis raporu', date: 'kabulTarihi' }],
      }),
    ],
  },
  {
    id: 'randevu',
    name: 'Randevu defteri',
    description: 'Kişiler, hizmetler ve takvimde görünen randevular; geldi, gelmedi ve iptal adımlarıyla.',
    suits: 'Klinik, güzellik salonu, danışmanlık, spor salonu',
    iconShape: 'arches',
    iconColor: 'teal',
    entities: [
      entity('Hizmet', 'Hizmetler', {
        icon: 'ti ti-list-check',
        menu: 'Tanımlar',
        fields: [f('Kod', 'code', must), f('Ad', 'text', must), f('Süre', 'int', { help: 'Dakika', min: '5', max: '600' }), f('Ücret', 'money', { min: '0' }), f('Etkin', 'bool', { default: 'true' })],
        seeds: [kod('GORUSME', 'Görüşme', { sure: '30', etkin: 'true' }), kod('KONTROL', 'Kontrol', { sure: '15', etkin: 'true' })],
      }),
      entity('Danışan', 'Danışanlar', { icon: 'ti ti-users', menu: 'Tanımlar', fields: [...contact, f('Doğum tarihi', 'date'), f('Not', 'textarea')], checks: [{ field: 'dogumTarihi', op: 'lte', value: 'today' }], panelSlot: true }),
      entity('Randevu', 'Randevular', {
        icon: 'ti ti-calendar',
        menu: 'İşlemler',
        fields: [
          f('Konu', 'text', must),
          link('Danışan', 'danisan', must),
          link('Hizmet', 'hizmet', must),
          me('Uzman'),
          f('Tarih', 'date', { ...must, default: 'today' }),
          f('Saat', 'text', { ...must, format: 'time' }),
          f('Ücret', 'money', { copyFrom: 'hizmetId.ucret' }),
          f('Not', 'textarea'),
        ],
        states: [
          { id: 'planlandi', label: 'Planlandı' },
          { id: 'geldi', label: 'Geldi', tone: 'success' },
          { id: 'gelmedi', label: 'Gelmedi', tone: 'warning', aside: true },
          { id: 'iptal', label: 'İptal', tone: 'danger', aside: true },
        ],
        transitions: [
          { id: 'geldi-yap', label: 'Geldi', from: ['planlandi'], to: 'geldi', bulk: true },
          { id: 'gelmedi-yap', label: 'Gelmedi', from: ['planlandi'], to: 'gelmedi' },
          { id: 'iptal-et', label: 'İptal et', from: ['planlandi'], to: 'iptal' },
        ],
        unique: [{ fields: ['uzmanId', 'tarih', 'saat'] }],
        list: { sort: { field: 'tarih', desc: true } },
        calendar: { date: 'tarih', label: 'Randevu takvimi' },
        reminders: [{ id: 'randevu-gunu', date: 'tarih', to: ['uzmanId'], title: 'Bugün randevunuz var', states: ['planlandi'] }],
        panels: [listedOn('randevu', 'Danışan', 'danisanId')],
        export: true,
        reports: [{ id: 'ozet', label: 'Randevu raporu', date: 'tarih' }],
      }),
    ],
  },
  {
    id: 'odunc',
    name: 'Ödünç ve zimmet',
    description: 'Eşya ya da kitap kaydı, kime verildiği, ne zaman döneceği ve gecikenler.',
    suits: 'Kütüphane, okul, depo, demirbaş ve ekipman zimmeti',
    iconShape: 'leaves',
    iconColor: 'green',
    entities: [
      entity('Eşya', 'Eşyalar', {
        icon: 'ti ti-package',
        menu: 'Tanımlar',
        fields: [f('Barkod', 'code', must), f('Ad', 'text', must), f('Tür', 'select', { ...must, options: ['Kitap', 'Ekipman', 'Diğer'] }), f('Yer', 'text'), f('Kullanımda', 'bool', { default: 'true' })],
        panelSlot: true,
      }),
      entity('Üye', 'Üyeler', { icon: 'ti ti-users', menu: 'Tanımlar', fields: [...contact, f('Üyelik tarihi', 'date', { default: 'today' })], panelSlot: true }),
      entity('Ödünç', 'Ödünçler', {
        icon: 'ti ti-arrows-exchange',
        menu: 'İşlemler',
        fields: [
          f('Ödünç no', 'number', { pattern: 'ODN-{YYYY}-{SEQ:5}' }),
          link('Eşya', 'esya', must),
          link('Üye', 'uye', must),
          f('Veriliş tarihi', 'date', { ...must, default: 'today' }),
          f('Dönüş tarihi', 'date', must),
          f('İade tarihi', 'date', { readOnly: true }),
          link('İade alan', 'base.user', { readOnly: true }),
          f('Not', 'textarea'),
        ],
        states: [{ id: 'verildi', label: 'Verildi', tone: 'info' }, { id: 'iade', label: 'İade edildi', tone: 'success' }, { id: 'kayip', label: 'Kayıp', tone: 'danger', aside: true }],
        transitions: [
          { id: 'iade-al', label: 'İade al', from: ['verildi', 'kayip'], to: 'iade', bulk: true, set: { iadeTarihi: '$today', iadeAlanId: '$me' } },
          { id: 'kayip-yap', label: 'Kayıp işaretle', from: ['verildi'], to: 'kayip', when: [{ field: 'donusTarihi', op: 'lt', value: 'today', message: 'Dönüş tarihi geçmeden kayıp işaretlenemez.' }] },
        ],
        checks: [{ field: 'donusTarihi', op: 'gte', other: 'verilisTarihi' }],
        calendar: { date: 'donusTarihi', label: 'Dönüş takvimi' },
        timeline: true,
        panels: [listedOn('odunc', 'Eşya', 'esyaId'), listedOn('odunc', 'Üye', 'uyeId')],
        export: true,
        reports: [{ id: 'ozet', label: 'Ödünç raporu', date: 'verilisTarihi' }],
      }),
    ],
  },
  {
    id: 'egitim',
    name: 'Kurs ve öğrenci',
    description: 'Kurslar, öğrenciler, kursa kayıt ve taksit takibi.',
    suits: 'Kurs merkezi, spor okulu, özel ders, atölye',
    iconShape: 'steps',
    iconColor: 'purple',
    entities: [
      entity('Kurs', 'Kurslar', {
        icon: 'ti ti-book',
        menu: 'Tanımlar',
        fields: [f('Kod', 'code', must), f('Ad', 'text', must), me('Eğitmen'), f('Başlangıç tarihi', 'date'), f('Bitiş tarihi', 'date'), f('Kontenjan', 'int', { min: '1' }), f('Ücret', 'money', { min: '0' })],
        checks: [{ field: 'bitisTarihi', op: 'gte', other: 'baslangicTarihi' }],
        panelSlot: true,
      }),
      entity('Öğrenci', 'Öğrenciler', { icon: 'ti ti-users', menu: 'Tanımlar', fields: [...contact, f('Doğum tarihi', 'date'), f('Veli adı', 'text'), f('Veli telefonu', 'text', { format: 'phone' })], panelSlot: true }),
      entity('Kurs kaydı', 'Kurs kayıtları', {
        icon: 'ti ti-clipboard-list',
        menu: 'İşlemler',
        fields: [f('Kayıt no', 'number', { pattern: 'KRS-{YYYY}-{SEQ:4}' }), link('Öğrenci', 'ogrenci', must), link('Kurs', 'kurs', must), f('Kayıt tarihi', 'date', { ...must, default: 'today' }), f('Ücret', 'money', { copyFrom: 'kursId.ucret' }), f('İndirim', 'money', { min: '0' })],
        states: [{ id: 'on_kayit', label: 'Ön kayıt' }, { id: 'aktif', label: 'Devam ediyor', tone: 'info' }, { id: 'bitti', label: 'Tamamladı', tone: 'success' }, { id: 'ayrildi', label: 'Ayrıldı', tone: 'danger', aside: true }],
        transitions: [
          { id: 'onayla', label: 'Kaydı onayla', from: ['on_kayit'], to: 'aktif', when: [{ field: 'ucret', op: 'gt', value: '0', message: 'Önce ücreti girip kaydedin.' }] },
          { id: 'tamamla', label: 'Tamamladı', from: ['aktif'], to: 'bitti', bulk: true },
          { id: 'ayir', label: 'Ayrıldı', from: ['on_kayit', 'aktif'], to: 'ayrildi' },
        ],
        checks: [{ field: 'indirim', op: 'lte', other: 'ucret' }],
        unique: [{ fields: ['ogrenciId', 'kursId'] }],
        measures: [{ name: 'netUcret', label: 'Net ücret', left: 'ucret', right: 'indirim', op: 'minus' }],
        board: { by: 'status', fields: ['ogrenciId', 'kursId'] },
        panelSlot: true,
        panels: [listedOn('egitim', 'Kurs', 'kursId'), listedOn('egitim', 'Öğrenci', 'ogrenciId')],
        export: true,
        reports: [{ id: 'ozet', label: 'Kayıt raporu', date: 'kayitTarihi' }],
      }),
      entity('Taksit', 'Taksitler', {
        icon: 'ti ti-cash',
        menu: 'İşlemler',
        fields: [link('Kurs kaydı', 'kurs-kaydi', must), f('Açıklama', 'text', must), f('Vade', 'date', must), f('Tutar', 'money', { ...must, min: '0.01' }), f('Ödeme şekli', 'select', { options: ['Nakit', 'Kart', 'Havale'] }), f('Ödeme tarihi', 'date', { readOnly: true })],
        states: [{ id: 'bekliyor', label: 'Bekliyor', tone: 'warning' }, { id: 'odendi', label: 'Ödendi', tone: 'success' }],
        transitions: [{ id: 'ode', label: 'Ödendi', from: ['bekliyor'], to: 'odendi', when: [{ field: 'odemeSekli', op: 'filled', message: 'Önce ödeme şeklini seçip kaydedin.' }], set: { odemeTarihi: '$today' } }],
        list: { sort: { field: 'vade' } },
        calendar: { date: 'vade', label: 'Taksit takvimi' },
        panels: [listedOn('egitim', 'Kurs kaydı', 'kursKaydiId')],
        export: true,
        reports: [{ id: 'ozet', label: 'Taksit raporu', date: 'vade' }],
      }),
    ],
  },
  {
    id: 'kira',
    name: 'Kira takibi',
    description: 'Taşınmazlar, kiracılar, sözleşmeler ve aylık kira tahsilatı.',
    suits: 'Emlak ofisi, site yönetimi, araç ya da ekipman kiralama',
    iconShape: 'ring',
    iconColor: 'blue',
    entities: [
      entity('Taşınmaz', 'Taşınmazlar', {
        icon: 'ti ti-building',
        menu: 'Tanımlar',
        fields: [f('Kod', 'code', must), f('Ad', 'text', must), f('Tür', 'select', { ...must, options: ['Daire', 'Dükkân', 'Ofis', 'Arsa'] }), f('Alan', 'decimal', { help: 'Metrekare', min: '0' }), f('Adres', 'textarea')],
        panelSlot: true,
      }),
      entity('Kiracı', 'Kiracılar', { icon: 'ti ti-users', menu: 'Tanımlar', fields: [...contact, f('TCKN', 'secret', { name: 'tckn', format: 'tckn' })], panelSlot: true }),
      entity('Sözleşme', 'Sözleşmeler', {
        icon: 'ti ti-file-text',
        menu: 'İşlemler',
        fields: [f('Sözleşme no', 'number', { pattern: 'KRA-{YYYY}-{SEQ:4}' }), link('Taşınmaz', 'tasinmaz', must), link('Kiracı', 'kiraci', must), f('Başlangıç tarihi', 'date', { ...must, default: 'today' }), f('Bitiş tarihi', 'date', must), f('Aylık kira', 'money', { ...must, min: '0.01' }), f('Depozito', 'money', { min: '0' }), f('Fesih nedeni', 'textarea', { readOnly: true }), me('Sorumlu')],
        states: [{ id: 'taslak', label: 'Taslak' }, { id: 'yururlukte', label: 'Yürürlükte', tone: 'success' }, { id: 'bitti', label: 'Süresi doldu', tone: 'info' }, { id: 'feshedildi', label: 'Feshedildi', tone: 'danger', aside: true }],
        transitions: [
          { id: 'baslat', label: 'Yürürlüğe al', from: ['taslak'], to: 'yururlukte' },
          { id: 'sonlandir', label: 'Süresi doldu', from: ['yururlukte'], to: 'bitti', when: [{ field: 'bitisTarihi', op: 'lte', value: 'today', message: 'Bitiş tarihi gelmeden kapatılamaz; "Feshet" düğmesini kullanın.' }] },
          { id: 'feshet', label: 'Feshet', from: ['yururlukte'], to: 'feshedildi', ask: [{ field: 'fesihNedeni', required: true }] },
        ],
        checks: [{ field: 'bitisTarihi', op: 'gt', other: 'baslangicTarihi' }],
        reminders: [{ id: 'sozlesme-bitisi', date: 'bitisTarihi', to: ['sorumluId'], title: 'Kira sözleşmesi bitiyor', days: 30, states: ['yururlukte'] }],
        calendar: { date: 'bitisTarihi', label: 'Bitiş takvimi' },
        timeline: true,
        panelSlot: true,
        panels: [listedOn('kira', 'Taşınmaz', 'tasinmazId'), listedOn('kira', 'Kiracı', 'kiraciId')],
      }),
      entity('Tahsilat', 'Tahsilatlar', {
        icon: 'ti ti-cash',
        menu: 'İşlemler',
        fields: [link('Sözleşme', 'sozlesme', must), f('Dönem', 'text', { ...must, help: 'Örnek: Ocak 2027' }), f('Vade', 'date', must), f('Tutar', 'money', { ...must, min: '0.01' }), f('Ödeme tarihi', 'date', { readOnly: true })],
        states: [{ id: 'bekliyor', label: 'Bekliyor', tone: 'warning' }, { id: 'odendi', label: 'Ödendi', tone: 'success' }],
        transitions: [{ id: 'ode', label: 'Ödendi', from: ['bekliyor'], to: 'odendi', bulk: true, set: { odemeTarihi: '$today' } }],
        unique: [{ fields: ['sozlesmeId', 'donem'] }],
        list: { sort: { field: 'vade' } },
        calendar: { date: 'vade', label: 'Vade takvimi' },
        panels: [listedOn('kira', 'Sözleşme', 'sozlesmeId')],
        export: true,
        reports: [{ id: 'ozet', label: 'Tahsilat raporu', date: 'vade' }],
      }),
    ],
  },
  {
    id: 'talep',
    name: 'İç talep ve onay',
    description: 'Çalışan talep açar, talep onaya gider, sonuç talep edene bildirilir. Herkes yalnızca kendi taleplerini görür.',
    suits: 'Satın alma, masraf, izin dışı idari istekler, bilgi işlem talepleri',
    iconShape: 'chevrons',
    iconColor: 'pink',
    entities: [
      entity('Talep türü', 'Talep türleri', {
        icon: 'ti ti-tag',
        menu: 'Tanımlar',
        fields: [f('Kod', 'code', must), f('Ad', 'text', must), f('Tutar zorunlu', 'bool')],
        seeds: [kod('SATINALMA', 'Satın alma', { tutarZorunlu: 'true' }), kod('MASRAF', 'Masraf', { tutarZorunlu: 'true' }), kod('BILGI', 'Bilgi işlem')],
      }),
      entity('Talep', 'Talepler', {
        icon: 'ti ti-clipboard-list',
        menu: 'İşlemler',
        fields: [f('Talep no', 'number', { pattern: 'TLP-{YYYY}-{SEQ:5}' }), f('Konu', 'text', must), link('Talep türü', 'talep-turu', must), me('Talep eden'), f('Gereken tarih', 'date'), f('Tutar', 'money', { min: '0' }), f('Gerekçe', 'textarea', must), f('Sonuç tarihi', 'date', { readOnly: true })],
        states: [{ id: 'taslak', label: 'Taslak' }, { id: 'onaylandi', label: 'Onaylandı', tone: 'success' }, { id: 'tamamlandi', label: 'Tamamlandı', tone: 'info' }, { id: 'vazgecildi', label: 'Vazgeçildi', aside: true }],
        transitions: [
          { id: 'gonder', label: 'Onaya gönder', from: ['taslak'], to: 'onaylandi', approval: { amount: 'tutar', currency: 'TRY' } },
          { id: 'tamamla', label: 'Tamamla', from: ['onaylandi'], to: 'tamamlandi', set: { sonucTarihi: '$today' } },
          { id: 'vazgec', label: 'Vazgeç', from: ['taslak'], to: 'vazgecildi' },
        ],
        requiredBy: { field: 'talepTuruId', rules: { tutarZorunlu: 'tutar' } },
        ownership: { field: 'talepEdenId' },
        notifies: [{ id: 'talep-sonucu', on: 'tamamla', to: ['talepEdenId'], title: 'Talebiniz tamamlandı' }],
        timeline: true,
        export: true,
        reports: [{ id: 'ozet', label: 'Talep raporu' }],
      }),
    ],
  },
]
