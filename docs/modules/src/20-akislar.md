# Uçtan uca belge akışları

Bu bölüm, modül bölümlerinde parça parça anlatılan sözleşmeleri iş süreçleri olarak birleştirir. Her akışta hangi modülün hangi komutu verdiği ve hangi olayın kimi tetiklediği gösterilir. Bir akışta adı geçen opsiyonel modül kurulu değilse o adım atlanır; akış kalan modüllerle tamamlanır. Komut aşağı, olay yukarı kuralı (Bölüm 2) her akışta geçerlidir.

## Satıştan tahsilata (order-to-cash)

| # | Adım | Modül | Mekanizma |
|---|---|---|---|
| 1 | Aday nitelendirilir, fırsat oluşur | crm | — |
| 2 | Fırsattan teklif | crm → sales | Komut `CreateQuotation` |
| 3 | Teklif gönderilir; fırsat aşaması değişir | sales → crm | Olay `sales.quotation-sent.v1` |
| 4 | Teklif kabul edilir, siparişe döner | sales → crm | Olay `sales.quotation-won.v1` |
| 5 | Sipariş onayı: fiyat, kredi/risk kontrolü | sales, finance | Sorgu `GetPartnerExposure`, onay `base.RequestApproval` |
| 6 | Rezervasyon ve sevk emri | sales → stock | Komut `ReserveStock`, `CreateDeliveryOrder` |
| 7 | Toplama, paketleme, sevk; e-İrsaliye | stock → sales, edocument, accounting | Olay `stock.delivery-done.v1`, `stock.valuation-posted.v1` |
| 8 | Faturalama (sevk edilen miktar) | sales → finance | Komut `CreateInvoiceDraft` |
| 9 | Fatura kesinleşir; e-Fatura/e-Arşiv gönderilir; muhasebe fişi | finance → sales, edocument, accounting | Olay `finance.invoice-posted.v1` |
| 10 | Tahsilat ve kapatma | finance → accounting | Olay `finance.payment-posted.v1` |
| 11 | Sipariş kapanır | sales | `qty_delivered = qty_invoiced = qty_ordered` |

Hata ve istisna yolları: risk aşımında sipariş `on_hold` olur ve yetkili serbest bırakır; stok yetersizse sevk `waiting` kalır ve kısmi sevk ayarı uygulanır; e-Fatura kalıcı hata verirse fatura kesin kalır, e-belge düzeltilip aynı numarayla yeniden gönderilir; ticari fatura reddedilirse kullanıcı iade faturası düzenler.

## Satın almadan ödemeye (procure-to-pay)

| # | Adım | Modül | Mekanizma |
|---|---|---|---|
| 1 | Kritik stok, ikmal önerisi | stock → purchase | Olay `stock.reorder-suggested.v1` |
| 2 | Talep ve onay | purchase, base | `RequestApproval` |
| 3 | Teklif toplama, kazanan seçimi | purchase | — |
| 4 | Sipariş onayı, mal kabul emri | purchase → stock | Komut `CreateReceiptOrder` |
| 5 | Mal kabul; giriş kalite kontrolü | stock → purchase, quality, accounting | Olay `stock.receipt-done.v1` |
| 6 | Muayene sonucu: kabul edilen serbest, reddedilen karantinada | quality → stock | Komut `ReleaseFromQuarantine` / `ScrapStock` (giriş genişleme noktası `stock.receipt-destination` ile karantinaya kabul) |
| 7 | Satıcı faturası (elle veya gelen e-Fatura) | purchase → finance, edocument → finance | Komut `CreateVendorBillDraft` |
| 8 | Üçlü eşleştirme, fark onayı, maliyet düzeltme | purchase → stock | Komut `AdjustReceiptCost` |
| 9 | Fatura kesinleşir, muhasebe fişi | finance → purchase, accounting | Olay `finance.invoice-posted.v1` |
| 10 | Ödeme önerisi, ödeme | finance → accounting | Olay `finance.payment-posted.v1` |

## Üretim (plan-to-produce)

| # | Adım | Modül | Mekanizma |
|---|---|---|---|
| 1 | Sipariş onayı, üretilecek ürün (rota: üret) | sales → manufacturing | Olay `sales.order-confirmed.v1` |
| 2 | MRP: ihtiyaç hesabı, planlı iş emri; eksik malzeme ikmal önerisi olur | manufacturing → stock → purchase | Sorgu `GetAvailability`; eksik malzeme stock'ta `stock.reorder-suggested.v1` olarak yayımlanır (kural aşağıda) |
| 3 | İş emri serbest bırakılır, malzeme rezervasyonu | manufacturing → stock | Komut `ReserveStock` |
| 4 | Operasyonlar; kalite operasyon kontrolü | manufacturing → quality | Olay `manufacturing.operation-done.v1` |
| 5 | Sarf ve üretim bildirimi | manufacturing → stock | Komut `ConsumeMaterials`, `ReceiveProduction` |
| 6 | Stok değerleme, maliyet fişi | stock → accounting | Olay `stock.valuation-posted.v1` |
| 7 | Satış siparişine sevk | Satıştan tahsilata akışının 6. adımı | |

Kural: manufacturing, purchase'a bağımlı değildir (bağımlılık haritası). Satın alınacak malzeme ihtiyacı manufacturing'in iş emri rezervasyonundan doğan eksikliğin stock tarafından `stock.reorder-suggested.v1` olarak yayımlanmasıyla purchase'a ulaşır. Böylece döngü oluşmaz.

## Bakım ve arıza

| # | Adım | Modül | Mekanizma |
|---|---|---|---|
| 1 | Periyodik bakım planı tetiklenir veya arıza bildirilir | maintenance | Takvim veya sayaç |
| 2 | İş merkezi arızalı; üretim planı uyarısı | manufacturing → maintenance | Olay `manufacturing.workcenter-down.v1` |
| 3 | Yedek parça çekişi | maintenance → stock | Komut `CreateDeliveryOrder` (iç tüketim) |
| 4 | Bakım tamamlanır, iş merkezi tekrar uygun | maintenance | Olay `maintenance.workorder-done.v1` (manufacturing dinlemez; iş merkezi durumu manufacturing ekranında maintenance panelinden okunur) |

## İşe alımdan bordroya (hire-to-pay)

| # | Adım | Modül | Mekanizma |
|---|---|---|---|
| 1 | Personel kartı, işe giriş | hr → payroll | Olay `hr.employee-hired.v1` |
| 2 | İzin talebi ve onayı | hr → payroll, project | Olay `hr.leave-approved.v1` |
| 3 | Puantaj ve bordro hesabı | payroll | — |
| 4 | Bordro onayı, muhasebe fişi | payroll → accounting | Olay `payroll.payroll-posted.v1` |
| 5 | Net ücret ödeme talepleri | payroll → finance | Komut `CreatePaymentRequest` |
| 6 | İşten çıkış, kıdem ve ihbar | hr → payroll | Olay `hr.employee-terminated.v1` |

## Destek ve proje

| # | Adım | Modül | Mekanizma |
|---|---|---|---|
| 1 | Hizmet siparişi onayı, proje açılır | sales → project | Olay `sales.order-confirmed.v1` |
| 2 | Zaman kaydı ve masraf | project | — |
| 3 | Proje faturası (zaman/malzeme veya hakediş) | project → finance | Komut `CreateInvoiceDraft` |
| 4 | Müşteri talebi (bilet), SLA | helpdesk | — |
| 5 | Talep projeye zaman kaydı olarak yansır | helpdesk → project | Komut `LogTime` |

## Perakende satış

| # | Adım | Modül | Mekanizma |
|---|---|---|---|
| 1 | Vardiya açılışı | pos | — |
| 2 | Satış, ödeme (nakit, kart), ÖKC fişi veya e-Arşiv | pos → edocument | Komut `IssueRetailEArchive` (ÖKC kullanılmayan satışta) |
| 3 | Stok düşümü | pos → stock | Komut `CreateDeliveryOrder` (anında `done`) |
| 4 | Vardiya kapanışı, kasa ve banka kaydı | pos → finance | Komut `RegisterPayment`, `CreateInvoiceDraft` (toplu) |

## Akışların test edilmesi

Her akış uçtan uca bir senaryo testi olarak yazılır (Mimari Kitapçık test piramidi, "senaryo" katmanı). Test, akışın her adımında beklenen olayın outbox'a yazıldığını ve dinleyicinin inbox'ta işlediğini doğrular. Opsiyonel modül kurulu olmadan çalışan varyant (ör. finance olmadan satış) ayrı bir senaryodur.
