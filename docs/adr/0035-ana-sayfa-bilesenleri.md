# ADR-0035: Ana sayfa bileşenleri ve kişisel düzen

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Ürün sahibi isteği (kişiselleştirilebilir ana sayfa)

## Bağlam

Ana sayfa yalnızca modül kutucuklarını ve onay sayısını gösteriyordu. Kullanıcı güne başlarken işine ait sayıları görmek,
sayfayı kendine göre düzenlemek istiyor. Modüller birbirini ve host'u tanımadan bu sayfaya katkı verebilmelidir.

## Karar

1. Modül, bileşenlerini `registration/widgets.ts` içinde `ctx.widgets.define` ile tanımlar. Üç biçim vardır: sayı (`stat`),
   liste (`list`), grafik (`chart`). Modül HTML üretmez, yalnızca veri döndürür; görünüm host'undur.
2. Her bileşen en az bir izin bildirir. İzni olmayan kullanıcıya bileşen listelenmez, istense de verilmez, kayıtlı düzende
   kalsa da gösterilmez. Veri modülün kendi sorgularından gelir; sorgunun izni ve kayıt kuralları ayrıca uygulanır.
3. Düzen, sıralı bir listedir: bileşen, genişlik (dar, orta, tam), satır sayısı, kısayollar. Izgara koordinatı tutulmaz;
   sıra her ekran genişliğinde geçerlidir.
4. Düzen mevcut kayıtlı görünüm tablosunda (`core_saved_views`) saklanır. Öncelik: kişinin düzeni, şirket varsayılanı,
   modüllerin önerisi (`suggest`). Şirket varsayılanını `base.settings.manage` izni olan belirler.
5. Bir bileşenin hatası yalnızca kendi kutusunda yazılır. Aynı sayfadaki aynı sorgu bir kez çalışır.
6. Karşılama alanı bekleyen işleri sayar ve hızlı işlemleri gösterir. Sayılar `brief` yazan bileşenlerden, düğmeler
   `ctx.widgets.action` kayıtlarından gelir; düğmenin izni gittiği route'un iznidir.

## Sonuçlar

- Yeni modül ana sayfaya host değişmeden bileşen ekler; kapatılan modülün bileşenleri kendiliğinden kaybolur.
- Bileşen verisi sayfa açılışında okunur. Ağır rapor sorguları bileşen yapılmamalıdır.
- Kullanıcıya göre önerilen sayfa yetkileriyle değişir; ayrı rol şablonu gerekmez.

## Değerlendirilen alternatifler

- **Modülün kendi HTML'ini vermesi:** Görünüm birliği ve karanlık tema her modülde yeniden çözülecekti.
- **Serbest ızgara (x, y, en, boy):** Telefonda ayrı düzen ister; kazancı az, bakımı çoktur.
- **Yeni tablo:** Kayıtlı görünüm hizmeti sahiplik, paylaşım ve varsayılanı zaten sağlıyor.
