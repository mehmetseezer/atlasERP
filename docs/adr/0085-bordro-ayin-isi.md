# ADR-0085: Bordro ayın işini söyler; ay girişleri, sürekli ödemeler, geçen ayla karşılaştırma, toplu zam ve pusula dağıtımı

- **Durum:** Öneri
- **Tarih:** 2027-01-02
- **Kaynak:** Modül Kitapçığı 23 (payroll) iş kuralı 7, 9 ve 10, ADR-0071, ADR-0083 (aynı kalıp), ürün sahibinin isteği (modüllerin gerçek işi yürütmesi)

## Bağlam

Hesap doğruydu, ama bordroyu her ay çıkaran kişinin işi sistemin dışında kalıyordu. Mesai ve eksik gün kişi kişi açılan kayıtlara giriliyor, yol
yardımı ve sendika aidatı her ay yeniden yazılıyordu. Hesabın doğruluğunu görmek için geçen ayın bordrosu ayrı ekranda açılıyordu. Ocak zammı her
personel için ayrı ücret tanımı demekti. Kesilen icra ve BES ödenecek bir iş olarak görünmüyor, pusula çalışana sistemden ulaşmıyordu.

## Karar

- **Ayın adımları saklanmaz, bulunur** (`application/period-journey.ts`): girişler, hesap, karşılaştırma, onay, kesinleşme, ücret ve kesinti ödemesi,
  pusula, beyanname, prim. Çalışma alanı biten ayların kalan işini ve kurulum eksiğini de söyler (`agenda.ts`). Her satır kendi iznine uyar.
- **Beyanname adımını muhasebe bildirir** (`payroll.period-steps`). Muhasebe yoksa ya da vergi takvimi başlamamışsa bordro yalnızca son günü hatırlatır.
- **Ay girişleri tek tablodadır** ve listeden de aktarılır. Kayıtlar puantaj ve değişken girişin kendi komutlarıyla yazılır; bir satır reddedilirse
  hiçbiri yazılmaz.
- **Sürekli kalem ayrı kayıttır** (`payroll_recurring_items`) ve hesapta kendiliğinden eklenir; ay ay değişken giriş üretilmez. Tutar sabit, ücret
  gününe ya da çalışılan güne göredir. Bordroda kullanılmış kalem değişmez, bitirilir.
- **Karşılaştırma nedeni söyler** (`domain/monthly-work.ts`): işe giriş, çıkış, gün, ücret, kalem, vergi dilimi. Yalnızca nedeni bulunamayan belirgin
  fark ve sıfır ödeme işaretlenir. Onayı engellemez.
- **Toplu zam ve ücret aktarma yeni ücret tanımı açar**, eskisi geçmişte kalır. Hesaplanmış aya yazılmaz. Asgari ücretli listede yer almaz; asgari
  ücrete bağlı tanım parametreyle birlikte değişir. Yıl ortasında geçen şirket devreden vergi matrahını aynı listeyle verir.
- **Kesilen para ödeme talebidir.** İcra ve nafaka dosya dosya icra dairesine, BES toplamı ayardaki şirkete. Geri almada kalkar; ödenmiş olan geri
  almayı durdurur. Muhasebede ödeme 369 hesabını kapatır.
- **Pusula dağıtılmadan görünmez.** Hesabı olan personel sistemde görür ve bildirim alır; olmayana istenirse PDF e-postayla gider, kalanı elden verilir.
  Çalışan yalnızca kendi pusulasını açar (`payroll.my-slip.read`), açtığı an yazılır.
- **Hatırlatma ayardaki sorumluya gider** (`payroll.reminders`, her sabah): ay bitmeden üç gün önce girişler, ödeme gününe iki gün kala ve o gün, süresi
  yedi gün sonra dolan parametre.
- **Bütün sayfaları yetkiye takılan menü grubu gösterilmez** (`apps/server/http/shell.ts`). Pusulasına bakan çalışan 403 veren satırlar görüyordu; kural
  bütün modüllerde geçerlidir.

## Sonuçlar

- Hazır "Self servis" rolü bordro modülüne yalnızca kendi pusulasıyla girer. Daha önce kurulmuş şirkette rol elle güncellenir.
- BES şirketi yazılmadan BES ödeme talebi açılmaz; tutar 369 hesabında bekler.
- Beyanname ve prim hâlâ dışarıda verilir; sistem gönderim yapmaz.
- Pusula e-postası şifresiz PDF'tir; gönderim dağıtımda kapatılabilir.
- Yayımlanmamış yasal değer pakette yoktur. Kıdem tavanı gibi dönemlik değerler yayımlanınca girilir; çalışma alanı eksik olanı söyler.

## Değerlendirilen alternatifler

- **Sürekli kalemi her dönem açılışında değişken girişe kopyalamak:** kalem değişince açık dönemdeki kopya eskirdi; iki doğru kaynak olurdu.
- **Farkı belirli bir yüzdeyi aşınca işaretlemek:** ocakta vergi dilimi sıfırlandığı için herkes işaretlenir, gerçek hata arada kaybolurdu.
- **Zammı yürürlükteki tanımın tutarını değiştirerek yapmak:** geçmiş ayın ücreti ve fark bordrosu bozulurdu.
