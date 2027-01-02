# payroll · Bordro

## Amaç ve kapsam

Türk mevzuatına göre ücret bordrosunu hesaplar, yasal bildirim hazırlıklarını üretir, muhasebeye ve ödemeye aktarır. Kapsam:

- Ücret tanımı: brüt veya net ücret, ücret değişiklik geçmişi, ek ödemeler (prim, ikramiye, yol, yemek, fazla mesai), kesintiler (avans, icra, sendika, BES, özel sağlık).
- Puantaj: çalışılan gün, hafta tatili, resmî tatil, fazla mesai saatleri, ücretsiz izin, rapor günleri; hr izin olaylarından ve vardiyadan otomatik doldurma.
- Bordro hesaplama: SGK primi (işçi ve işveren payı, işsizlik), gelir vergisi (kümülatif matrah ve dilimler), damga vergisi, asgari ücret gelir ve damga vergisi istisnası, engellilik indirimi, SGK teşvikleri (kanun numarası bazında parametre), netten brüte ve brütten nete hesap.
- Kıdem ve ihbar tazminatı, kullanılmayan izin ücreti hesabı (çıkışta).
- Yasal çıktılar: aylık prim ve hizmet belgesi (APHB) hazırlık verisi, Muhtasar ve Prim Hizmet Beyannamesi (MUHSGK) hazırlık tablosu, bordro pusulası, ücret hesap pusulası.
- Ödeme: net ücret ödeme talepleri ve banka ödeme listesi dosyası.
- Muhasebe aktarımı: bordro kesinleşince olay.
- Ayın işi: adımlar, kalan işler, geçen ayla karşılaştırma, toplu zam ve ücret aktarma, pusula dağıtımı (ADR-0085).

## Kapsam dışı

- Özlük, izin ve organizasyon: `hr`.
- SGK e-Bildirge ve GİB'e doğrudan gönderim: kapsam dışı; dosya ve tablo hazırlanır.
- Harcırah ve masraf hesabı: hr masraf talebi.

## Bağımlılıklar

Zorunlu: `base`, `hr`. Opsiyonel: `finance`. Komut verdiği: `finance` (`CreatePaymentRequest`). Dinlediği olaylar: `hr.employee-hired.v1`, `hr.employee-terminated.v1`, `hr.leave-approved.v1`, `hr.leave-cancelled.v1`, `hr.employee-updated.v1`. Sağladığı genişleme noktası: `hr.employee-panel` (ücret bilgisi).

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`payroll_contracts`** | Ücret tanımı | `employee_id`, `valid_from`, `wage_type` (`gross`, `net`), `amount` (Money), `period` (`monthly`, `daily`, `hourly`), `sgk_status` (normal, emekli SGDP, stajyer, çırak), `incentive_code`, `disability_degree`, `bes_rate`, `is_minimum_wage` |
| `payroll_parameters` | Yasal parametre | `code` (ör. `asgari_ucret_brut`, `sgk_isci_orani`, `sgk_isveren_orani`, `issizlik_isci`, `issizlik_isveren`, `sgk_tavan_katsayi`, `damga_orani`, `kidem_tavani`, `gv_dilimleri`), `valid_from`, `valid_to`, `value` |
| `payroll_items` | Ödeme/kesinti türü | `code`, `name`, `kind` (`earning`, `deduction`), `sgk_subject`, `gv_subject`, `dv_subject`, `is_net`, `account_role` |
| **`payroll_periods`** | Bordro dönemi | `year`, `month`, `status`, `posted_at` |
| `payroll_timesheets` | Puantaj | `period_id`, `employee_id`, `worked_days`, `weekend_days`, `holiday_days`, `paid_leave_days`, `unpaid_leave_days`, `sick_days`, `overtime_hours` (oran bazında), `missing_days_code` |
| **`payroll_slips`** | Bordro satırı | `period_id`, `employee_id`, `gross`, `sgk_base`, `sgk_employee`, `unemployment_employee`, `gv_base`, `gv_cumulative_base`, `gv`, `gv_exemption`, `dv`, `dv_exemption`, `deductions`, `net`, `sgk_employer`, `unemployment_employer`, `incentive_amount`, `employer_cost` |
| `payroll_slip_lines` | Bordro kalemi | `slip_id`, `item_id`, `quantity`, `amount` |
| `payroll_adjustments` | Değişken ödeme/kesinti girişi | `period_id`, `employee_id`, `item_id`, `amount`, `note` |
| `payroll_recurring_items` | Her ay süren ödeme ve kesinti (ADR-0085) | `employee_id`, `item_id`, `amount`, `basis` (`fixed`, `days`, `worked`), `from_month`, `to_month`, `note` |
| `payroll_advances` | Avans | `employee_id`, `date`, `amount`, `installments`, `remaining` |
| `payroll_garnishments` | İcra | `employee_id`, `file_no`, `office`, `total`, `rate`, `remaining`, `priority` |
| `payroll_terminations` | Çıkış hesabı | `employee_id`, `seniority_days`, `severance`, `notice_pay`, `unused_leave_pay`, `taxes`, `net` |

## Durum makinesi

Bordro dönemi: `open` (puantaj ve değişken girişleri) → `calculated` (hesap yapıldı, yeniden hesaplanabilir) → `approved` (onay) → `posted` (muhasebe olayı ve ödeme talepleri) → (yetkiyle ve ödeme yapılmadıysa) `calculated`'a geri alma. `posted` dönem kapandıktan sonra düzeltme fark bordrosuyla yapılır.

## İş kuralları

1. Bütün oranlar, tavanlar, dilimler ve istisnalar `payroll_parameters` tablosunda geçerlilik tarihiyle tutulur; kodda sabit oran yoktur. Yeni yıl parametreleri yönetim ekranından veya parametre paketinin içe aktarılmasıyla girilir.
2. SGK matrahı: SGK'ya tabi kazançlar toplamı; alt sınır asgari ücret, üst sınır asgari ücret × tavan katsayısı. Eksik gün varsa matrah gün oranında düşer ve eksik gün nedeni kodu (01 istirahat, 07 puantaj vb.) yazılır.
3. Gelir vergisi matrahı = brüt − SGK işçi payı − işsizlik işçi payı (− engellilik indirimi, − BES/özel sağlık indirimleri sınır dahilinde). Vergi kümülatif matraha göre dilimlerden hesaplanır.
4. Asgari ücret istisnası: asgari ücrete isabet eden gelir vergisi ve damga vergisi her ay kümülatif hesapla istisna edilir (aynı dilim mantığıyla).
5. Netten brüte hesap iteratif yapılır; sonuç kuruş hassasiyetinde hedef nete eşit olmalıdır.
6. Teşvikler kanun numarası bazında parametredir; uygun personel ve dönem için işveren payından düşülür, APHB hazırlığında belge türü ve kanun numarasıyla raporlanır.
7. Puantaj hr olaylarından otomatik doldurulur: ücretli izin ücretli gün, ücretsiz izin eksik gün, rapor günleri eksik gün (ilk 2 gün işveren tarafından ödenebilir, ayar). Elle düzeltilebilir ve düzeltme gerekçe ister.
8. Kıdem tazminatı: her tam yıl için 30 günlük brüt ücret (giydirilmiş), kıdem tavanı ile sınırlı; yalnızca damga vergisi kesilir. İhbar süreleri (İş Kanunu md. 17): 6 aydan az 2 hafta, 6 ay–1,5 yıl 4 hafta, 1,5–3 yıl 6 hafta, 3 yıldan fazla 8 hafta; ihbar tazminatından gelir ve damga vergisi kesilir. İbraname çıkış hesabından basılır: alacaklar türü ve tutarıyla yazılır, çıkıştan bir ay geçmeden ekran uyarır (ADR-0083).
9. İcra kesintisi net ücretin yasal oranını (parametre) aşamaz; birden çok icrada sıra numarasına göre uygulanır. Nafaka önceliklidir.
10. Bordro kesinleşince `payroll.payroll-posted.v1` yayımlanır (masraf merkezi bazında brüt, işveren payları, kesintiler, net); finance kuruluysa her personel için `finance.CreatePaymentRequest` gönderilir. Personel avansı da kaydedilince ödeme talebi açar; ödenmemiş avans değişir ya da silinirse talep yenilenir ya da kalkar, ödenmişse önce ödeme fişi iptal edilir (ADR-0071).
11. Bordro verileri yalnızca `payroll.*` izinlerine sahip kullanıcılara görünür; yöneticiler astlarının ücretini hr kayıt kuralından bağımsız olarak göremez (ayar ile açılabilir). Çalışan kendi pusulasını ayrı izinle, yalnızca dağıtıldıktan sonra görür.
12. Ayın adımları saklanmaz, kaynağından bulunur: girişler, hesap, geçen ayla karşılaştırma, onay, kesinleşme, ücret ve kesinti ödemesi, pusula, beyanname, prim. Beyanname adımını muhasebenin vergi takvimi bildirir.
13. Ay girişleri tek tabloda ya da listeden girilir. Aynı türün o aydaki girişi yenisiyle değişir, boş hücreye dokunulmaz, 0 girişi siler. Bir satır sorunluysa hiçbiri yazılmaz.
14. Sürekli kalem hesaba kendiliğinden eklenir; ücret günü olmayan ayda eklenmez. Bordroda kullanılmış kalem değiştirilmez, son ayı yazılarak bitirilir.
15. Karşılaştırma her farkın nedenini söyler. Nedeni bulunamayan belirgin fark ve sıfır ödeme işaretlenir; onayı engellemez.
16. Toplu zam ve ücret aktarma, ayın ilk günü başlayan yeni ücret tanımı açar. Hesaplanmış aya yazılmaz. Asgari ücretin altında kalan istenirse asgari ücrete çıkarılır.
17. Kesinleşince icra ve nafaka için dosya dosya, BES için toplam ödeme talebi açılır (BES şirketi ayarda yazılıysa). Geri almada talepler kalkar; ödenmiş talep geri almayı durdurur.
18. Pusula kesinleşen dönemde dağıtılır: hesabı olana bildirim, olmayana istenirse PDF e-posta, kalanı elden.

## Ekranlar ve menü

Modül seçicide **Bordro** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Bordro çalışma alanı (açık dönem, eksik puantajlar, onay bekleyen bordro, bu ay işe giren/çıkan, parametre güncelliği uyarısı, ayın adımları ve biten ayların kalan işi) | Çalışma alanı |
| Dönem | Bordro dönemleri, Ay girişleri (tablo ve aktarma), Geçen ayla karşılaştır, Pusula dağıtımı, Puantaj, Değişken girişler, Hesapla ve onayla | Liste, Kayıt, toplu düzenleme tablosu |
| Personel | Ücret tanımları (toplu zam, ücret aktar), Sürekli ödeme ve kesintiler, Avanslar, İcralar, Ücret hesaplayıcı, Ücret pusulalarım | Liste, Kayıt |
| Çıkış | Kıdem ve ihbar hesabı | Kayıt, sihirbaz |
| Yasal | APHB hazırlık, MUHSGK hazırlık, Bordro pusulaları | Rapor, dışa aktarma |
| Ödeme | Ödeme listesi, Banka dosyası | Liste |
| Kurulum | Yasal parametreler, Ödeme ve kesinti türleri, Teşvikler | Liste, Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Sorgu | `GetEmployeeCost(employeeId, period)` | project maliyet hesabı (opsiyonel kullanım) |
| Olay | `payroll.payroll-posted.v1` | dönem, masraf merkezi kırılımında tutarlar |
| Olay | `payroll.payroll-reversed.v1` | geri alma |
| Olay | `payroll.termination-calculated.v1`, `payroll.termination-reversed.v1` | çıkış hesabı kesinleşti, geri alındı |
| Genişleme noktası | `hr.employee-panel` (sağlar) | |
| Genişleme noktası | `payroll.can-post-on-date`, `payroll.period-panel`, `payroll.termination-panel`, `payroll.period-steps` (tanımlar) | accounting: dönem kilidi, muhasebe kaydı paneli ve beyanname adımı |

## İzinler

`payroll.contract.read|manage`, `payroll.timesheet.read|manage`, `payroll.period.calculate|approve|post|reverse`, `payroll.termination.manage`, `payroll.parameter.manage`, `payroll.report`, `payroll.settings.manage`, `payroll.recurring-item.read|manage`, `payroll.contract.bulk`, `payroll.slip.send`, `payroll.my-slip.read` (self servis). Kayıt kuralı: şube veya SGK işyeri bazında.

## Ayarlar

Hesap günü esası (30 gün veya takvim günü), rapor ilk iki gün ödemesi, fazla mesai oranları, yuvarlama, ödeme günü, banka dosya biçimi, teşvik öncelik sırası, yöneticinin astlarının ücretini görmesi, bordro sorumlusu (hatırlatmalar), BES emeklilik şirketi.

## Raporlar

Bordro icmali, personel bazında bordro, işveren maliyeti, SGK prim listesi, vergi listesi, kesinti listesi (icra, nafaka, BES ve diğer), teşvik raporu, kıdem ve ihbar yükümlülüğü, yıllık ücret özeti, masraf merkezi bazında personel gideri.

## Bildirimler

Puantaj ve girişler (dönem sonundan 3 gün önce) → bordro sorumlusu; kesinleşmemiş bordro (ödeme gününden 2 gün önce ve o gün) → bordro sorumlusu; yasal parametrenin süresi dolacak (7 gün önce) → bordro sorumlusu; bordro onaya düştü → onaylayıcı; bordro pusulası hazır → personel.

## Türkiye'ye özgü

Modülün tamamı Türkiye mevzuatına göredir: SGK primleri ve tavanı, işsizlik sigortası, gelir vergisi dilimleri ve kümülatif matrah, damga vergisi, asgari ücret istisnası, engellilik indirimi, SGK teşvikleri, eksik gün kodları, APHB ve MUHSGK, kıdem ve ihbar tazminatı. Tutar ve oranların hiçbiri kitapta sabit verilmemiştir; her yıl değiştikleri için parametredir.

## Özel alanlar

Ücret tanımı.

## Kabul kriterleri

1. Asgari ücretli personelin gelir vergisi ve damga vergisi istisna sonrası sıfırdır.
2. Netten brüte hesapta bulunan brütün tekrar netleştirilmesi hedef nete kuruş farkı olmadan eşittir.
3. Kümülatif matrahı bir sonraki dilime geçen personelin vergisi o ay iki dilimden hesaplanır.
4. 5 gün ücretsiz izinli personelin SGK günü 25, matrahı gün oranında düşer ve eksik gün kodu yazılır.
5. 4 yıl 3 aylık kıdemli personelin ihbar süresi 8 haftadır; kıdem tazminatı tavanı aşan ücrette tavandan hesaplanır.
6. Kesinleşen bordro `payroll.payroll-posted.v1` yayımlar ve finance kuruluysa her personel için ödeme talebi oluşur.
7. Parametresi girilmemiş yıl için bordro hesaplanamaz ve eksik parametre adı gösterilir.

## Sürüm aşamaları

- **MVP:** Ücret tanımı, parametreler, puantaj (hr olaylarıyla), brütten nete ve netten brüte, asgari ücret istisnası, bordro onayı ve olayı, bordro pusulası, ödeme talebi.
- **v1.1:** Teşvikler, APHB ve MUHSGK hazırlık, kıdem/ihbar/izin ücreti, avans ve icra, banka dosyası.
- **Ayın işi (ADR-0085):** ay girişleri ve aktarma, sürekli kalemler, karşılaştırma, toplu zam, kesinti ödemeleri, pusula dağıtımı ve self servis pusula, hatırlatmalar.
- **Sonra:** e-Bildirge entegrasyonu, fark bordrosu otomasyonu.
