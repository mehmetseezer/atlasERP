# accounting · Genel muhasebe

## Amaç ve kapsam

Tek Düzen Muhasebe Sistemi'ne göre çift taraflı kayıt tutar. Kaynak modüllerin (finance, stock, assets, payroll) olaylarını dinleyip yevmiye fişine çevirir, elle fiş girişine izin verir, dönemleri yönetir ve yasal raporları üretir. Kapsam:

- Hesap planı: Tek Düzen Hesap Planı (MSUGT) ana hesapları hazır gelir; şirket alt hesap açar (ör. `120.01.0001`). Cari ve banka gibi yardımcı hesaplar ayrı hesap açmadan "alt kayıt" (partner, banka hesabı, kasa) boyutuyla izlenir.
- Hesap belirleme kuralları: olay türü + hesap rolü + bağlam (cari grubu, ürün kategorisi, vergi, depo, masraf merkezi) → hesap kodu.
- Yevmiye fişi: mahsup, tahsil, tediye, açılış, kapanış türleri; otomatik (olaydan) ve elle girilen fişler; ters kayıt.
- Dönem yönetimi: mali yıl, aylık dönemler, dönem kilidi (tamamen veya modül bazında), yıl sonu kapanış ve açılış fişi.
- Masraf merkezi ve analitik boyutlar (proje, departman, bölge) ile 7/A veya 7/B maliyet hesapları seçimi.
- Kur değerlemesi ve dönem sonu işlemleri: amortisman fişi (assets olayından), reeskont, gelecek aylara ait gider/gelir (180/280, 380/480) dağıtımı, KDV mahsubu (191 ↔ 391 → 190 veya 360).
- Raporlar: yevmiye defteri, büyük defter (kebir), mizan, bilanço, gelir tablosu, KDV beyanname hazırlık tablosu, e-Defter için veri hazırlığı.
- Ayın işi: ay kapanışı listesi, defter ile finansın mutabakatı, vergi takvimi ve geçici vergi ön hesabı, eski programın mizanından açılış fişi (ADR-0082).

## Kapsam dışı

- Fatura, tahsilat, kasa ve banka işlemleri: `finance`.
- e-Defter beratı ve GİB'e gönderim: sonraki sürümde `edocument` genişlemesi; v1'de e-Defter XBRL-GL üretimi için veri dışa aktarma.
- Beyannamelerin GİB'e gönderimi: kapsam dışı; hazırlık tabloları ve dışa aktarma sağlanır.
- Konsolidasyon (şirketler arası): sonraki sürüm.

## Bağımlılıklar

Zorunlu: `base`, `contacts` (satırdaki cari), `finance`. Opsiyonel: `product` (ürün kategorisi koşulu), `stock`, `assets`, `payroll`. Komut verdiği modül yoktur. Dinlediği olaylar: `finance.*-posted.v1`, `finance.*-cancelled.v1`, `finance.fx-difference-posted.v1`, `finance.fx-revaluation-posted.v1`, `stock.valuation-posted.v1`, `assets.depreciation-posted.v1`, `assets.disposed.v1`, `payroll.payroll-posted.v1`, `payroll.payroll-reversed.v1`, `payroll.termination-calculated.v1`, `payroll.termination-reversed.v1`; elle fiş onayı için `base.approval-granted|rejected|withdrawn.v1`. Sağladığı genişleme noktaları: `finance.can-post-on-date`, `payroll.can-post-on-date`, `stock.can-move-on-date` ve `assets.can-post-on-date` (dönem kilidi).

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`accounting_accounts`** | Hesap | `code`, `name`, `parent_id`, `level`, `type` (`asset`, `liability`, `equity`, `income`, `expense`, `cost`, `memo`), `normal_balance` (`debit`, `credit`), `is_postable` (yalnızca en alt seviye), `requires_partner`, `requires_cost_center` (masraf merkezi taşımayan finans belgesi bu hesaba işlenemez), `currency_code` (dövizli hesap), `is_active` |
| `accounting_fiscal_years` | Mali yıl | `year`, `start_date`, `end_date`, `status` (`open`, `closing`, `closed`) |
| `accounting_periods` | Dönem | `fiscal_year_id`, `month`, `status` (`open`, `soft_locked`, `locked`), `locked_modules` |
| **`accounting_journal_entries`** | Yevmiye fişi | `number`, `journal_no` (yevmiye madde no, yıl içinde ardışık), `date`, `type` (`general`, `receipt`, `payment`, `opening`, `closing`, `adjustment`), `description`, `source` (modül, olay, belge), `status` (`draft`, `posted`, `reversed`), `reversal_of_id`, `posted_at`, `approval_request_id` (dolu taslak onay bekler) |
| `accounting_journal_lines` | Fiş satırı | `entry_id`, `sequence`, `account_id`, `debit`, `credit`, `currency_code`, `amount_currency`, `rate`, `partner_id`, `cost_center_id`, `analytic_tags`, `description`, `document_type`, `document_no`, `document_date` (e-Defter için) |
| **`accounting_mapping_rules`** | Hesap belirleme | `event_type`, `account_role`, `conditions` (JSON değil; ayrı koşul kolonları: `partner_group_id`, `product_category_id`, `tax_id`, `warehouse_id`, `cost_center_id`, `currency_code`), `account_id`, `priority` |
| `accounting_cost_centers` | Masraf merkezi | `code`, `name`, `parent_id`, `type` (`production`, `service`, `admin`, `sales`), `cost_account_set` |
| `accounting_posting_log` | Olay işleme kaydı | `event_id`, `event_type`, `entry_id`, `status` (`posted`, `failed`, `skipped`), `error` |
| `accounting_settings` | Muhasebe parametreleri | `approval_threshold`, `vat_payable_account_id`, `vat_carried_account_id`, `tax_rate`, mükellefiyet, muhtasar ve e-Defter sıklığı, takvimin ilk ayı, hatırlatma günü, muhasebe sorumlusu |
| `accounting_recurring_entries` | Dağıtım şablonu | `name`, `kind` (`expense`, `income`), `account_from_id`, `account_to_id`, `cost_center_id`, `total`, `start_month`, `months`, `is_stopped`; yazılan ay fişten bulunur |
| `accounting_vat_returns` | KDV hazırlık | `period_id`, `status` (`draft`, `final`), `carried_in`, `adjustments` (elle satırlar), `content` (kesin tablonun kopyası) |
| `accounting_tax_filings` | Beyanname kaydı | tür ve dönem, uzatılan son gün, ön hesabın elle kalemleri, verildiği gün, tutar, tahakkuk no; yalnızca dokunulan dönem için satır açılır |

Hesap planında ana hesaplar (ör. 100 Kasa, 102 Bankalar, 120 Alıcılar, 153 Ticari Mallar, 191 İndirilecek KDV, 320 Satıcılar, 391 Hesaplanan KDV, 600 Yurt İçi Satışlar, 621 Satılan Ticari Mallar Maliyeti, 770 Genel Yönetim Giderleri) kurulum verisi olarak gelir ve silinemez; adları değiştirilebilir.

## Durum makinesi

Fiş: `draft` (yalnızca elle girilen) → `posted` → `reversed` (ters fişle). Kesinleşmiş fiş silinmez ve değiştirilmez.

Dönem: `open` → `soft_locked` (yalnızca muhasebe yöneticisi kayıt yapabilir) → `locked` (kimse kayıt yapamaz) → (yetkiyle) `open`. Mali yıl: `open` → `closing` (kapanış fişleri hazırlanıyor) → `closed`.

## İş kuralları

1. Her fiş dengeli olmak zorundadır: borç toplamı = alacak toplamı (yerel para biriminde, 0 kuruş fark). Dengesiz fiş kesinleştirilemez.
2. Yalnızca `is_postable` hesaplara kayıt yapılır. Fiş satırı olan hesaba alt hesap açılamaz (kayıtlar üst hesapta kalmasın). `requires_partner` hesaplarda satır cari ister (120, 320, 136, 336 vb.).
3. Yevmiye madde numarası mali yıl içinde boşluksuz ve tarih sırasına uygun olmalıdır (VUK defter tutma kuralları); bu yüzden kesin `journal_no` dönem kapanışında veya e-Defter hazırlığında yeniden sıralama ile verilir (yılın başından itibaren kesintisiz tam kilitli dönemlerde kesindir, dönem yeniden açılınca geri alınır; açık dönemde yevmiye defteri geçici numara gösterir), fiş numarası (`number`) ise kayıt anında verilir.
4. Olaydan fiş üretimi idempotenttir: aynı `event_id` ikinci kez işlenmez (Core inbox). Hesap belirleme kuralı bulunamazsa olay `failed` olarak kaydedilir, fiş oluşmaz ve çalışma alanında "eşlenemeyen olaylar" listesine düşer; kural eklendikten sonra yeniden işlenir. Muhasebeye alınmayacak olay gerekçeyle kapsam dışı (`skipped`) bırakılır. Kural seçimi: önce büyük öncelik, sonra koşulu çok olan, sonra koşulu en yakın üst gruba/kategoriye bağlı olan.
5. Olay → fiş eşlemesi (varsayılan kurallar):
   - Satış faturası: 120 (borç, cari) / 600 veya 601 (alacak) / 391 (alacak, KDV). Yurt dışındaki cariye KDV hesaplanmayan satır 601'e yazılır. Tevkifatlı satışta tevkif edilen KDV 120 yerine 136'da izlenir; başka hesap istenirse kuralı değiştirilir.
   - Alış faturası (ticari mal): 153 (borç) / 191 (borç) / 320 (alacak, cari). Hizmet/masraf: 7xx veya 770 (borç). Mal maliyetine dağıtılacak masraf (navlun, gümrük, sigorta): 157 (borç). Müşteriye satılan hizmet için dışarıdan alınan hizmet (nakliyeciye ödenen navlun, taşeron): 740 (borç; 7/B: 793) (ADR-0075). Alıcı olarak tevkifat: 360 (alacak, sorumlu sıfatıyla KDV).
   - Satış iadesi: 610 (borç) / 391 (borç) / 120 (alacak). Alış iadesi: 320 / 153 / 191 ters.
   - Tahsilat: 100 veya 102 (borç) / 120 (alacak). Ödeme: 320 / 100 veya 102. Çek alındı: 101 / 120; tahsile verildi: alt hesap; tahsil edildi: 102 / 101. Senet: 121. Verilen çek 103, verilen senet 321. Portföy, tahsil ve teminat ayrı hesap rolüdür; hepsi aynı hesaptaysa fiş kesilmez (ADR-0021). POS hesabı 108, şirket kredi kartı 309, kredi hesabı 300.
   - Kasa ve banka fişi: 100 veya 102 / karşı hesap; virman: hedef hesap / kaynak hesap. Karşı hesap fişte seçilen karşılıktan bulunur: vergi 360, geçici vergi 193, SGK 361, icra/BES/aidat 369, personel avansı 196, banka masrafı 770, kredi faizi 780, faiz geliri 642, sermaye 501, ortak 331, kasa noksanı 197, kasa fazlası 397. Karşılık seçilmezse genel karşı hesap kuralı geçerlidir; onun varsayılanı yoktur, şirket tanımlar. Birlikte ödenen talepler (ücret, avans, masraf) fişte ayrı satırlardır (ADR-0071). Sabit kıymet alış satırında da varsayılan kural yoktur; satış satırı 679'dur.
   - Kur farkı: 646 (gelir) veya 656 (gider).
   - Stok değerleme (`stock.valuation-posted`): satış çıkışı 621 / 153; sayım farkı 397 veya 197 ile; fire 659 / 153; üretime çıkış 710 / 153 ve 151 / 711 (7/B: 790 ve 799), üretimden giriş 153 / 151. Satın alınan malı fatura yazdığı için mal kabulü fiş üretmez. 150 ve 152 için ürün kategorisine bağlı kural eklenir (ADR-0034).
   - Amortisman: 770, 760, 730 veya 740 (borç, masraf merkezinin türüne göre; 7/B: 796) / 257 ya da 268 (alacak). Elden çıkarma: 257 ve satış faturasının 679 alacağı (borç) / 250–267 (alacak); fark 679 veya 689.
   - Çıkış hesabı (`payroll.termination-calculated`): kıdem, ihbar, izin ücreti ve işveren primi 770/760/730/740 (borç) / 335, 360, 361 (alacak).
   - Bordro: 770/760/730 (borç brüt + işveren payı) / 335 (net), 360 (GV, DV), 361 (SGK), 196 (avans), 369 (icra, BES ve diğer kesintiler), 602 (SGK teşviki), 368 (gerekirse, elle). Gider hesabı masraf merkezinin türünden gelir (ADR-0032). Ödeme talebiyle ödenen net ücret 335 (borç) / 102 (alacak) yazılır (ADR-0039).
   - Bakım parçasının çıkışı: 770 (borç; 7/B: 790) / 153 (alacak); 151 yalnızca üretim iş emrinindir (ADR-0039).
6. Olay iptali (`*-cancelled`) orijinal fişin ters fişini üretir; orijinal fiş silinmez. Olaydan üretilen fiş elle ters kaydedilemez, kaynak belge iptal edilir; ters fişin kendisi yeniden ters kaydedilemez.
7. Kapalı veya kilitli döneme tarihli olay gelirse fiş oluşmaz; olay `failed` olur. Kaynak modül genişleme noktası sayesinde zaten kapalı döneme kayıt yapamaz; bu kural ikinci savunma hattıdır. Yumuşak kilit olayı durdurmaz; belgeyi kesinleştirenin izni kaynak modülde denetlenmiştir. Mali yılı hiç açılmamış tarihte kaynak modül engellenmez (muhasebe sonradan başlatılabilir); elle fiş girilemez.
8. KDV mahsubu ay sonunda yapılır: 391 borç / 191 alacak; fark 360 (ödenecek) veya 190 (devreden) olur. Hesaplanan KDV fazlaysa önce 190'daki önceki dönem devri kullanılır. Bakiye kümülatif olduğundan dönemler sırayla mahsup edilir, sondan başa iptal edilir; mahsuptan sonra döneme KDV kaydı girilirse mahsup iptal edilip yenilenir. Hazırlık tablosu beyanname satırlarını (matrah, oran, vergi, tevkifat kodu bazında) kesinleşmiş belgelerden gösterir, 391 ve 191 ile karşılaştırır; kesinleşince donar (ADR-0046).
9. Yıl sonu kapanışı: gelir-gider hesapları 690 Dönem Kârı veya Zararı'na kapatılır, 690 → 590/591 (ayar ile vergi karşılığı 691 ve 370), bilanço hesapları kapanış fişiyle kapatılır ve yeni yılın açılış fişi oluşturulur. Kapanış geri alınabilir (yetkiyle) ama yeni yılda kayıt varsa uyarı verir. Giderler önce yansıtma hesaplarıyla 6. sınıfa (üretimde 151'e) aktarılır; geçen yılın sonucu 1 Ocak'ta 570/580'e devreder; kapanan yılın bütün dönemleri kilitlenir (ADR-0038).
10. Dövizli hesaplarda dönem sonu değerlemesi finance olayıyla gelir; muhasebe yalnızca fişini üretir.
11. 7/A seçilmişse masraf merkezli giderler 710–770 hesaplarına, 7/B seçilmişse 790–798 çeşit hesaplarına yazılır; seçim mali yıl başında yapılır ve yıl içinde değiştirilemez.
12. Elle girilen fişlerde `source` boştur ve onay kuralı uygulanabilir (tutar eşiği): eşik ve üstündeki fiş `accounting.journal-entry` belge türünün onay kuralıyla onaya gider, onaylanınca kesinleşir; uygun kural yoksa kesinleşmez. Eşik boşsa onay aranmaz.
13. Ay kapanışı saklanmaz, her okumada bulunur: finansta taslak belge, açık ücret bordrosu, kesinleşmemiş amortisman, girilmemiş ay sonu değerlemesi, fişi oluşmayan olay, taslak fiş, yazılmamış dağıtım fişi, defter–finans farkı, ters bakiye, KDV hazırlığı ve mahsubu. Kurulu olmayan modülün ve kapatılmış adımın satırı görünmez. Liste kilidi engellemez; kilidin kendi koşulu (taslak fiş kalmaması) geçerlidir. Tam kilit, aynı yılın fişi olmayan önceki aylarını da kilitler.
14. Mutabakat cari, kasa ve banka hesaplarının defterdeki bakiyesini finansın aynı gündeki bakiyesiyle karşılaştırır; farkı olan satırda finans dışından gelen fişler gösterilir. Stok karşılaştırılmaz (ADR-0034).
15. Vergi takvimi KDV 1 ve 2, muhtasar, geçici vergi, yıllık vergi ve e-Defter beratının son günlerini mükellefiyete göre üretir; hafta sonu ve tatil izleyen iş gününe kayar, uzatma elle yazılır. Dönem bitmeden "verildi" yazılamaz. Beyanname buradan gönderilmez.
16. Açılış aktarma önce denetler, sonra taslak fiş oluşturur. Mali yılda açılış fişi varsa (taslak ya da kesin) yeniden aktarılamaz.

## Ekranlar ve menü

Modül seçicide **Genel muhasebe** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Muhasebe çalışma alanı (yapılacaklar: fişi oluşmayan işlem, kapanacak ay, yaklaşan beyanname; dönem durumu, mizan özeti) | Çalışma alanı |
| Fişler | Yevmiye fişleri, Fiş girişi, Ters kayıtlar, Eşlenemeyen olaylar, Dağıtım şablonları | Liste, Kayıt (satır tablosu hızlı giriş: hesap kodu ile başlayan arama, borç/alacak, cari, masraf merkezi) |
| Defterler | Yevmiye defteri, Büyük defter, Hesap ekstresi | Rapor |
| Mali tablolar | Mizan, Bilanço, Gelir tablosu, Masraf merkezi raporu | Rapor (dönem karşılaştırmalı) |
| Vergi | Vergi takvimi, KDV mahsubu, KDV hazırlık | Liste, Rapor, Kayıt |
| Dönem | Mali yıllar ve dönemler, Ay kapanışı (dönem kaydı), Defter mutabakatı, Yıl sonu kapanışı | Kayıt, sihirbaz |
| Kurulum | Açılış bakiyeleri, Hesap planı, Hesap belirleme kuralları, Masraf merkezleri, Muhasebe parametreleri | Liste (ağaç), Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Komut | `OpenFiscalYear(year, costSet)` | 12 aylık dönemi açar; ilk mali yılda Tek Düzen Hesap Planı'nı yükler |
| Komut | `LockPeriod(id, mode, modules?)`, `ReopenPeriod(id, reason)` | Yumuşak, tam ya da yalnızca kaynak modüle kilit; tam kilit için dönemde taslak fiş kalmamalıdır |
| Sorgu | `IsPeriodOpen(date, module?)` | Dönem açık mı; genişleme noktasının arkasındaki sorgu |
| Sorgu | `GetAccountBalance(accountCode, from, to, partnerId?)` | Raporlama ve portal dışı kullanım |
| Sorgu | `GetJournalBook`, `GetGeneralLedger`, `GetAccountStatement`, `GetTrialBalance(from?, to?, level?)` | Defterler ve mizan; aralık tek mali yıl içindedir, devir o yılın kayıtlarındandır |
| Komut | `CreateVatOffset(periodId)`, `CancelVatOffset(periodId, reason)` | Dönem sonu KDV mahsubu; `ListVatOffsets`, `GetVatOffset` ile önizlenir |
| Komut | `SaveVatReturn`, `FinalizeVatReturn`, `ReopenVatReturn` | KDV hazırlık; `ListVatReturns`, `GetVatReturn` ile okunur |
| Komut | `CreateRecurringEntry`, `SetRecurringEntryStopped`, `DeleteRecurringEntry`, `RunRecurringEntries(until)` | Dağıtım şablonları; yazılmamış ayların fişleri |
| Sorgu | `GetCostCenterReport(from?, to?, costCenterId?)` | Giderlerin masraf merkezi ağacında dağılımı |
| Komut | `CreateCostCenter`, `UpdateCostCenter`, `DeleteCostCenter`, `UpdateAccountingSettings` | Masraf merkezleri ve parametreler |
| Sorgu | `GetBalanceSheet(date?, compare?)`, `GetIncomeStatement(from?, to?, compare?)` | MSUGT biçiminde mali tablolar; kapanış fişinden etkilenmez |
| Sorgu | `GetYearEnd(fiscalYearId, tax?)` | Kapanışın önizlemesi, engelleri ve kapanmış yılın fişleri |
| Komut | `CloseFiscalYear(fiscalYearId, tax?)`, `ReopenFiscalYear(fiscalYearId, reason)` | Kapanış ve açılış fişleri; geri alma ters fişle |
| Sorgu | `GetPeriodClose(id)`, `GetReconciliation(date)` | Ay kapanışının adımları; defter ile finans farkları |
| Sorgu | `GetTaxCalendar`, `GetTaxFiling(id)` | Beyannameler, son günleri ve kayıtlara göre tutarları |
| Komut | `SaveTaxFiling`, `FileTaxReturn`, `ReopenTaxReturn` | Ön hesap kalemleri ve uzatılan gün; verildi kaydı ve geri alınması |
| Komut | `ImportOpeningBalances(date, content)` | Mizandan taslak açılış fişi; `PreviewOpeningBalances` sorgusu aynı denetimi yapar |
| Sorgu | `GetEntriesBySource(source)` | Kaynak belge ekranında "muhasebe kaydı" paneli için |
| Komut | `CreateMappingRule`, `UpdateMappingRule`, `DeleteMappingRule`, `LoadDefaultMappingRules` | Hesap belirleme kuralları |
| Komut | `ReprocessPostingEvents(ids?)`, `SkipPostingEvent(id, reason)` | Eşlenemeyen olayları yeniden işler ya da kapsam dışı bırakır |
| Sorgu | `ListPostingEvents(status?, source?)` | Olay işleme kaydı |
| Olay | `accounting.entry-posted.v1` | fiş, kaynak |
| Olay | `accounting.period-locked.v1`, `accounting.period-reopened.v1` | dönem, modül listesi |
| Olay | `accounting.fiscal-year-closed.v1` | |
| Genişleme noktası | `finance.can-post-on-date` (sağlar), `payroll.can-post-on-date` ve `payroll.period-steps` (sağlar), `finance.invoice-panel` ve `payroll.period-panel` (sağlar: belge ekranında muhasebe kaydı) | |

## İzinler

`accounting.account.read|manage`, `accounting.entry.read|create|post|reverse`, `accounting.mapping.manage`, `accounting.period.lock|reopen`, `accounting.year.close`, `accounting.report.read`, `accounting.vat.manage`, `accounting.settings.manage`. Kayıt kuralı yoktur; muhasebe verisi şirket bazında bütündür. Dönem kilidini açma ayrı izindir ve etkinlik akışına gerekçeyle yazılır.

## Ayarlar

Hesap planı derinliği ve kod biçimi (ör. `999.99.9999`), 7/A veya 7/B, otomatik fiş özetleme (her belge için ayrı fiş veya günlük toplu fiş), tevkifat hesap tercihi, kur farkı hesapları, dönem kilidi varsayılanı (ay sonundan X gün sonra yumuşak kilit), elle fiş onay eşiği, yıl sonu kapanışında önerilecek vergi karşılığı oranı (boşsa önerilmez).

## Raporlar

Mizan (ana hesap, alt hesap, cari kırılımı; dönem ve kümülatif), yevmiye defteri, büyük defter, hesap ekstresi, bilanço ve gelir tablosu (MSUGT biçimi, karşılaştırmalı), masraf merkezi raporu, KDV hazırlık tablosu, defter mutabakatı, e-Defter veri dışa aktarma, eşlenemeyen olaylar raporu.

## Bildirimler

Her sabah 08.00'de (`ATLAS_ACCOUNTING_REMINDERS_CRON`): fişi oluşmayan işlem, yaklaşan ve dün geçen beyanname → ayarlardaki muhasebe sorumlusu; dönem kilitlendi/açıldı → finans ve muhasebe kullanıcıları; KDV hazırlık tablosu hazır → muhasebe yöneticisi.

## Türkiye'ye özgü

Tek Düzen Hesap Planı ve MSUGT mali tablo biçimleri; 7/A–7/B seçenekleri; KDV beyannamesi (1 No.lu) ve tevkifat (2 No.lu) satırları; Ba/Bs formları Eylül 2024 döneminden itibaren kaldırıldığı için (VUK Genel Tebliği 565) hazırlanmaz; e-Defter (yevmiye ve kebir, aylık berat) için veri yapısı: her fiş satırında belge türü, numarası ve tarihi zorunludur; VUK'a göre defter kayıt süresi (45 gün) uyarısı.

## Özel alanlar

Hesap, fiş başlığı. Fiş satırına özel alan eklenmez (analitik boyutlar bunun yerine kullanılır).

## Kabul kriterleri

1. Dengesiz fiş (borç 100, alacak 99,99) kesinleştirilemez ve satır bazında hata gösterilir.
2. `finance.invoice-posted.v1` (10.000 + %20 KDV satış) 120/600/391 fişini üretir; aynı olay ikinci kez gelirse yeni fiş oluşmaz.
3. Hesap belirleme kuralı olmayan bir ürün kategorisinden gelen fatura olayı `failed` olur, kural eklenip yeniden işlenince fiş oluşur.
4. Fatura iptali olayı orijinal fişin ters fişini oluşturur; mizan bakiyesi iptal öncesine döner.
5. Mart dönemi kilitliyken 15 Mart tarihli fatura finance tarafında kesinleştirilemez (genişleme noktası) ve doğrudan gönderilen olay da `failed` olur.
6. Ay sonu KDV mahsubu 391 ve 191 bakiyelerini sıfırlar, farkı 360 veya 190'a aktarır.
7. Yıl sonu kapanışında 6 ve 7 grubu hesapların bakiyesi sıfırlanır, açılış fişinde yalnızca bilanço hesapları bulunur.
8. Mizanda borç ve alacak toplamları eşittir.
9. Ay kapanışı eksik işi gösterir, iş bitince satır düşer; tam kilit fişi olmayan önceki ayları da kilitler.
10. Belgelerden oluşan fişlerde defter ile finans farkı sıfırdır; elle yazılan cari fişi farkıyla ve numarasıyla görünür.
11. Beyanname kayıtlara göre tutarıyla gelir, dönem bitmeden verilemez; geçici vergide önceki dönemin beyanı düşülür.
12. Eşlenemeyen satırı olan mizan aktarılmaz; doğru mizan taslak açılış fişi olur ve ikinci kez alınmaz.

## Sürüm aşamaları

- **MVP:** Hesap planı, hesap belirleme kuralları, finance olaylarından fiş, elle fiş, ters kayıt, dönem kilidi ve genişleme noktası, mizan, yevmiye ve büyük defter, KDV mahsubu.
- **v1.1:** Stock, assets ve payroll olayları, bilanço ve gelir tablosu, masraf merkezi raporu, KDV hazırlık, yıl sonu kapanışı, dağıtım şablonları.
- **v1.2:** Ay kapanışı, defter mutabakatı, vergi takvimi, açılış aktarma, sabah hatırlatması (ADR-0082).
- **Sonra:** e-Defter berat üretimi ve gönderimi (edocument ile), konsolidasyon, enflasyon düzeltmesi (VUK mükerrer 298) hesaplaması.
