/** e-Belge · Kurulum · Kurulum rehberi: sırasıyla ne yapılacak, ne eksik. */
import { translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetSetupStatus, type SetupStepKey } from '../../../contracts/index.ts'

const STEPS: Readonly<Record<SetupStepKey, { title: string; text: string; action: string }>> = translated({
  company: { title: 'Şirket bilgisi', text: 'Unvan, VKN, vergi dairesi ve adres her belgede gönderici olarak yazılır.', action: 'Şirket kartını aç' },
  provider: { title: 'Entegratör', text: 'Belgeleri GİB’e özel entegratörünüz iletir. Kullanıcı bilgilerini girip bağlantıyı sınayın.', action: 'Entegratörü ayarla' },
  series: { title: 'Belge serileri', text: 'Her belge türü üç harfli bir seriden numara alır. Entegratörde tanımlı serilerle aynı olmalıdır.', action: 'Serileri düzenle' },
  start: { title: 'Kullanım başlangıcı', text: 'Girdiğiniz tarihten sonra kesinleşen faturalar ve sevkler e-belgeye dönüşür.', action: 'Tarihleri gir' },
  taxpayers: { title: 'Carilerin mükellefiyeti', text: 'Başlangıç tarihi girilince cariler kendiliğinden sorgulanır; e-Fatura mı e-Arşiv mi kesileceği buna göre belirlenir.', action: 'Sorguları gör' },
})

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { steps, companyId, started } = await ctx.queries.ask(GetSetupStatus, {})
  const [canCompany, canProvider, canQuery] = await Promise.all([ctx.can('base.company.read'), ctx.can('edocument.provider.manage'), ctx.can('edocument.taxpayer.query')])
  const href: Record<SetupStepKey, string> = {
    company: canCompany ? `/base/companies/${companyId}` : '',
    provider: canProvider ? ctx.url('provider.show') : '',
    series: ctx.url('series.index'),
    start: ctx.url('settings.show'),
    taxpayers: canQuery ? ctx.url('taxpayers.index') : '',
  }
  const current = steps.find((s) => !s.done)
  const done = steps.filter((s) => s.done).length
  return respond.view('edocument::setup', {
    started,
    complete: !current,
    progress: `${done} / ${steps.length}`,
    bar: steps.map((s) => ({ id: s.key, label: STEPS[s.key].title, completed: s.done, active: s === current })),
    steps: steps.map((s, i) => ({ ...STEPS[s.key], no: i + 1, done: s.done, current: s === current, notes: s.notes, href: href[s.key] })),
    workspaceUrl: ctx.url('workspace.index'),
  })
}
