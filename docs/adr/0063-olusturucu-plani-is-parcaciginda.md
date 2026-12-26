# ADR-0063: Modül Oluşturucu planı ayrı iş parçacığında kurar

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** ADR-0056 (web sürecini bekletmeyen işler), ADR-0059 (hazır programlar)

## Bağlam

"Önizle" ve "Dosyaları yaz" her seferinde bütün planı kuruyordu. Hazır bir programda bu 1,2 saniye, yavaş diskte birkaç kat fazla
sürüyordu; süre boyunca sunucu hiçbir isteği yanıtlamıyor, ekranda da bir işaret görünmüyordu. Sürenin çoğu, aynı sözleşme dosyalarının
tek üretimde onlarca kez ayrıştırılmasıydı.

## Karar

- **Sözleşme bir kez ayrıştırılır.** `readContracts` sonucu, okuduğu dosyaların hiçbiri değişmediyse yeniden kullanır.
- **Planı ayrı iş parçacığı kurar** (`builder_planner.ts`). Oluşturucu açılınca hazırlanır; üretimde Oluşturucu kapalı olduğu için açılmaz.
- **Dosyaları ana iş parçacığı tek seferde yazar.** Yazmadan önce her dosyanın hâlâ planın okuduğu gibi durduğuna bakılır; biri değişmişse
  hiçbiri yazılmaz. Vite yeni ekran dosyasını görünce tarayıcıyı yenilediği için yanıt yazmadan hemen sonra gider.
- **Ekran kilitlenmez.** İş sürerken köşede bildirim durur ve tanım düzenlenebilir. Bu sırada tanım değişirse son hâli yeniden hazırlanır;
  yazılan her zaman önizlenen tanımdır.

## Sonuçlar

- Oluşturucu açıkken TypeScript ayrıştırıcısı ikinci bir iş parçacığında da yüklüdür; geliştirme sürecinin bellek kullanımı artar.
- Kayıt türü ve sayfa ekranlarının açılışındaki tarama ana iş parçacığında kalır, ama aynı önbellekten yararlanır.

## Değerlendirilen alternatifler

- **İş kuyruğu:** kuyruk veritabanında kalıcı iş içindir. Önizleme kaydedilmez, sonucu bekleyen ekran kapanınca anlamı kalmaz.
- **Yalnızca bekleme göstergesi:** sunucu durmaya devam ederdi, diğer sekmeler de beklerdi.
