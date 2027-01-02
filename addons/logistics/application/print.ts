/** Taşıma talimatı ve teslim tutanağı (ADR-0080). Basılan belge Türkçe ve Türkçe biçimdedir. Taşıma irsaliyesinin yerine geçmez. */
import { NotFoundError, __, amountText, dateText, sourceText } from '@atlas/kernel'
import { ID, InputReader, sumDecimals, type PrintDocument, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetDeliveryNotePdf, GetTripInstructionPdf, type PrintedFileDto } from '../contracts/index.ts'
import type { LogisticsDeps } from './deps.ts'
import { stopsOf } from './leg-rules.ts'
import type { OrderRow } from './order.ts'
import { loadSettings } from './settings.ts'

const day = (iso: string | null) => (iso ? dateText(iso, 'dmy.') : '')
const when = (on: string | null, time: string) => [day(on), time].filter(Boolean).join(' ')
const join = (...parts: ReadonlyArray<string | null | undefined>) => parts.filter(Boolean).join(', ')
const load = (o: OrderRow) =>
  join(o.cargo, o.weight_kg && `${amountText(o.weight_kg, { min: 0, max: 3, format: 'comma' })} kg`, o.pallets ? sourceText('{pallets} palet ya da kap', { pallets: String(o.pallets) }) : '', o.un_no && `UN ${o.un_no}`)

const readId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function printQueryHandlers(deps: LogisticsDeps) {
  const { t, s } = deps
  async function issuer(): Promise<PrintDocument['issuer']> {
    const [company, logo] = await Promise.all([s.company(), s.companyLogo()])
    return {
      ...(logo ? { logo } : {}),
      name: company.legalName,
      lines: [company.address, [company.phone, company.email].filter(Boolean).join(' · '), [company.taxOffice, company.taxNumber].filter(Boolean).join(' ')],
    }
  }
  /** Seferin şoförü; kendi sürücümüzü görme izni yoksa boş */
  async function driverOf(trip: { driver_id: string | null; carrier_driver_id: string | null }) {
    if (trip.carrier_driver_id) return t.carrierDrivers.findOne({ id: trip.carrier_driver_id })
    return trip.driver_id ? s.driver(trip.driver_id) : undefined
  }

  const instruction: QueryHandlerRegistration<{ id: string }, PrintedFileDto> = {
    query: GetTripInstructionPdf,
    access: { permission: 'logistics.trip.read' },
    validate: readId,
    async handle({ id }, ctx) {
      const trip = await t.trips.findOne({ id })
      if (!trip) throw new NotFoundError(__('Sefer bulunamadı.'))
      const orders = await t.orders.find({ trip_id: id }, { orderBy: [['load_on', 'asc'], ['number', 'asc']] })
      const carrier = trip.carrier_id ? await t.carriers.findOne({ id: trip.carrier_id }) : undefined
      const vehicle = trip.carrier_vehicle_id ? await t.carrierVehicles.findOne({ id: trip.carrier_vehicle_id }) : undefined
      const [driver, { instructionTerms }] = await Promise.all([driverOf(trip), loadSettings(t.settings)])
      const row = (o: OrderRow, what: string, place: string, address: string, contact: string, at: string, goods: string) => ({ cells: [o.number, what, join(place, address, contact), at, goods] })
      return {
        filename: `${trip.number}.pdf`,
        data: await ctx.documents.pdf({
          title: sourceText('Taşıma talimatı'),
          number: trip.number,
          issuer: await issuer(),
          parties: [
            ...(carrier ? [{ title: sourceText('Nakliyeci'), name: carrier.name, lines: [carrier.phone] }] : []),
            { title: sourceText('Araç ve şoför'), name: [trip.plate, vehicle?.trailer_plate].filter(Boolean).join(' / ') || sourceText('Plaka bekleniyor'), lines: [join(driver?.name, driver?.phone)] },
          ],
          facts: [{ label: sourceText('Çıkış günü'), value: day(trip.departs_on) }, ...(trip.returns_on ? [{ label: sourceText('Tahmini bitiş'), value: day(trip.returns_on) }] : [])],
          table: {
            columns: [{ label: sourceText('İş no') }, { label: sourceText('İşlem') }, { label: sourceText('Yer ve yetkili'), fill: true }, { label: sourceText('Gün') }, { label: sourceText('Yük') }],
            rows: orders.flatMap((o) => [
              row(o, sourceText('Yükle'), o.load_place, o.load_address, o.load_contact, when(o.load_on, o.load_time), load(o)),
              ...stopsOf(o).map((x) => row(o, x.kind === 'load' ? sourceText('Yükle') : sourceText('İndir'), x.place, x.address, x.contact, '', '')),
              row(o, sourceText('İndir'), o.unload_place, o.unload_address, join(o.receiver, o.receiver_phone), when(o.unload_on, o.unload_time), ''),
            ]),
          },
          totals: carrier && trip.purchase_amount ? [{ label: sourceText('Anlaşılan navlun (KDV hariç, TL)'), value: amountText(sumDecimals([trip.purchase_amount]), { format: 'comma' }), strong: true }] : [],
          notes: [
            ...(instructionTerms ? [{ title: sourceText('Şartlar'), text: instructionTerms }] : []),
            { title: sourceText('Bilgi'), text: sourceText('Bu belge taşıma irsaliyesinin yerine geçmez.') },
          ],
        }),
      }
    },
  }

  const note: QueryHandlerRegistration<{ id: string }, PrintedFileDto> = {
    query: GetDeliveryNotePdf,
    access: { permission: 'logistics.order.read' },
    validate: readId,
    async handle({ id }, ctx) {
      const order = await t.orders.findOne({ id })
      if (!order) throw new NotFoundError(__('Taşıma işi bulunamadı.'))
      const trip = order.trip_id ? await t.trips.findOne({ id: order.trip_id }) : undefined
      const driver = trip && (await driverOf(trip))
      const drops = [...stopsOf(order).filter((x) => x.kind === 'unload').map((x) => ({ place: join(x.place, x.address), to: x.contact })), { place: join(order.unload_place, order.unload_address), to: join(order.receiver, order.receiver_phone) }]
      return {
        filename: `${order.number.replaceAll('/', '-')}-teslim.pdf`,
        data: await ctx.documents.pdf({
          title: sourceText('Teslim tutanağı'),
          number: order.number,
          issuer: await issuer(),
          parties: [
            { title: sourceText('Gönderen'), name: (await s.partnerName(order.customer_id)) || sourceText('Müşteri'), lines: [join(order.load_place, order.load_address)] },
            { title: sourceText('Araç ve şoför'), name: trip?.plate || sourceText('Plaka bekleniyor'), lines: [join(driver?.name, driver?.phone)] },
          ],
          facts: [{ label: sourceText('Yükleme günü'), value: day(order.load_on) }, { label: sourceText('Yük'), value: load(order) }, ...(order.customer_ref ? [{ label: sourceText('Referans'), value: order.customer_ref }] : [])],
          table: {
            columns: [{ label: sourceText('Teslim yeri'), fill: true }, { label: sourceText('Alıcı') }, { label: sourceText('Teslim alınan miktar') }, { label: sourceText('Tarih, ad soyad ve imza') }],
            rows: drops.map((d) => ({ cells: [d.place, d.to, '', ''] })),
          },
          totals: [],
          notes: [
            { title: sourceText('Eksik ya da hasar'), text: sourceText('Eksik ya da hasarlı mal varsa buraya yazın: ............................................................') },
            { title: sourceText('Bilgi'), text: sourceText('Bu belge taşıma irsaliyesinin yerine geçmez.') },
          ],
        }),
      }
    },
  }
  return [instruction, note]
}
