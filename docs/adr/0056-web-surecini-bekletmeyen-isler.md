# ADR-0056: Web sürecini bekletmeyen sorgu ve arka plan işleri

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Mimari Kitapçığı v2.1, Bölüm 3.2 ve 6

## Bağlam

SQLite sürücüsü eşzamanlıdır: sorgu bitene kadar süreç başka istek yanıtlamaz. 1 milyon satırlık bir rapor sorgusu bütün kullanıcıları
yaklaşık 0,3 saniye bekletiyordu. Olay, iş ve zamanlama işçileri de aynı süreçteydi.

## Karar

- **Okuma sorguları iş parçacıklarında çalışır.** Her okuma bağlantısı kendi iş parçacığını ve salt okunur bağlantısını kullanır
  (`ReadThread`, `ATLAS_DB_READERS`, varsayılan 4). Repository ve sorgu kodu değişmez. Konsol komutlarında kapalıdır.
- **Yazma ana iş parçacığında kalır,** ama yazma kilidi başka süreçteyse beklerken süreç durmaz: `BEGIN IMMEDIATE` aralıklarla yeniden denenir.
- **`npm start` iki süreç açar.** Gözetmen, sunucu hazır olunca worker'ı başlatır; ikisi birlikte yeniden başlar ve kapanır. Düşen worker artan
  aralıklarla yeniden açılır, web istekleri bu sırada yanıtlanır.
- **`ATLAS_EMBEDDED_WORKER` bu seçimi ezer:** `true` tek süreç, `false` worker'ı işletmeci çalıştırır. Geliştirmede ve PM2 altında, değişken
  tanımlı değilse tek süreç kalır.

## Sonuçlar

- Her okuma iş parçacığının kendi SQLite önbelleği vardır; bellek kullanımı artar.
- Aynı anda dörtten çok ağır rapor çalışırsa sonraki okumalar sıra bekler; süreç durmaz.
- Sorgu sonucunun işlenmesi ve PDF üretimi hâlâ web sürecindedir. Çok uzun belgeler kuyruk işi olarak yazılmalıdır.

## Değerlendirilen alternatifler

- **Yalnızca worker'ı ayırmak:** raporlar web sürecini durdurmaya devam ederdi; iki süreç yazma kilidinde birbirini de bekletirdi.
- **Raporları kuyruğa almak:** ekranda anında açılan raporlar beklemeli hâle gelir, bütün rapor ekranları değişirdi.
