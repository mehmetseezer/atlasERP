# ADR-0030: Bordro hesabı, mevzuat parametreleri ve ödeme talebi

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı 23 (Bordro), açık karar K4

## Bağlam

Asgari ücret, prim oranı ve vergi dilimi her yıl, bazen yıl içinde değişir. Geçmiş bordro, sonradan değişen bir değerden etkilenmemelidir.
Vergi matrahı aydan aya biriktiği için ayların sırası da sonucu belirler. Ücret bilgisi kişisel veridir.

## Karar

- **Mevzuat değerleri kodda değildir.** Geçerlilik tarihli kayıtlardır; hesap, dönemin son gününde geçerli değeri kullanır. Hazır paket
  (`addons/payroll/resources/parameters/tr.json`) düğmeyle eklenir, her değerin kaynağını taşır ve var olan kaydı değiştirmez.
- **Eksik değer tahmin edilmez.** Gereken değer yoksa hesap durur; eksiklerin ve diğer engellerin tamamı bir arada gösterilir.
- **Pusula anlık kopyadır.** Hesaplanan tutarlar ve satırlar saklanır; rapor ve ekranlar yeniden hesaplamaz.
- **Dönemler sırayla kesinleşir** ve yalnızca son kesin dönem geri alınır. Kullanılmış ücret tanımı değişmez; yeni ücret ayın birinde başlar.
- **Aynı aydaki çıkış ve bordro** birbirinin prim ve vergi matrahını görür; hangisinin önce hesaplandığı kayıtta tutulur.
- **Ödeme finansındır.** Kesinleşen dönem finansta personel başına ödeme talebi açar; talepler tek kasa/banka fişiyle ödenir. Ödenmiş dönem,
  ödeme fişi iptal edilmeden geri alınamaz. `finance` isteğe bağlı bağımlılıktır.
- **Kişisel veri çoğaltılmaz.** Olaylar yalnızca masraf merkezi toplamı taşır. IBAN bordroda saklanmaz; banka dosyası hazırlanırken İK'dan
  okunur ve görüntüleme denetim kaydına yazılır.
- Hesabı yapan kullanıcı bütün personeli görebilmelidir (`hr.employee.read-all`); aksi hâlde eksik personelle bordro oluşurdu.

## Sonuçlar

- Yeni yılın değerleri girilmeden o yılın bordrosu hesaplanamaz.
- Muhasebe `payroll.payroll-posted.v1` olayını henüz tüketmez; bordro fişi ayrı bir dilimdir.
- Geçmiş dönemdeki hata, dönem geri alınarak ya da sonraki ayda ek ödeme/kesintiyle düzeltilir; otomatik fark bordrosu yoktur.

## Değerlendirilen alternatifler

- **Değerleri kod sabiti yapmak:** her mevzuat değişikliği sürüm çıkarmayı gerektirirdi.
- **Pusulayı her açılışta hesaplamak:** geçmiş bordro, değişen parametreyle birlikte değişirdi.
- **Ödemeyi bordroda tutmak:** kasa ve banka bakiyesi iki modülde ayrı izlenirdi.
