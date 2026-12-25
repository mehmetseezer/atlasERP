# ADR-0023: Builder'da ekip görünürlüğü, izne bağlı alan ve toplu işlem

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Mimari Kitapçığı v2.1 Bölüm 8 (yetkilendirme); Modül Kitapçığı Bölüm 02; `docs/builder-eksikleri.md`

## Bağlam

`hr`, `project` ve `helpdesk` ekip görünürlüğünü, `project` izne bağlı maliyeti ve toplu onayı elle yazdı. Her biri kuralı
liste, kayıt, rapor ve dışa aktarmada ayrı ayrı uyguluyor. Builder yalnızca kaydın sahibini tanıyordu.

## Karar

**Kural sunucuda, tek yerdedir.** Üçü de üretilen uygulama katmanında uygulanır. Ekranın bir alanı ya da düğmeyi
gizlemesi yalnızca kolaylıktır; doğrudan sorgu ve API aynı kuralla karşılaşır.

**Ekip görünürlüğü** `ownership` kuralının parçasıdır, ikinci bir kural değildir. `ownership.team` ekibin alanını
(`field`), üyelik kaydını (`members`) ve isteğe bağlı lider alanını (`lead`) verir. `field: "id"` ise kaydın kendisi ekiptir.

- Ekip ve üyelik aynı modülün builder kayıtlarıdır. Ortak bir ekip kavramı `base`'e konmadı: satış ekibi, destek ekibi
  ve proje ekibi ayrı listelerdir ve ayrı kişiler yönetir.
- Kullanıcı kendi kaydını, ekibinin kaydını ve hem sahibi hem ekibi boş kaydı görür. `read-all` izni kuralı kaldırır.
- `read-all` izni olmayan kullanıcı kaydı yalnızca kendi ekibine taşır, yalnızca kendine ya da ortak ekipteki birine verir.
- Süzgeç veritabanı sorgusundadır; sayfalı listede sayfa ve toplam doğru kalır.

**İzne bağlı alan** alandaki `permission: "cost"` anahtarıdır; izni `<modül>.<kayıt>.read-cost` olur. İzin hem görmeyi hem
değiştirmeyi açar.

- Değer sunucudan çıkmaz: alan boş döner ve adı `withheld` listesinde yazılır. Böylece "boş" ile "göremiyorsunuz" ayrılır.
- İzni olmayan kullanıcı kaydı düzenlerse alan korunur; alana değer gönderirse istek reddedilir.
- Alan rapora, olaya, bildirime, düğme kutusuna, panoya ve başka modülün komutuna konamaz. İzni denetlemeyen bir yoldan
  sızacağı için üretici tanımı reddeder. Zorunlu olamaz; izni olmayan kayıt açamazdı.

**Toplu işlem için yeni komut yoktur.** Düğmede `bulk: true` ya da kayıtta `bulkDelete: true` listeye seçim kutuları koyar.
Sunucu seçilen her kayıt için tekli düğmenin komutunu ayrı işlemde çalıştırır. İzin, görünürlük, sürüm, onay, olay ve denetim
kaydı kendiliğinden aynıdır. Yapılamayan kayıt öbürlerini geri almaz; nedeniyle listelenir.

**Sonradan değişiklik.** Üçü de var olan kayda eklenebilir. Ekip kuralı ve alan izni kaldırılamaz: gizli kayıtlar ve
değerler herkese açılırdı. Görmesi gereken role izin verilir.

## Sonuçlar

- Bu bölümleri kullanmayan tanımların üretilen kodu değişmez.
- Üyelikten çıkarılan kişi ekibin kayıtlarını hemen göremez olur; geçmişe dönük üyelik tutulmaz.
- Seçim ekrandaki sayfayla sınırlıdır (en çok 100 kayıt). Yüzlerce kaydı bir istekte işlemek için arka plan işi gerekir.
- Denetim kaydını okuyabilen yönetici izne bağlı alanın eski ve yeni değerini orada görür.
- `hr`, `project` ve `helpdesk` elle yazılmış kurallarını korur; builder'a taşınmaları ayrı iştir.

## Değerlendirilen alternatifler

- **Ekibi `base`'de tanımlamak:** her modül aynı ekip listesine bağlanır, destek ekibini yöneten kişi satış görünürlüğünü değiştirirdi.
- **Değeri maskelemek ya da yalnızca ekranda gizlemek:** API ve dışa aktarmada değer açık kalır.
- **Toplu işlemi tek komut ve tek işlemde yapmak:** bir kaydın hatası hepsini geri alır; onay ve olay kuralı ikinci kez yazılırdı.
