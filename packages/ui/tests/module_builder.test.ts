import { describe, expect, it } from 'vitest'
// @ts-expect-error: tarayıcı betiği, tip bildirimi yok
import { registerModuleBuilder } from '../js/components/module_builder.js'
// @ts-expect-error: tarayıcı betiği, tip bildirimi yok
import { parseFieldLines } from '../js/components/module_builder_design.js'

/** Alpine olmadan bileşenin durumu: data() ile kaydedilen işlev düz nesne döner. */
function editor() {
  let factory: (() => any) | undefined
  registerModuleBuilder({ data: (_name: string, f: () => any) => (factory = f) })
  const e = factory!()
  e.hasLines = true
  e.linesToggled()
  return e
}

describe('module builder düzenleyicisi · satırlar', () => {
  it('satır açılınca miktar × fiyat ve genel toplam hazır gelir', () => {
    expect(editor().linesPayload()).toMatchObject({
      fields: [{ name: 'description' }, { name: 'qty' }, { name: 'unitPrice' }],
      amount: { quantity: 'qty', price: 'unitPrice' },
      totals: [{ field: 'amount', label: 'Genel toplam' }],
    })
  })

  it('silinen ya da türü değişen alan tutarda ve toplamlarda kalmaz', () => {
    const e = editor()
    const qty = e.lineFields[1]
    e.totalToggled(e.totalChoices[0], true)
    e.addField(e.lineFields)
    Object.assign(e.lineFields[3], { name: 'pieces', type: 'int' })
    e.typeChanged(e.lineFields[3])
    qty.type = 'text'
    e.typeChanged(qty)
    expect(e.linesPayload()).toMatchObject({ amount: { quantity: 'pieces', price: 'unitPrice' }, totals: [{ field: 'amount' }] })

    e.remove(e.lineFields, 3)
    const left = e.linesPayload()
    expect(left).not.toHaveProperty('amount')
    expect(left).not.toHaveProperty('totals')
  })
})

describe('module builder düzenleyicisi · diğer modüller', () => {
  const leaf = (path: string, required = false, kind = 'string') => ({ path, required, kind })
  const CONTRACTS = {
    commands: [
      {
        name: 'finance.create-invoice.v1',
        returnsId: true,
        inputs: [leaf('partnerId', true), leaf('notes'), leaf('isDraft', false, 'boolean'), leaf('lines[].qty')],
      },
    ],
    events: [{ name: 'finance.invoice-posted.v1', inputs: [leaf('invoiceId', true), leaf('invoiceNo', true)] }],
    slots: [{ name: 'contacts.partner-panel', inputs: [leaf('partnerId', true)] }],
  }
  const DEFINITION = {
    name: 'order',
    label: 'Fiş',
    pluralLabel: 'Fişler',
    fields: [
      { name: 'name', type: 'text', required: true, label: 'Ad' },
      { name: 'partnerId', type: 'relation', required: true, label: 'Cari', target: 'contacts.partner' },
      { name: 'invoiceId', type: 'relation', label: 'Fatura', target: 'finance.invoice' },
    ],
    states: [
      { id: 'draft', label: 'Taslak' },
      { id: 'pending_approval', label: 'Onay bekliyor' },
      { id: 'done', label: 'Bitti' },
    ],
    transitions: [
      {
        id: 'finish',
        label: 'Bitir',
        from: ['draft'],
        to: 'done',
        approval: { amount: 'amountTotal', currency: 'USD' },
        call: {
          command: 'finance.create-invoice.v1',
          input: { 'partnerId': '$partnerId', 'notes': 'Servis', 'lines[].qty': '$line.qty' },
          result: 'invoiceId',
        },
      },
    ],
    lines: {
      fields: [
        { name: 'qty', type: 'decimal', required: true, label: 'Miktar' },
        { name: 'unitPrice', type: 'money', required: true, label: 'Birim fiyat' },
      ],
      amount: { label: 'Tutar', quantity: 'qty', price: 'unitPrice' },
      totals: [{ field: 'amount', label: 'Toplam' }],
    },
    lookups: [{ field: 'partnerId', source: 'taxNumber', label: 'Vergi no' }],
    listens: [
      {
        id: 'invoice-posted',
        event: 'finance.invoice-posted.v1',
        action: 'update',
        when: [{ path: 'invoiceNo', equals: 'FT-1' }],
        match: { path: 'invoiceId', field: 'invoiceId' },
        set: { name: '$invoiceNo' },
        transition: 'finish',
      },
    ],
    panelSlot: true,
    panels: [{ slot: 'contacts.partner-panel', input: 'partnerId', field: 'partnerId', title: 'Fişler' }],
  }
  function open(definition?: object) {
    let factory: (() => any) | undefined
    registerModuleBuilder({ data: (_name: string, f: () => any) => (factory = f) })
    const e = factory!()
    e.$root = { dataset: { state: JSON.stringify({ kind: 'entity', module: 'servis', contracts: CONTRACTS, definition }) } }
    e.init()
    return e
  }
  const ACCESS = ['transitions', 'lookups', 'listens', 'panelSlot', 'panels'] as const
  const accessOf = (d: any) => Object.fromEntries(ACCESS.map((k) => [k, d[k]]))

  it('açılıp değiştirilmeden kaydedilen tanım aynı kalır; kullanılmayan bölüm yazılmaz', () => {
    expect(accessOf(open(DEFINITION).payload())).toEqual(accessOf(DEFINITION))
    const empty = open().payload()
    for (const name of ['lookups', 'listens', 'panelSlot', 'panels']) expect(empty).not.toHaveProperty(name)
  })

  it('alan adı değişince onu kullanan eşleşmeler de değişir', () => {
    const e = open(DEFINITION)
    e.fields[1].name = 'customerId'
    e.lineFields[0].name = 'hours'
    const d = e.payload()
    expect(d.transitions[0].call.input).toMatchObject({ 'partnerId': '$customerId', 'lines[].qty': '$line.hours' })
    expect(d.lookups[0].field).toBe('customerId')
    expect(d.panels[0].field).toBe('customerId')
  })

  it('komut seçilince zorunlu girdiler aynı adlı alanla dolar; türü uymayan alan önerilmez', () => {
    const e = open(DEFINITION)
    const t = e.transitions[0]
    e.commandChanged(t)
    expect(e.stepPayload(t).call).toEqual({ command: 'finance.create-invoice.v1', input: { partnerId: '$partnerId' } })
    e.addInput(t, 'lines[].qty')
    expect(e.stepPayload(t).call.input).toHaveProperty(['lines[].qty'], '$line.qty')
    expect(e.callSources(CONTRACTS.commands[0]!.inputs[2])).toEqual([])
  })

  it('ilk onaylı düğme bekleme durumunu ekler, sonuncusu kaldırır', () => {
    const { approval: _approval, ...plain } = DEFINITION.transitions[0]!
    const e = open({ ...DEFINITION, states: DEFINITION.states.filter((s) => s.id !== 'pending_approval'), transitions: [plain] })
    const t = e.transitions[0]
    const ids = () => e.states.map((s: { id: string }) => s.id)
    t.approval.on = true
    e.approvalToggled(t)
    expect(ids()).toEqual(['draft', 'pending_approval', 'done'])
    expect(e.stepPayload(t).approval).toEqual({ amount: 'amountTotal', currency: 'TRY' })
    t.approval.on = false
    e.approvalToggled(t)
    expect(ids()).toEqual(['draft', 'done'])
  })
})

describe('module builder düzenleyicisi · raporlar', () => {
  const REPORT = { id: 'summary', label: 'Özet', date: 'openedOn', filters: ['status', 'kind'], groups: ['kind', 'month'], totals: ['amountTotal', 'km'] }
  const DEFINITION = {
    version: 1,
    name: 'visit',
    fields: [
      { name: 'openedOn', type: 'date', label: 'Tarih' },
      { name: 'kind', type: 'select', label: 'Tür', options: [{ value: 'a' }] },
      { name: 'km', type: 'int', label: 'Yol' },
    ],
    states: [{ id: 'draft' }],
    transitions: [],
    lines: {
      fields: [
        { name: 'qty', type: 'decimal' },
        { name: 'price', type: 'money' },
      ],
      amount: { quantity: 'qty', price: 'price' },
      totals: [{ field: 'amount', label: 'Tutar' }],
    },
    export: true,
    reports: [REPORT],
  }
  function open(definition?: object) {
    let factory: (() => any) | undefined
    registerModuleBuilder({ data: (_name: string, f: () => any) => (factory = f) })
    const e = factory!()
    e.$root = { dataset: { state: JSON.stringify({ kind: 'entity', module: 'servis', definition }) } }
    e.init()
    return e
  }

  it('açılıp değiştirilmeden kaydedilen rapor aynı kalır; kullanılmayan bölüm yazılmaz', () => {
    expect(open(DEFINITION).payload()).toMatchObject({ export: true, reports: [REPORT] })
    for (const name of ['export', 'reports']) expect(open().payload()).not.toHaveProperty(name)
  })

  it('alan adı değişince rapor da değişir; silinen alan rapordan düşer', () => {
    const e = open(DEFINITION)
    e.fields[1].name = 'type'
    e.fields.splice(2, 1)
    e.fields.splice(0, 1)
    expect(e.payload().reports).toEqual([{ ...REPORT, date: 'createdAt', filters: ['status', 'type'], groups: ['type', 'month'], totals: ['amountTotal'] }])
  })

  it('yeni rapor uygun alanların tümüyle gelir ve dışa aktarmayı açar; son kayıtlı rapor silinemez', () => {
    const e = open({ ...DEFINITION, export: undefined, reports: undefined })
    e.addReport()
    expect(e.payload()).toMatchObject({ export: true, reports: [{ id: 'summary', date: 'openedOn', filters: ['status', 'kind'], groups: ['status', 'kind', 'month'], totals: ['amountTotal', 'km'] }] })
    expect(open(DEFINITION).canRemoveReport()).toBe(false)
  })
})

describe('module builder düzenleyicisi · durum kuralları', () => {
  const leaf = (path: string, required = false) => ({ path, required, kind: 'string' })
  const DEFINITION = {
    name: 'lead',
    label: 'Aday',
    pluralLabel: 'Adaylar',
    fields: [
      { name: 'name', type: 'text', required: true, label: 'Ad' },
      { name: 'reason', type: 'textarea', label: 'Neden' },
      { name: 'orderId', type: 'text', label: 'Belge' },
    ],
    states: [{ id: 'new', label: 'Yeni' }, { id: 'open', label: 'Açık', editable: true }, { id: 'closed', label: 'Kapalı', tone: 'danger', aside: true }],
    transitions: [
      { id: 'start', label: 'Başlat', from: ['new'], to: 'open', call: { command: 'sales.create.v1', input: { 'title': '$name', 'roles[]': 'customer' }, result: 'orderId', once: true } },
      { id: 'close', label: 'Kapat', from: ['open'], to: 'closed', requireFields: ['reason'] },
    ],
  }
  const contracts = {
    commands: [{ name: 'sales.create.v1', returnsId: true, inputs: [leaf('title', true), leaf('roles[]', true), leaf('lines[].item', true)] }],
    events: [],
    slots: [],
  }
  function open() {
    let factory: (() => any) | undefined
    registerModuleBuilder({ data: (_name: string, f: () => any) => (factory = f) })
    const e = factory!()
    e.$root = { dataset: { state: JSON.stringify({ kind: 'entity', module: 'crm', definition: DEFINITION, contracts }) } }
    e.init()
    return e
  }

  it('düzenlenebilir durum, rozet rengi, yan durum, zorunlu alan ve "doluysa açma" değişmeden döner', () => {
    expect(open().payload()).toMatchObject({ states: DEFINITION.states, transitions: DEFINITION.transitions })
    expect(open().payload().states[0]).toEqual({ id: 'new', label: 'Yeni' })
    expect(open().payload().transitions[0]).not.toHaveProperty('requireFields')
  })

  it('alan adı değişince zorunluluk da değişir; silinen alan zorunlu kalmaz', () => {
    const e = open()
    e.fields[1].name = 'why'
    expect(e.payload().transitions[1].requireFields).toEqual(['why'])
    e.fields.splice(1, 1)
    expect(e.payload().transitions[1]).not.toHaveProperty('requireFields')
  })

  it('satırsız kayıtta hedefin satır girdileri sorulmaz; boş gideceği söylenir', () => {
    const e = open()
    const [start] = e.transitions
    e.commandChanged(start)
    expect(Object.keys(start.call.values)).toEqual(['title', 'roles[]'])
    expect(e.sendsEmptyLines(start)).toBe(true)
  })
})

describe('module builder düzenleyicisi · görünüm ve otomasyon', () => {
  const user = { type: 'relation', target: 'base.user' }
  const DEFINITION = {
    version: 1,
    name: 'deal',
    label: 'Fırsat',
    pluralLabel: 'Fırsatlar',
    fields: [
      { name: 'name', type: 'text', required: true, label: 'Ad' },
      { name: 'stageId', type: 'relation', label: 'Aşama', target: 'stage' },
      { name: 'ownerId', label: 'Sahip', default: 'me', ...user },
      { name: 'revenue', type: 'money', label: 'Tutar' },
      { name: 'chance', type: 'int', label: 'Olasılık', copyFrom: 'stageId.chance' },
      { name: 'dueOn', type: 'date', label: 'Kapanış' },
    ],
    states: [{ id: 'open', label: 'Açık' }, { id: 'won', label: 'Kazanıldı' }],
    transitions: [{ id: 'win', label: 'Kazan', from: ['open'], to: 'won' }],
    publishes: [{ event: 'deal-won', on: 'win', fields: ['revenue'] }, { event: 'deal-moved', on: 'change:stageId' }],
    notifies: [{ id: 'owner-changed', on: 'change:ownerId', to: ['ownerId'], title: 'Fırsatın sahibi değişti' }],
    reminders: [{ id: 'overdue', date: 'dueOn', to: ['ownerId'], title: 'Kapanış geçti', days: -1, states: ['open'] }],
    timeline: true,
    ownership: { field: 'ownerId' },
    board: { by: 'stageId', order: 'sequence', amount: 'weighted', fields: ['ownerId'], states: ['open'], label: 'Huni' },
    requiredBy: { field: 'stageId', rules: { needsRevenue: 'revenue' } },
    measures: [{ name: 'weighted', label: 'Ağırlıklı', left: 'revenue', right: 'chance', percent: true }],
    calendar: { date: 'dueOn' },
    customFields: true,
    export: true,
    reports: [{ id: 'pipeline', label: 'Boru hattı', date: 'dueOn', filters: [], groups: ['stageId'], totals: ['weighted'], states: ['open'] }],
  }
  const relations = [{ target: 'stage', module: 'crm', fields: ['chance', 'sequence', 'needsRevenue'], flags: ['needsRevenue'] }]
  function open(definition?: object) {
    let factory: (() => any) | undefined
    registerModuleBuilder({ data: (_name: string, f: () => any) => (factory = f) })
    const e = factory!()
    e.$root = { dataset: { state: JSON.stringify({ kind: 'entity', module: 'crm', relations, definition }) } }
    e.init()
    return e
  }

  it('açılıp değiştirilmeden kaydedilen tanım aynı kalır; kullanılmayan bölüm yazılmaz', () => {
    const d = open(DEFINITION).payload()
    expect(d).toMatchObject(DEFINITION)
    const empty = open().payload()
    for (const name of ['publishes', 'notifies', 'reminders', 'timeline', 'ownership', 'board', 'requiredBy', 'measures', 'calendar', 'customFields']) expect(empty).not.toHaveProperty(name)
  })

  it('alan ve düğme adı değişince onları kullanan her yer değişir', () => {
    const e = open(DEFINITION)
    e.fields[1].name = 'phaseId'
    e.fields[3].name = 'amount'
    e.transitions[0].id = 'close'
    e.measures[0].name = 'expected'
    const d = e.payload()
    expect(d.publishes).toEqual([{ event: 'deal-won', on: 'close', fields: ['amount'] }, { event: 'deal-moved', on: 'change:phaseId' }])
    expect(d.board).toMatchObject({ by: 'phaseId', amount: 'expected' })
    expect(d.requiredBy).toEqual({ field: 'phaseId', rules: { needsRevenue: 'amount' } })
    expect(d.fields[4].copyFrom).toBe('phaseId.chance')
    expect(d.measures[0]).toMatchObject({ left: 'amount' })
    expect(d.reports[0].totals).toEqual(['expected'])
  })

  it('zorunluluk işareti olarak yalnızca evet/hayır alanı, pano sütunu olarak bu modülün kaydı sunulur', () => {
    const e = open(DEFINITION)
    expect(e.flagsOf(e.fields[1].key)).toEqual(['needsRevenue'])
    expect(e.boardLinks().map((f: { name: string }) => f.name)).toEqual(['stageId'])
  })
})

describe('module builder düzenleyicisi · alan ve düğme kuralları', () => {
  const DEFINITION = {
    name: 'claim', label: 'Talep', pluralLabel: 'Talepler', menu: 'İşlemler',
    fields: [
      { name: 'kind', type: 'select', required: true, label: 'Tür', options: [{ value: 'cash', label: 'Nakit' }, { value: 'card', label: 'Kart' }] },
      { name: 'rate', type: 'decimal', label: 'Oran', min: '0', max: '100' },
      { name: 'cardNo', type: 'text', label: 'Kart no', showWhen: { field: 'kind', values: ['card'], required: true } },
      { name: 'reason', type: 'textarea', label: 'Ret nedeni', readOnly: true },
    ],
    states: [{ id: 'draft', label: 'Taslak' }, { id: 'rejected', label: 'Ret' }],
    transitions: [{ id: 'reject', label: 'Reddet', from: ['draft'], to: 'rejected', ask: [{ field: 'reason', required: true }] }],
  }
  const open = () => {
    const e = editor()
    e.hasLines = false
    e.$root = { dataset: { state: JSON.stringify({ kind: 'entity', mode: 'update', module: 'servis', definition: DEFINITION }) } }
    e.init()
    return e
  }

  it('açılan tanım değişmeden aynı biçimde kaydedilir', () => {
    expect(open().payload()).toMatchObject(DEFINITION)
  })

  it('alanın adı değişince koşul ve soru bağlı kalır; alan silinince ikisi de kalkar', () => {
    const e = open()
    e.fields[0].name = 'method'
    e.fields[3].name = 'note'
    expect(e.payload().fields[2].showWhen.field).toBe('method')
    expect(e.payload().transitions[0].ask).toEqual([{ field: 'note', required: true }])
    e.remove(e.fields, 3)
    e.remove(e.fields, 0)
    expect(e.payload().fields[1]).not.toHaveProperty('showWhen')
    expect(e.payload().transitions[0]).not.toHaveProperty('ask')
  })

  it('zorunlu alan koşula bağlanınca "göründüğünde zorunlu" olur', () => {
    const e = open()
    const rate = e.fields[1]
    rate.required = rate.show.on = true
    e.conditionToggled(rate)
    expect(e.payload().fields[1]).toMatchObject({ showWhen: { field: 'kind', values: ['cash'], required: true } })
    expect(e.payload().fields[1]).not.toHaveProperty('required')
  })
})

describe('module builder düzenleyicisi · gizli alan', () => {
  const open = (fields: object[]) => {
    const e = editor()
    e.$root = { dataset: { state: JSON.stringify({ kind: 'entity', mode: 'update', module: 'servis', definition: { name: 'guest', label: 'Misafir', pluralLabel: 'Misafirler', fields } }) } }
    e.init()
    return e
  }
  const TYPES = ['text', 'int', 'secret'].map((value) => ({ value, label: value }))

  it('biçimiyle kaydedilir; olaya, düğme kutusuna ve hazır kayda sunulmaz', () => {
    const e = open([{ name: 'name', type: 'text' }, { name: 'nationalId', type: 'secret', format: 'iban' }])
    expect(e.payload().fields[1]).toMatchObject({ name: 'nationalId', type: 'secret', format: 'iban' })
    const key = e.fields[1].key
    const offered = [...e.eventFields(), ...e.triggers()].map((x) => x.value.split(':')[1])
    expect(offered).toContain(e.fields[0].key)
    expect([...offered, ...e.seedFields.map((f: { key: string }) => f.key), ...e.askable({ asks: [] }).map((f: { key: string }) => f.key)]).not.toContain(key)
  })

  it('kayıtlı metin alanı yalnızca gizliye çevrilebilir', () => {
    const e = open([{ name: 'nationalId', type: 'text' }])
    expect(e.typesOf(e.fields[0], TYPES).map((t: { value: string }) => t.value)).toEqual(['text', 'secret'])
    e.fields[0].type = 'secret'
    e.typeChanged(e.fields[0])
    expect(e.payload().fields[0]).toMatchObject({ type: 'secret', format: 'tckn' })
  })
})

describe('module builder düzenleyicisi · erişim, toplu işlem ve yazışma', () => {
  const ENTITIES = [
    { name: 'crew', label: 'Ekip', links: [], users: [{ name: 'leadId', label: 'Lider' }] },
    { name: 'crew-member', label: 'Üye', links: ['crew'], users: [{ name: 'userId', label: 'Kişi' }] },
    { name: 'visit', label: 'Ziyaret', links: ['crew'], users: [] },
  ]
  const DEFINITION = {
    name: 'job',
    label: 'İş',
    pluralLabel: 'İşler',
    fields: [
      { name: 'name', type: 'text', required: true, label: 'Ad' },
      { name: 'ownerId', type: 'relation', label: 'Sorumlu', target: 'base.user' },
      { name: 'crewId', type: 'relation', label: 'Ekip', target: 'crew' },
      { name: 'email', type: 'text', label: 'E-posta' },
      { name: 'cost', type: 'money', label: 'Maliyet', permission: 'cost' },
    ],
    states: [{ id: 'open', label: 'Açık' }, { id: 'done', label: 'Bitti' }],
    transitions: [{ id: 'finish', label: 'Bitir', bulk: true, from: ['open'], to: 'done' }],
    ownership: { field: 'ownerId', team: { field: 'crewId', members: 'crew-member', lead: 'leadId' } },
    bulkDelete: true,
    messages: { email: 'email' },
  }
  const open = (definition: object = DEFINITION) => {
    const e = editor()
    e.hasLines = false
    e.$root = { dataset: { state: JSON.stringify({ kind: 'entity', mode: 'update', module: 'saha', definition, entities: ENTITIES }) } }
    e.init()
    return e
  }
  const plain = { ...DEFINITION, ownership: { field: 'ownerId' }, bulkDelete: undefined, messages: undefined }

  it('açılan tanım değişmeden aynı biçimde kaydedilir; kullanılmayan bölüm yazılmaz', () => {
    expect(open().payload()).toMatchObject(DEFINITION)
    const e = open({ ...plain, fields: DEFINITION.fields.slice(0, 4), transitions: [{ ...DEFINITION.transitions[0], bulk: undefined }] })
    for (const name of ['bulkDelete', 'messages']) expect(e.payload()).not.toHaveProperty(name)
    expect(e.payload().ownership).toEqual({ field: 'ownerId' })
    expect(e.payload().transitions[0]).not.toHaveProperty('bulk')
  })

  it('ekip açılınca uygun alan ve üyelik kaydı seçili gelir', () => {
    const e = open(plain)
    e.team.on = true
    e.teamToggled()
    expect(e.payload().ownership).toEqual({ field: 'ownerId', team: { field: 'crewId', members: 'crew-member' } })
    expect(e.leadChoices()).toEqual([{ name: 'leadId', label: 'Lider' }])
    const crew = open({ name: 'crew', label: 'Ekip', pluralLabel: 'Ekipler', fields: [{ name: 'leadId', type: 'relation', label: 'Lider', target: 'base.user' }] })
    expect(crew.teamFields()).toEqual([{ value: 'id', label: 'Bu kaydın kendisi ekip' }])
  })

  it('izne bağlı alan değerin açığa çıkacağı yerlerde sunulmaz', () => {
    const e = open()
    const cost = e.fields[4]
    const offered = [...e.eventFields(), ...e.triggers(), ...e.amounts(), ...e.reportChoices('totals')].map((x: { value: string }) => x.value.split(':')[1])
    expect(offered).not.toContain(cost.key)
    expect(e.askable({ asks: [] })).not.toContain(cost)
    expect(cost.guard.existing).toBe(true)
    const name = e.fields[0]
    expect(e.canGuard(name)).toBe(false)
    const email = e.fields[3]
    email.guard.on = true
    email.name = 'privateMail'
    e.guardToggled(email)
    expect(e.payload().fields[3].permission).toBe('private-mail')
  })

  it('yazışma açılınca e-posta alanı bulunur', () => {
    const e = open(plain)
    e.messages.on = true
    e.messagesToggled()
    expect(e.payload().messages).toEqual({ email: 'email' })
    e.messages.email = ''
    expect(e.payload().messages).toEqual({})
  })
})

describe('module builder düzenleyicisi · kayıt tasarımı', () => {
  const DEFINITION = {
    name: 'visit', plural: 'visits', label: 'Ziyaret', pluralLabel: 'Ziyaretler',
    fields: [
      { name: 'code', type: 'code', required: true, label: 'Kod' },
      { name: 'customer', type: 'text', label: 'Müşteri' },
      { name: 'email', type: 'text', label: 'E-posta', format: 'email', help: 'Fatura adresi', section: 'İletişim' },
      { name: 'startsOn', type: 'date', label: 'Tarih' },
    ],
    title: 'customer',
    unique: [{ fields: ['customer', 'startsOn'] }],
    list: { columns: ['startsOn', 'customer'], sort: { field: 'startsOn', desc: true } },
    copy: true,
  }
  const open = (definition: object = DEFINITION, state: object = { mode: 'update' }) => {
    const e = editor()
    e.hasLines = false
    e.$root = { dataset: { state: JSON.stringify({ kind: 'entity', ...state, module: 'servis', definition }) } }
    e.init()
    return e
  }

  it('açılan tanım değişmeden aynı biçimde kaydedilir; kullanılmayan bölüm yazılmaz', () => {
    expect(open().payload()).toMatchObject(DEFINITION)
    const { title: _t, unique: _u, list: _l, copy: _c, ...plain } = DEFINITION
    const saved = open(plain).payload()
    for (const name of ['title', 'unique', 'list', 'copy']) expect(saved).not.toHaveProperty(name)
    expect(saved.fields[0]).not.toHaveProperty('help')
  })

  it('alanın adı değişince seçimler bağlı kalır; alan silinince düşer', () => {
    const e = open()
    e.fields[3].name = 'visitedOn'
    expect(e.payload()).toMatchObject({ unique: [{ fields: ['customer', 'visitedOn'] }], list: { columns: ['visitedOn', 'customer'], sort: { field: 'visitedOn' } } })
    e.remove(e.fields, 3)
    expect(e.payload().list).toEqual({ columns: ['customer'] })
    expect(e.payload().unique).toEqual([{ fields: ['customer'] }])
  })

  it('kopyadan başlanan tasarım yeni kayıt türüdür: adı değişir, alanları silinebilir', () => {
    const e = open(DEFINITION, { mode: 'create', copied: true })
    expect(e.payload()).toMatchObject({ name: 'ziyaret-kopyasi', label: 'Ziyaret kopyası', title: 'customer' })
    expect(e.fields.some((f: { existing: boolean }) => f.existing)).toBe(false)
  })

  it('yapıştırılan satırlardan ya da Excel başlığından alan çıkarır', () => {
    expect(parseFieldLines('Müşteri adı *\nE-posta\n\nTeslim tarihi\nÖncelik: Düşük, Yüksek *\nKapora: tutar')).toEqual([
      { label: 'Müşteri adı', required: true, type: 'text' },
      { label: 'E-posta', required: false, type: 'text', format: 'email' },
      { label: 'Teslim tarihi', required: false, type: 'date' },
      { label: 'Öncelik', required: true, type: 'select', options: ['Düşük', 'Yüksek'] },
      { label: 'Kapora', required: false, type: 'money' },
    ])
    expect(parseFieldLines('Adet\tBirim fiyat\tAktif mi').map((f: { type: string }) => f.type)).toEqual(['int', 'money', 'bool'])
  })

  it('toplu eklenen alanın adı var olanla çakışmaz', () => {
    const e = open()
    e.bulkText = 'Customer\nCustomer'
    e.addBulk()
    expect(e.fields.slice(4).map((f: { name: string }) => f.name)).toEqual(['customer2', 'customer3'])
  })
})

describe('modül oluşturucu düzenleyicisi · kontroller ve tanım metni', () => {
  const DEFINITION = {
    version: 1,
    name: 'is',
    plural: 'isler',
    label: 'İş',
    pluralLabel: 'İşler',
    fields: [
      { name: 'konu', type: 'text', required: true, label: 'Konu' },
      { name: 'baslangic', type: 'date', label: 'Başlangıç' },
      { name: 'bitis', type: 'date', label: 'Bitiş' },
      { name: 'kapanis', type: 'date', label: 'Kapanış', readOnly: true },
      { name: 'kapatanId', type: 'relation', label: 'Kapatan', target: 'base.user' },
    ],
    states: [{ id: 'acik', label: 'Açık' }, { id: 'kapali', label: 'Kapalı' }],
    transitions: [{ id: 'kapat', label: 'Kapat', from: ['acik'], to: 'kapali', when: [{ field: 'bitis', op: 'filled', message: 'Önce bitişi yazın.' }], set: { kapanis: '$today', kapatanId: '$me' } }],
    checks: [{ field: 'bitis', op: 'gte', other: 'baslangic' }],
  }
  const open = (mode: string) => {
    let factory: (() => any) | undefined
    registerModuleBuilder({ data: (_name: string, f: () => any) => (factory = f) })
    const e = factory!()
    e.$root = { dataset: { state: JSON.stringify({ kind: 'entity', mode, module: 'servis', definition: DEFINITION }) } }
    e.init()
    return e
  }

  it('açılan tanım değişmeden geri yazılır', () => {
    expect(open('update').payload()).toEqual(DEFINITION)
  })

  it('alan silinince ona bakan kural, koşul ve doldurma da düşer', () => {
    const e = open('update')
    e.remove(e.fields, 2)
    e.remove(e.fields, 2)
    const saved = e.payload()
    expect(saved).not.toHaveProperty('checks')
    expect(saved.transitions[0]).not.toHaveProperty('when')
    expect(saved.transitions[0].set).toEqual({ kapatanId: '$me' })
  })

  it('metinden eklenen alan yeni sayılır, kayıtlı olanlar kilitli kalır', () => {
    const e = open('update')
    e.openSource()
    const d = JSON.parse(e.source)
    d.name = 'baska'
    d.fields.push({ name: 'puan', type: 'int', label: 'Puan' })
    e.source = JSON.stringify(d)
    e.applySource()
    expect(e.view).toBe('design')
    expect(e.fields.map((f: { existing: boolean }) => f.existing)).toEqual([true, true, true, true, true, false])
    expect(e.head.name).toBe('is')
    e.openSource()
    e.source = '{'
    e.applySource()
    expect(e.view).toBe('source')
    expect(e.sourceError).toContain('Tanım uygulanamadı')
  })
})
