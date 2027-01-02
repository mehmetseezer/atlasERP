/** İnsan kaynakları · Çıktılar: çalışma belgesi, izin formu, yıllık izin kayıt belgesi (ADR-0083). */
import { __, dateText, decimalText, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetLeaveForm, GetLeaveRegister, GetWorkCertificate } from '../../../contracts/index.ts'

const facts = (rows: ReadonlyArray<readonly [string, string]>) => rows.filter(([, value]) => value).map(([label, value]) => ({ label, value }))
const person = (d: { employeeName: string; employeeNumber: string; department: string; position: string }) => [[__('Personel'), d.employeeName], [__('Sicil no'), d.employeeNumber], [__('Departman'), d.department], [__('Pozisyon'), d.position]] as const
const SOURCE: Record<string, string> = translated({ seniority: 'Kıdem hak edişi', manual: 'Elle eklenen', carryover: 'Devir', payout: 'Çıkışta ücreti ödenen' })

export async function certificate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const d = await ctx.queries.ask(GetWorkCertificate, { id: ctx.params.id! })
  const place = { name: d.employeeName, company: d.company.name, start: dateText(d.startDate), position: d.position, department: d.department }
  return respond.view('hr::print/document', {
    company: d.company,
    title: d.endDate ? __('Çalışma belgesi') : __('Çalışma yazısı'),
    left: facts([...person(d), [__('SGK sicil no'), d.sgkNo]]),
    right: facts([[__('Düzenleme tarihi'), dateText(d.date)], [__('İşe giriş'), place.start], [__('İşten ayrılış'), d.endDate ? dateText(d.endDate) : '']]),
    table: null,
    paragraphs: [
      d.endDate
        ? __('{name}, {company} işyerinde {start} ile {end} tarihleri arasında {department} bölümünde {position} olarak çalışmıştır. Bu belge 4857 sayılı İş Kanunu\'nun 28. maddesi gereğince düzenlenmiştir.', { ...place, end: dateText(d.endDate) })
        : __('{name}, {company} işyerinde {start} tarihinden beri {department} bölümünde {position} olarak çalışmaktadır. Bu yazı kişinin isteği üzerine düzenlenmiştir.', place),
    ],
    signatures: [__('İşveren ya da vekili')],
    back: ctx.url('employments.show', { id: ctx.params.id! }),
  })
}

export async function leaveForm(ctx: HttpRequestContext): Promise<HttpResponse> {
  const d = await ctx.queries.ask(GetLeaveForm, { id: ctx.params.id! })
  return respond.view('hr::print/document', {
    company: d.company,
    title: d.approved ? __('İzin formu') : __('İzin formu (onaylanmadı)'),
    left: facts(person(d)),
    right: facts([[__('Talep no'), d.number], [__('Düzenleme tarihi'), dateText(d.date)]]),
    table: {
      head: [],
      rows: [
        [__('İzin türü'), d.typeName],
        [__('Başlangıç'), dateText(d.startDate)],
        [__('Bitiş (dahil)'), dateText(d.endDate)],
        [__('İzin günü'), d.halfDay ? __('{days} (yarım gün)', { days: decimalText(d.days || '0') }) : decimalText(d.days || '0')],
        [__('İşe dönüş'), dateText(d.returnDate)],
        ...(d.balance ? [[__('Kalan yıllık izin'), __('{count} gün', { count: decimalText(d.balance.remaining) })]] : []),
        ...(d.reason ? [[__('Açıklama'), d.reason]] : []),
      ],
    },
    paragraphs: [__('Yukarıda belirtilen tarihlerde izinli sayılmamı rica ederim.')],
    signatures: [`${__('Personel')}\n${d.employeeName}`, `${__('Onaylayan')}\n${d.approverName}`, __('İnsan kaynakları')],
    back: ctx.url('leave-requests.show', { id: ctx.params.id! }),
  })
}

export async function leaveRegister(ctx: HttpRequestContext): Promise<HttpResponse> {
  const d = await ctx.queries.ask(GetLeaveRegister, { employeeId: ctx.params.id! })
  return respond.view('hr::print/document', {
    company: d.company,
    title: __('Yıllık ücretli izin kayıt belgesi'),
    left: facts(person(d)),
    right: facts([[__('İşe giriş'), d.hiredOn ? dateText(d.hiredOn) : ''], [__('Hak edilen (gün)'), decimalText(d.balance.entitled)], [__('Kullanılan (gün)'), decimalText(d.balance.used)], [__('Kalan (gün)'), decimalText(d.balance.remaining)]]),
    table: {
      head: [__('Tarih'), __('Bitiş'), __('Açıklama'), __('Hak edilen'), __('Kullanılan'), __('Kalan'), __('Personel imzası')],
      rows: d.rows.map((r) => [dateText(r.date), r.endDate ? dateText(r.endDate) : '', r.kind === 'use' ? __('İzin {number}', { number: r.number }) : (SOURCE[r.source] ?? ''), r.kind === 'grant' ? decimalText(r.days) : '', r.kind === 'use' ? decimalText(r.days) : '', decimalText(r.remaining), '']),
    },
    paragraphs: d.rows.length ? [] : [__('Yıllık izin hareketi yok.')],
    signatures: [__('İşveren ya da vekili')],
    back: ctx.url('employees.show', { id: ctx.params.id! }),
  })
}
