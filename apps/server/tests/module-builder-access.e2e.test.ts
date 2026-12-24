/**
 * Module builder · modüller arası erişim: üretilen kayıt carinin bilgisini okur, fatura açar, fatura ve cari
 * olaylarını dinler, cari ve fatura ekranında panel olur, onaya gider. Hepsi hedef modülün contracts klasöründen
 * geçer. Modüller var/ altındaki geçici köke kopyalanır; kayıt orada üretilir ve gerçek uygulamada çalışır.
 */
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Order {
  id: string
  no: string
  status: string
  version: number
  dueOn: string | null
  invoiceId: string | null
  approvalRequestId: string | null
  approvalNote: string
}
interface Task {
  id: string
  name: string
  note: string
  partnerId: string
}

/** Servis fişi: satırlı belge, onay, fatura açma, fatura olayı, iki panel ve kendi panel yuvası */
const ORDER = {
  version: 1,
  name: 'order',
  label: 'Servis fişi',
  pluralLabel: 'Servis fişleri',
  fields: [
    { name: 'no', type: 'number', label: 'Fiş no', pattern: 'SF-{YYYY}-{SEQ:5}' },
    { name: 'name', type: 'text', required: true, label: 'Konu' },
    { name: 'partnerId', type: 'relation', required: true, label: 'Cari', target: 'contacts.partner' },
    { name: 'invoiceId', type: 'relation', label: 'Fatura', target: 'finance.invoice' },
    { name: 'dueOn', type: 'date', label: 'Termin' },
  ],
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'confirmed', label: 'Onaylandı' },
    { id: 'invoiced', label: 'Faturalandı' },
    { id: 'closed', label: 'Kapandı' },
  ],
  transitions: [
    { id: 'confirm', label: 'Onayla', from: ['draft'], to: 'confirmed', requireLines: true, approval: { amount: 'amountTotal' } },
    { id: 'reopen', label: 'Taslağa al', from: ['pending_approval', 'confirmed'], to: 'draft' },
    {
      id: 'invoice',
      label: 'Faturala',
      from: ['confirmed'],
      to: 'invoiced',
      call: {
        command: 'finance.create-invoice.v1',
        result: 'invoiceId',
        input: {
          'partnerId': '$partnerId',
          'invoiceDate': '$today',
          'dueDate': '$dueOn',
          'notes': '$name',
          'lines[].variantId': '$line.variantId',
          'lines[].description': '$line.note',
          'lines[].qty': '$line.qty',
          'lines[].unitPrice': '$line.unitPrice',
          'lines[].accountRole': 'service',
        },
      },
    },
    { id: 'close', label: 'Kapat', from: ['invoiced'], to: 'closed' },
  ],
  lines: {
    label: 'İşler',
    fields: [
      { name: 'variantId', type: 'relation', label: 'Ürün', target: 'product.variant' },
      { name: 'note', type: 'text', required: true, label: 'Açıklama' },
      { name: 'qty', type: 'decimal', required: true, label: 'Miktar' },
      { name: 'unitPrice', type: 'money', required: true, label: 'Birim fiyat' },
    ],
    amount: { label: 'Tutar', quantity: 'qty', price: 'unitPrice' },
    totals: [{ field: 'amount', label: 'Toplam' }],
  },
  lookups: [
    { field: 'partnerId', source: 'taxNumber', label: 'Vergi no' },
    { field: 'invoiceId', source: 'totals.total', label: 'Fatura toplamı' },
  ],
  listens: [
    {
      id: 'invoice-posted',
      event: 'finance.invoice-posted.v1',
      action: 'update',
      when: [{ path: 'direction', equals: 'out' }],
      match: { path: 'invoiceId', field: 'invoiceId' },
      set: { dueOn: '$dueDate' },
      transition: 'close',
    },
  ],
  panelSlot: true,
  panels: [
    { slot: 'contacts.partner-panel', input: 'partnerId', field: 'partnerId', title: 'Carinin servis fişleri' },
    { slot: 'finance.invoice-panel', input: 'invoiceId', field: 'invoiceId' },
  ],
}

describe('module builder · modüller arası erişim', () => {
  let tmp = ''
  let harness: HttpHarness
  let client: CookieClient
  let companyId = ''
  let partnerId = ''
  let admin = ''
  let clerk = ''
  let approver = ''
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const ok = (...argv: string[]) => expect(atlas(...argv), `${argv.join(' ')}: ${out.at(-1)}`).toBe(0)
  const file = (path: string) => join(tmp, 'addons/servis', path)
  const read = (path: string) => readFileSync(file(path), 'utf8')
  const cmd = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const ask = <T>(name: string, input: unknown = {}, as?: string) => harness.query<T>(name, input, companyId, as)
  const step = (id: string, o: Order, as = admin) => cmd<Order>(`servis.${id}-order.v1`, { id: o.id, version: o.version }, as)
  const order = (id: string) => ask<Order>('servis.get-order.v1', { id })
  const settle = async () => {
    const result = await harness.drainOutbox()
    expect(result).toMatchObject({ retried: 0, dead: 0 })
  }
  const create = (name: string, unitPrice = '100') =>
    cmd<Order>('servis.create-order.v1', { name, partnerId, lines: [{ note: 'Bakım', qty: '2', unitPrice }] })
  const generated = (definition: unknown, ...more: string[]) => {
    const path = join(tmp, 'definition.json')
    writeFileSync(path, JSON.stringify(definition))
    return atlas('make:entity', 'servis', '--from', path, ...more)
  }
  const node = (...args: string[]) => {
    const r = spawnSync(process.execPath, args, { cwd: tmp, encoding: 'utf8' })
    return { ok: r.status === 0, output: r.stdout + r.stderr }
  }

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-access-'))
    for (const id of ['base', 'contacts', 'product', 'finance'])
      cpSync(join(ROOT, 'addons', id), join(tmp, 'addons', id), {
        recursive: true,
        filter: (src) => !src.includes('node_modules'),
      })
    ok('module:new', 'servis', '--name', 'Servis')
    expect(generated(ORDER), out.at(-1)).toBe(0)
    // Komut satırı bayrakları: olaydan yeni kayıt ve alan güncelleme, bağlı bilgi
    ok(
      'make:entity', 'servis', 'task', '--label', 'Görev', '--plural-label', 'Görevler',
      '--fields', 'name:text!=Ad,note:text=Not,partnerId:relation(contacts.partner)!=Cari',
      '--lookups', 'partnerId.riskStatus=Risk',
      '--listens',
      JSON.stringify([
        { id: 'partner-created', event: 'contacts.partner-created.v1', action: 'create', set: { name: '$name', partnerId: '$partnerId', note: 'Hoş geldin araması' } },
        { id: 'risk', event: 'contacts.partner-risk-changed.v1', action: 'update', match: { path: 'partnerId', field: 'partnerId' }, set: { note: '$reason' } },
      ])
    )
    harness = await startHttpApp({
      installModules: ['base', 'contacts', 'product', 'finance', 'servis'],
      env: { ATLAS_ADDONS_PATH: join(tmp, 'addons'), ATLAS_MODULE_BUILDER: 'true' },
    })
    const setup = await harness.dispatch<{ companyId: string; userId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    admin = setup.userId
    const user = async (name: string, permissions: string[]) => {
      const role = await cmd<{ id: string }>('base.create-role.v1', { name: `${name} rolü`, permissions })
      const u = await cmd<{ id: string }>('base.create-user.v1', { name, email: `${name}@acme.test`, roleIds: [role.id] })
      return { role: role.id, id: u.id }
    }
    clerk = (await user('teknisyen', ['servis.order.read', 'servis.order.confirm', 'servis.order.invoice'])).id
    const boss = await user('mudur', ['base.approval.read'])
    approver = boss.id
    await cmd('base.create-approval-rule.v1', {
      name: 'Büyük servis fişi',
      documentType: 'servis.order-confirm',
      priority: 1,
      minAmount: '1000',
      currency: 'TRY',
      steps: [{ approverType: 'role_any', approverId: boss.role }],
    })
    const [office] = (await ask<{ taxOffices: Array<{ id: string }> }>('contacts.get-partner-lookups.v1', { sets: ['taxOffices'] })).taxOffices
    partnerId = (
      await cmd<{ id: string }>('contacts.create-partner.v1', {
        kind: 'company', name: 'Delta Gıda A.Ş.', countryCode: 'TR', taxNumber: '1234567808', taxOfficeId: office!.id, roles: ['customer'],
      })
    ).id
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen kod tip denetiminden, birim testlerinden ve sözleşme kuralından geçer', () => {
    const tsconfig = join(tmp, 'typecheck.json')
    writeFileSync(
      tsconfig,
      JSON.stringify({
        extends: join(ROOT, 'tsconfig.base.json'),
        include: ['addons/servis/**/*.ts'],
        compilerOptions: { noEmit: true },
      })
    )
    expect(node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', tsconfig).output).toBe('')
    writeFileSync(join(tmp, 'vitest.config.mjs'), 'export default {}\n')
    const vitest = node(join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--root', tmp, 'addons/servis')
    expect(vitest.ok, vitest.output).toBe(true)
    // Başka modülün contracts klasörü yalnızca infrastructure/adapters içinden import edilir.
    expect(atlas('module:validate', 'servis', '--strict'), out.join('\n')).toBe(0)
    const manifest = JSON.parse(read('module.json')) as { dependencies: { required: object }; events: { subscribes: string[] } }
    expect(Object.keys(manifest.dependencies.required).sort()).toEqual(['base', 'contacts', 'finance', 'product'])
    expect(manifest.events.subscribes).toContain('finance.invoice-posted.v1')
  }, 120_000)

  it('olay yeni kayıt açar ve alan günceller', async () => {
    await settle()
    const [task] = await ask<Task[]>('servis.list-tasks.v1')
    expect(task).toMatchObject({ name: 'Delta Gıda A.Ş.', partnerId, note: 'Hoş geldin araması' })
    await cmd('contacts.set-partner-risk-status.v1', { id: partnerId, status: 'watch', reason: 'Geciken ödeme' })
    await settle()
    expect(await ask<Task>('servis.get-task.v1', { id: task!.id })).toMatchObject({ note: 'Geciken ödeme' })
  })

  it('tutar sınırın altındaysa onaysız geçer; üstündeyse onay bekler ve onaylanınca ilerler', async () => {
    expect(await step('confirm', await create('Küçük iş'))).toMatchObject({ status: 'confirmed', approvalRequestId: null })
    const waiting = await step('confirm', await create('Büyük iş', '900'))
    expect(waiting).toMatchObject({ status: 'pending_approval' })
    expect((await client.get(`/servis/orders/${waiting.id}`)).text).toContain(`/base/approvals/${waiting.approvalRequestId}`)
    await cmd('base.approve-request.v1', { id: waiting.approvalRequestId }, approver)
    await settle()
    expect(await order(waiting.id)).toMatchObject({ status: 'confirmed', approvalRequestId: null, approvalNote: '' })
  })

  it('ret kaydı taslağa döndürür ve nedeni gösterir; bekleyen kayıt geri alınınca talep kapanır', async () => {
    const waiting = await step('confirm', await create('Pahalı iş', '5000'))
    await cmd('base.reject-request.v1', { id: waiting.approvalRequestId, comment: '<b>Teklif</b> yok' }, approver)
    await settle()
    const rejected = await order(waiting.id)
    expect(rejected).toMatchObject({ status: 'draft', approvalRequestId: null, approvalNote: 'Onay reddedildi: <b>Teklif</b> yok' })
    const page = (await client.get(`/servis/orders/${waiting.id}`)).text
    expect(page).toContain('Onay reddedildi: &lt;b&gt;Teklif&lt;/b&gt; yok')

    const again = await step('confirm', rejected)
    expect(await step('reopen', again)).toMatchObject({ status: 'draft', approvalRequestId: null, approvalNote: '' })
    expect(await ask('base.get-approval-request.v1', { id: again.approvalRequestId }, admin)).toMatchObject({ status: 'withdrawn' })
    await settle()
    expect(await order(waiting.id)).toMatchObject({ status: 'draft' })
  })

  it('onay izni olmayana eksik izin söylenir; fatura izni olmayanın düğmesi hiçbir şey değiştirmez', async () => {
    await expect(step('confirm', await create('Yetkisiz'), clerk)).rejects.toThrow(/base\.approval\.read/)
    const confirmed = await step('confirm', await create('Faturasız'))
    await expect(step('invoice', confirmed, clerk)).rejects.toThrow()
    expect(await order(confirmed.id)).toMatchObject({ status: 'confirmed', invoiceId: null, version: confirmed.version })
  })

  it('düğme fatura açar, kimliğini saklar; fatura kesinleşince olay kaydı kapatır', async () => {
    const invoiced = await step('invoice', await step('confirm', await create('Yıllık bakım')))
    expect(invoiced).toMatchObject({ status: 'invoiced' })
    const invoice = await ask<{ partnerId: string; notes: string; lines: Array<{ qty: string; description: string }> }>(
      'finance.get-invoice.v1',
      { id: invoiced.invoiceId }
    )
    expect(invoice).toMatchObject({ partnerId, notes: 'Yıllık bakım', lines: [{ description: 'Bakım' }] })

    const event = (direction: string) => ({
      invoiceId: invoiced.invoiceId, invoiceNo: 'FT-1', direction, type: 'invoice', partnerId, invoiceDate: '2026-03-01', dueDate: '2026-03-31',
      currencyCode: 'TRY', rate: '1', supplierInvoiceNo: '', returnOfInvoiceId: null, source: null, taxes: [], lines: [],
      totals: { subtotal: '200.00', discount: '0.00', tax: '0.00', withholding: '0.00', total: '200.00', payable: '200.00', totalLocal: '200.00', payableLocal: '200.00' },
    })
    await harness.deliverEvent('finance.invoice-posted.v1', event('in'), companyId, 'evt-in')
    expect(await order(invoiced.id)).toMatchObject({ status: 'invoiced' })
    await harness.deliverEvent('finance.invoice-posted.v1', event('out'), companyId, 'evt-out')
    const closed = await order(invoiced.id)
    expect(closed).toMatchObject({ status: 'closed', dueOn: '2026-03-31' })
    // Aynı olay ikinci kez gelince kayıt değişmez.
    await harness.deliverEvent('finance.invoice-posted.v1', event('out'), companyId, 'evt-out')
    expect(await order(invoiced.id)).toMatchObject({ version: closed.version })
  })

  it('kayıt ekranında bağlı bilgiler, cari ve fatura ekranında panel görünür', async () => {
    const [first] = await ask<Order[]>('servis.list-orders.v1')
    const withInvoice = (await ask<Order[]>('servis.list-orders.v1')).find((o) => o.invoiceId)!
    const form = (await client.get(`/servis/orders/${withInvoice.id}`)).text
    expect(form).toContain('Bağlı kayıt bilgileri')
    expect(form).toContain('1234567808')
    expect(form).toContain('Fatura toplamı')
    expect(form).toMatch(/Fatura toplamı[\s\S]{0,200}200,00/)
    // Taslak faturanın numarası yoktur; bağlantı ham kimlik yerine carinin adını gösterir.
    const invoices = await ask<Array<{ value: string; label: string }>>('servis.list-order-link-choices.v1', { source: 'financeInvoice' })
    expect(invoices).toContainEqual({ value: withInvoice.invoiceId, label: 'Delta Gıda A.Ş.' })
    const partner = (await client.get(`/contacts/partners/${partnerId}`)).text
    expect(partner).toContain('Carinin servis fişleri')
    expect(partner).toContain(`/servis/orders/${first!.id}`)
    const invoice = await client.get(`/finance/invoices/${withInvoice.invoiceId}`)
    expect(invoice.text).toContain('data-panel="servis.order-invoice-panel"')
    expect(invoice.text).toContain(withInvoice.no)
  })

  it('seçim listesi kendi sorgusundan gelir; cariyi göremeyen kullanıcıda ekran yine açılır', async () => {
    const choices = await ask<Array<{ value: string; label: string }>>('servis.list-order-link-choices.v1', { source: 'contactsPartner' })
    expect(choices).toEqual([{ value: partnerId, label: expect.stringContaining('Delta Gıda A.Ş.') }])
    await expect(ask('servis.list-order-link-choices.v1', { source: 'contactsPartner' }, clerk)).rejects.toThrow()
    const [any] = await ask<Order[]>('servis.list-orders.v1')
    expect(await ask('servis.get-order-linked.v1', { id: any!.id }, clerk)).toEqual([])
  })

  it('düzenleyici diğer modüllerin sözleşmelerini listeler; değişmeyen kayıt dosya değiştirmez', async () => {
    const page = await client.get('/_dev/builder/modules/servis/entities/order')
    for (const text of ['Diğer modüller', 'finance.create-invoice.v1', 'finance.invoice-posted.v1', 'contacts.partner-panel'])
      expect(page.text).toContain(text)
    const form = { kind: 'entity', module: 'servis', mode: 'update', payload: read('builder/order.json') }
    const preview = await client.post('/_dev/builder/preview', form, { accept: 'application/json' })
    expect(preview.status, preview.text).toBe(200)
    expect((JSON.parse(preview.text) as { files: unknown[] }).files).toEqual([])
  })

  it('döngü kuran, isteğe bağlı bağımlılığa giden ve contracts dışındaki erişim reddedilir', () => {
    const attempt = (module: string, change: object) => {
      const path = join(tmp, 'definition.json')
      const base = { version: 1, name: 'probe', fields: [{ name: 'name', type: 'text', required: true }, { name: 'refId', type: 'text' }] }
      const states = [{ id: 'draft' }, { id: 'done' }]
      writeFileSync(path, JSON.stringify({ ...base, states, transitions: [{ id: 'finish', from: ['draft'], to: 'done' }], ...change }))
      expect(atlas('make:entity', module, '--from', path)).toBe(2)
      return out.at(-1)
    }
    const call = (command: string, input = {}) => ({
      transitions: [{ id: 'finish', from: ['draft'], to: 'done', call: { command, input } }],
    })
    expect(attempt('contacts', call('servis.create-task.v1', { name: '$name', partnerId: '$name' }))).toMatch(/döngü/)
    expect(attempt('finance', call('product.create-category.v1', { code: '$name', name: '$name' }))).toMatch(/isteğe bağlı/)
    expect(attempt('servis', call('finance.gizli-komut.v1'))).toMatch(/contracts klasöründe .* komutu yok/)
    expect(attempt('servis', call('finance.create-payment.v1', { partnerId: '$name', direction: 'in' }))).toMatch(/zorunlu "amount"/)
    expect(attempt('servis', { panels: [{ slot: 'contacts.yok', input: 'partnerId', field: 'refId' }] })).toMatch(/panel yuvası yok/)
    expect(existsSync(file('builder/probe.json'))).toBe(false)
  })

  it('güncelleme: dinleyici kaldırılınca dosyası silinir, elle değiştirilmişse silinmez', () => {
    const task = JSON.parse(read('builder/task.json')) as { listens?: unknown }
    const { listens: _listens, ...without } = task
    const events = 'infrastructure/adapters/task-events.ts'
    const original = read(events)
    appendFileSync(file(events), '// elle eklendi\n')
    expect(generated(without, '--update')).toBe(2)
    expect(out.at(-1)).toMatch(/elle değiştirilmiş/)
    writeFileSync(file(events), original)
    expect(generated(without, '--update'), out.at(-1)).toBe(0)
    expect(existsSync(file(events))).toBe(false)
    expect(read('index.ts')).not.toMatch(/registerTaskEvents|taskEventCommandHandlers/)
    expect(read('index.ts')).toContain('registerOrderEvents(ctx.events.subscribe)')
    // Onay sonradan eklenir: kolonlar yeni migration'la gelir; kaldırılamaz.
    const flow = { ...without, states: [{ id: 'open' }, { id: 'done' }], transitions: [{ id: 'finish', from: ['open'], to: 'done', approval: {} }] }
    expect(generated(flow, '--update'), out.at(-1)).toBe(0)
    expect(read('infrastructure/migrations/0003_update_servis_tasks.sql')).toContain('ADD COLUMN approval_request_id TEXT;')
    expect(read('index.ts')).toContain('taskActions(commandsBus)')
    expect(generated({ ...flow, transitions: [{ id: 'finish', from: ['open'], to: 'done' }] }, '--update')).toBe(2)
    const check = node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(tmp, 'typecheck.json'))
    expect(check.output).toBe('')
  }, 60_000)
})
