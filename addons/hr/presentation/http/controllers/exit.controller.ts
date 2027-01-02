/** İnsan kaynakları · Çıkış planı: bildirim tarihi, ihbar süresi, son gün ve çıkış nedeni (ADR-0083). */
import { ValidationError, __, dateText, decimalText } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetEmployment, GetExitPlan, UpdateEmployment, type EmploymentDto } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { terminationCodeOptions } from './options.ts'

interface Values {
  noticeOn: string
  endDate: string
  terminationCodeId: string
  terminationReason: string
}
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Kıdem metni: "2 yıl 3 ay 4 gün" */
const seniorityText = (s: { years: number; months: number; days: number }): string =>
  [s.years ? __('{count} yıl', { count: s.years }) : '', s.months ? __('{count} ay', { count: s.months }) : '', s.days ? __('{count} gün', { count: s.days }) : ''].filter(Boolean).join(' ') || __('{count} gün', { count: 0 })

async function page(ctx: HttpRequestContext, record: EmploymentDto, values: Values, failure?: FormFailure): Promise<HttpResponse> {
  const dates = { ...(DATE.test(values.noticeOn) ? { noticeOn: values.noticeOn } : {}), ...(DATE.test(values.endDate) ? { endDate: values.endDate } : {}) }
  // Takvimde olmayan tarihte bilgi kutusu kayıttaki tarihlerle dolar; hata alanın altında görünür.
  const plan = await ctx.queries.ask(GetExitPlan, { id: record.id, ...dates }).catch((error: unknown) => {
    if (error instanceof ValidationError) return ctx.queries.ask(GetExitPlan, { id: record.id })
    throw error
  })
  const needsNotice = !plan.inProbation && !plan.fixedTerm
  const facts = [
    { label: __('Kıdem'), value: seniorityText(plan.seniority) },
    { label: __('İhbar süresi'), value: plan.inProbation ? __('Deneme süresi içinde, ihbar gerekmez') : plan.fixedTerm ? __('Belirli süreli sözleşmede ihbar süresi yoktur') : __('{weeks} hafta', { weeks: plan.noticeWeeks }) },
    ...(!needsNotice ? [] : [{ label: __('İhbar çalışılırsa son gün'), value: dateText(plan.noticeLastDay) }]),
    { label: __('Kalan yıllık izin'), value: __('{count} gün', { count: decimalText(plan.balance.remaining) }) },
    { label: __('İbraname en erken'), value: dateText(plan.releaseFrom) },
  ]
  const short = needsNotice && DATE.test(values.endDate) && !failure ? Math.round((Date.parse(plan.noticeLastDay) - Date.parse(values.endDate)) / 86_400_000) : 0
  return respond.view(
    'hr::employments/exit',
    {
      record,
      name: plan.employeeName,
      values,
      failure: failure ?? null,
      facts,
      shortNotice: short > 0 ? __('Son çalışma günü ihbar süresinin bitiminden {days} gün önce. Haklı neden ya da anlaşma yoksa kalan süre için ihbar tazminatı doğabilir.', { days: short }) : '',
      editable: record.status === 'active' && (await ctx.can('hr.employment.update')),
      planned: !!record.endDate,
      options: { terminationCodeId: await terminationCodeOptions(ctx) },
      links: { action: ctx.url('employments.exit-store', { id: record.id }), show: ctx.url('employments.show', { id: record.id }), index: ctx.url('employments.index') },
    },
    failure ? 422 : 200
  )
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEmployment, { id: ctx.params.id! })
  return page(ctx, record, { noticeOn: record.noticeOn ?? localDate(new Date()), endDate: record.endDate ?? '', terminationCodeId: record.terminationCodeId ?? '', terminationReason: record.terminationReason })
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const d = await ctx.queries.ask(GetEmployment, { id: ctx.params.id! })
  const cancel = str(ctx.body.intent) === 'cancel'
  const v: Values = cancel ? { noticeOn: '', endDate: '', terminationCodeId: '', terminationReason: '' } : { noticeOn: str(ctx.body.noticeOn), endDate: str(ctx.body.endDate), terminationCodeId: str(ctx.body.terminationCodeId), terminationReason: str(ctx.body.terminationReason) }
  // "Hesapla" yalnızca süreleri yeniler.
  if (str(ctx.body.intent) === 'preview') return page(ctx, d, v)
  try {
    if (!cancel && !v.endDate) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'endDate', message: __('zorunlu') }])
    await ctx.commands.dispatch(UpdateEmployment, {
      id: d.id,
      version: Number(ctx.body.version) || d.version,
      employeeId: d.employeeId,
      startDate: d.startDate,
      departmentId: d.departmentId,
      positionId: d.positionId,
      ...(d.managerId ? { managerId: d.managerId } : {}),
      contractType: d.contractType,
      workType: d.workType,
      ...(d.probationEnd ? { probationEnd: d.probationEnd } : {}),
      ...(d.contractEnd ? { contractEnd: d.contractEnd } : {}),
      sgkWorkplace: d.sgkWorkplace,
      sgkNo: d.sgkNo,
      ...(v.noticeOn ? { noticeOn: v.noticeOn } : {}),
      ...(v.endDate ? { endDate: v.endDate } : {}),
      ...(v.terminationCodeId ? { terminationCodeId: v.terminationCodeId } : {}),
      terminationReason: v.terminationReason,
    })
    return respond.redirect(`${ctx.url('employments.show', { id: d.id })}?saved=1`)
  } catch (error) {
    return page(ctx, d, v, formFailure(error))
  }
}
