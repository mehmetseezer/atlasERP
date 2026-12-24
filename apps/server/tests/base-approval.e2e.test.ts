/**
 * Base onay motoru (Modül Kitapçığı 5.3, base kabul senaryosu 5): tutar sınırlı kural, sıralı
 * adımlar, rol onaycısı, kendi belgesini onaylayamama, ret gerekçesi, geri çekme.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { localDate } from '@atlas/sdk'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

interface RequestDto {
  id: string
  no: string
  status: string
  step: number
  stepCount: number
}
interface Detail extends RequestDto {
  canAct: boolean
  cannotActReason: string | null
  canWithdraw: boolean
  steps: Array<{ step: number; state: string; approvers: Array<{ name: string; approved: boolean }> }>
  actions: Array<{ action: string; userName: string; comment: string; onBehalfOfName?: string | null }>
}

describe('Base onay akışı', () => {
  let harness: HttpHarness
  let companyId: string
  let adminId: string
  const users: Record<string, string> = {}
  const roles: Record<string, string> = {}

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base'] })
    const setup = await harness.dispatch<{ companyId: string; userId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: 'admin@acme.test', password: 'Yonetici-Parola-1' },
    })
    companyId = setup.companyId
    adminId = setup.userId
    for (const name of ['Satış', 'Satış müdürü', 'Finans']) {
      roles[name] = (
        await harness.dispatch<{ id: string }>(
          'base.create-role.v1',
          { name, permissions: ['base.approval.read'] },
          companyId
        )
      ).id
    }
    const people: Array<[string, string]> = [
      ['satici', 'Satış'],
      ['mudur1', 'Satış müdürü'],
      ['mudur2', 'Satış müdürü'],
      ['finans', 'Finans'],
    ]
    for (const [key, role] of people) {
      users[key] = (
        await harness.dispatch<{ id: string }>(
          'base.create-user.v1',
          { name: key, email: `${key}@acme.test`, roleIds: [roles[role]] },
          companyId
        )
      ).id
    }
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
  })

  const run = <T>(name: string, input: unknown, as?: string) => harness.dispatch<T>(name, input, companyId, as)
  const q = <T>(name: string, input: unknown, as?: string) => harness.query<T>(name, input, companyId, as)
  let docSeq = 0
  const request = (amount: string, as = users.satici) =>
    run<{ required: boolean; requestId?: string; no?: string }>(
      'base.request-approval.v1',
      {
        documentType: 'sales.order',
        documentId: `SO-${++docSeq}`,
        documentNo: `SS-2026-${docSeq}`,
        title: `Satış siparişi ${docSeq}`,
        amount,
        currency: 'TRY',
        link: `/sales/orders/SO-${docSeq}`,
      },
      as
    )

  it('kural doğrulanır: tutar koşulunda para birimi zorunlu, üst sınır alttan büyük', async () => {
    await expect(
      run('base.create-approval-rule.v1', {
        name: 'Hatalı',
        documentType: 'sales.order',
        priority: 10,
        minAmount: '500',
        maxAmount: '100',
        steps: [{ approverType: 'role_any', approverId: roles['Satış müdürü'] }],
      })
    ).rejects.toThrow(/maxAmount|currency|işaretli|Geçersiz/)
    await expect(
      run('base.create-approval-rule.v1', {
        name: 'Rolsüz',
        documentType: 'sales.order',
        priority: 10,
        steps: [{ approverType: 'role_any', approverId: 'yok' }],
      })
    ).rejects.toThrow(/işaretli/)
    await expect(
      run('base.create-approval-rule.v1', { name: 'Adımsız', documentType: 'satis', priority: 10, steps: [] })
    ).rejects.toThrow()
  })

  it('100.000 TRY altı onaysız; üstü müdür ve finans onayından sırayla geçer', async () => {
    const rule = await run<{ id: string; steps: Array<{ approverName: string }> }>('base.create-approval-rule.v1', {
      name: 'Büyük satış siparişi',
      documentType: 'sales.order',
      priority: 10,
      minAmount: '100000',
      currency: 'TRY',
      steps: [
        { approverType: 'role_any', approverId: roles['Satış müdürü'] },
        { approverType: 'user', approverId: users.finans },
      ],
    })
    expect(rule.steps.map((s) => s.approverName)).toEqual(['Satış müdürü', 'finans'])

    expect(await request('99999.99')).toEqual({ required: false })

    const res = await request('150000')
    expect(res).toMatchObject({ required: true })
    expect(res.no).toMatch(/^ONY-\d{4}-\d{5}$/)
    const id = res.requestId!

    const own = await q<Detail>('base.get-approval-request.v1', { id }, users.satici)
    expect(own).toMatchObject({ status: 'pending', step: 1, stepCount: 2, canAct: false, canWithdraw: true })
    expect(own.cannotActReason).toMatch(/Kendi belgenizi/)
    await expect(run('base.approve-request.v1', { id }, users.satici)).rejects.toThrow(/Kendi belgenizi/)
    await expect(run('base.approve-request.v1', { id }, users.finans)).rejects.toThrow(/onaylayıcısı değilsiniz/)

    const toMudur2 = await q<RequestDto[]>('base.list-approval-requests.v1', { scope: 'to-me' }, users.mudur2)
    expect(toMudur2.map((r) => r.id)).toContain(id)
    expect(await q<RequestDto[]>('base.list-approval-requests.v1', { scope: 'to-me' }, users.finans)).toEqual([])

    const afterStep1 = await run<RequestDto>('base.approve-request.v1', { id, comment: 'Uygun' }, users.mudur1)
    expect(afterStep1).toMatchObject({ status: 'pending', step: 2 })
    // Adımdaki diğer müdür artık listede görmez; sıra finansta.
    expect(
      (await q<RequestDto[]>('base.list-approval-requests.v1', { scope: 'to-me' }, users.mudur2)).map((r) => r.id)
    ).not.toContain(id)
    expect(
      (await q<RequestDto[]>('base.list-approval-requests.v1', { scope: 'to-me' }, users.finans)).map((r) => r.id)
    ).toContain(id)

    const done = await run<RequestDto>('base.approve-request.v1', { id }, users.finans)
    expect(done.status).toBe('approved')
    const detail = await q<Detail>('base.get-approval-request.v1', { id }, users.satici)
    expect(detail.steps.map((s) => s.state)).toEqual(['done', 'done'])
    expect(detail.actions.map((a) => [a.action, a.userName])).toEqual([
      ['approve', 'mudur1'],
      ['approve', 'finans'],
    ])
    await expect(run('base.approve-request.v1', { id }, users.mudur2)).rejects.toThrow(/artık onay beklemiyor/)
  })

  it('aynı belge için ikinci açık talep açılamaz', async () => {
    const input = {
      documentType: 'sales.order',
      documentId: 'SO-TEKRAR',
      documentNo: 'SS-TEKRAR',
      title: 'Tekrar',
      amount: '200000',
      currency: 'TRY',
    }
    await run('base.request-approval.v1', input, users.satici)
    await expect(run('base.request-approval.v1', input, users.satici)).rejects.toThrow(/zaten onay bekliyor/)
  })

  it('ret gerekçe ister; talep sahibi geri çekebilir, başkası çekemez', async () => {
    const a = (await request('300000')).requestId!
    await expect(run('base.reject-request.v1', { id: a }, users.mudur1)).rejects.toThrow()
    const rejected = await run<RequestDto>(
      'base.reject-request.v1',
      { id: a, comment: 'İskonto çok yüksek' },
      users.mudur1
    )
    expect(rejected.status).toBe('rejected')

    const b = (await request('300000')).requestId!
    await expect(run('base.withdraw-approval.v1', { id: b }, users.mudur1)).rejects.toThrow(/talep sahibi/)
    expect((await run<RequestDto>('base.withdraw-approval.v1', { id: b }, users.satici)).status).toBe('withdrawn')
  })

  it('"roldeki herkes" adımı bütün onaylayıcıları bekler', async () => {
    await run('base.create-approval-rule.v1', {
      name: 'İndirim talebi',
      documentType: 'sales.discount',
      priority: 10,
      steps: [{ approverType: 'role_all', approverId: roles['Satış müdürü'] }],
    })
    const res = await run<{ requestId: string }>(
      'base.request-approval.v1',
      { documentType: 'sales.discount', documentId: 'D-1', documentNo: 'IND-1', title: 'İndirim' },
      users.satici
    )
    expect((await run<RequestDto>('base.approve-request.v1', { id: res.requestId }, users.mudur1)).status).toBe(
      'pending'
    )
    expect((await run<RequestDto>('base.approve-request.v1', { id: res.requestId }, users.mudur2)).status).toBe(
      'approved'
    )
  })

  it('bütün talepleri yalnızca "tümünü görme" izni olan görür; ilgisiz kullanıcı talebi açamaz', async () => {
    await expect(q('base.list-approval-requests.v1', { scope: 'all' }, users.satici)).rejects.toThrow(/izniniz yok/)
    const all = await q<RequestDto[]>('base.list-approval-requests.v1', { scope: 'all' }, adminId)
    expect(all.length).toBeGreaterThanOrEqual(5)
    const mine = await q<RequestDto[]>('base.list-approval-requests.v1', { scope: 'mine' }, users.satici)
    expect(mine.length).toBe(all.length)
    // Finans indirim talebinde ne sahip ne onaylayıcı: talebi göremez.
    const discount = all.find((r) => r.no && r.stepCount === 1 && r.status === 'approved')!
    await expect(q('base.get-approval-request.v1', { id: discount.id }, users.finans)).rejects.toThrow(/bulunamadı/)
  })

  it('onaylayıcı bulunamazsa talep açılmaz', async () => {
    await run('base.create-approval-rule.v1', {
      name: 'Yalnız müdür1',
      documentType: 'sales.return',
      priority: 10,
      steps: [{ approverType: 'user', approverId: users.mudur1 }],
    })
    await expect(
      run(
        'base.request-approval.v1',
        { documentType: 'sales.return', documentId: 'R-1', documentNo: 'IAD-1', title: 'İade' },
        users.mudur1
      )
    ).rejects.toThrow(/onaylayabilecek kullanıcı yok/)
  })

  it('vekâlet: vekil talebi görür ve "vekâleten" onaylar; asıl kullanıcı da görür, ilk işlem geçerlidir (kabul 5)', async () => {
    await run('base.create-approval-rule.v1', {
      name: 'Teklif onayı',
      documentType: 'sales.quotation',
      priority: 10,
      steps: [{ approverType: 'user', approverId: users.finans }],
    })
    const quotation = (n: number) =>
      run<{ requestId: string }>(
        'base.request-approval.v1',
        { documentType: 'sales.quotation', documentId: `Q-${n}`, documentNo: `ST-${n}`, title: `Teklif ${n}` },
        users.satici
      )
    const first = await quotation(1)
    // Vekâlet yokken müdür2 talebi göremez ve onaylayamaz.
    await expect(run('base.approve-request.v1', { id: first.requestId }, users.mudur2)).rejects.toThrow(
      /onaylayıcısı değilsiniz/
    )

    const day = localDate(new Date())
    // Kendine vekâlet, geçmiş tarih ve başkası adına vekâlet (yetkisiz) reddedilir.
    await expect(
      run('base.create-delegation.v1', { delegateId: users.finans, validFrom: day, validTo: day }, users.finans)
    ).rejects.toThrow(/kendisine/)
    await expect(
      run(
        'base.create-delegation.v1',
        { delegateId: users.mudur2, validFrom: '2020-01-01', validTo: '2020-01-02' },
        users.finans
      )
    ).rejects.toThrow(/işaretli/)
    await expect(
      run(
        'base.create-delegation.v1',
        { userId: users.mudur1, delegateId: users.mudur2, validFrom: day, validTo: day },
        users.finans
      )
    ).rejects.toThrow(/Başka kullanıcı adına/)
    const delegation = await run<{ id: string; active: boolean; delegateName: string }>(
      'base.create-delegation.v1',
      {
        delegateId: users.mudur2,
        validFrom: day,
        validTo: day,
        documentTypes: ['sales.quotation'],
        reason: 'Yıllık izin',
      },
      users.finans
    )
    expect(delegation).toMatchObject({ active: true, delegateName: 'mudur2' })
    expect((await q<Array<{ id: string }>>('base.list-delegations.v1', {}, users.mudur2)).map((d) => d.id)).toEqual([
      delegation.id,
    ])

    // Vekil ve asıl kullanıcı talebi görür.
    for (const who of [users.mudur2, users.finans])
      expect(
        (await q<RequestDto[]>('base.list-approval-requests.v1', { scope: 'to-me' }, who)).map((r) => r.id)
      ).toContain(first.requestId)
    expect(await q<Detail>('base.get-approval-request.v1', { id: first.requestId }, users.mudur2)).toMatchObject({
      canAct: true,
    })
    const approved = await run<RequestDto>(
      'base.approve-request.v1',
      { id: first.requestId, comment: 'İzindeyken' },
      users.mudur2
    )
    expect(approved.status).toBe('approved')
    const detail = await q<Detail>('base.get-approval-request.v1', { id: first.requestId }, users.satici)
    expect(detail.actions.map((a) => [a.userName, a.onBehalfOfName])).toEqual([['mudur2', 'finans']])
    const client = harness.client()
    await client.login('admin@acme.test', 'Yonetici-Parola-1')
    const show = await client.get(`/base/approvals/${first.requestId}`)
    expect(show.text).toContain('mudur2 (vekâleten: finans)')
    const page = await client.get('/base/delegations')
    expect(page.status).toBe(200)
    expect(page.text).toContain('Yıllık izin')
    expect(page.text).toContain('Geçerli')
    const bad = await client.post('/base/delegations', {
      delegateId: users.mudur2!,
      validFrom: day,
      validTo: '2000-01-01',
    })
    expect(bad.status).toBe(422)
    expect(bad.text).toContain('başlangıçtan önce olamaz')
    // İlk işlem geçerli: asıl kullanıcı artık işlem yapamaz.
    await expect(run('base.approve-request.v1', { id: first.requestId }, users.finans)).rejects.toThrow(
      /artık onay beklemiyor/
    )

    // Vekâlet belge türüyle sınırlı: satış siparişi talepleri vekile düşmez.
    const order = await request('150000')
    expect(
      (await q<RequestDto[]>('base.list-approval-requests.v1', { scope: 'to-me' }, users.mudur2)).map((r) => r.id)
    ).toContain(order.requestId) // müdür2 bu talebin kendi rolüyle onaylayıcısı
    const second = await quotation(2)
    // Asıl kullanıcı önce işlem yaparsa vekil artık yapamaz.
    await run('base.approve-request.v1', { id: second.requestId }, users.finans)
    await expect(run('base.approve-request.v1', { id: second.requestId }, users.mudur2)).rejects.toThrow(
      /artık onay beklemiyor/
    )

    // Vekâlet kaldırılınca vekil yeni talebi göremez.
    await run('base.revoke-delegation.v1', { id: delegation.id }, users.finans)
    const third = await quotation(3)
    await expect(run('base.approve-request.v1', { id: third.requestId }, users.mudur2)).rejects.toThrow(
      /onaylayıcısı değilsiniz/
    )
    // Vekil, vekâlet sahibi bile olsa kendi belgesini onaylayamaz.
    await run('base.create-delegation.v1', { delegateId: users.satici, validFrom: day, validTo: day }, users.finans)
    await expect(run('base.approve-request.v1', { id: third.requestId }, users.satici)).rejects.toThrow(
      /Kendi belgenizi/
    )
  })
})
