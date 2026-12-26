# ADR-0040: Grafik motoru ve ortak grafik bileşeni

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** ADR-0023; `packages/ui/README.md` "Grafikler"

## Bağlam

Grafik bileşeni elle yazılmış birkaç SVG biçimiydi. Raporlar tek çubuk grafik gösteriyor, kullanıcı türü, ölçüyü ya da kırılımı
değiştiremiyor, grafikten kayda inemiyordu. Module builder'da da aynı birkaç biçim vardı.

## Karar

**Çizimi Apache ECharts yapar** (Apache-2.0, `packages/ui` bağımlılığı). Yalnızca kullanılan parçaları derlenir ve grafik olan
sayfada, grafik ekrana gelince yüklenir (sıkıştırılmış yaklaşık 266 KB). Grafiksiz ekranlar etkilenmez.

**Modüller ECharts'ı bilmez.** Sunucu yalnızca etiket ve sayı gönderir (`ChartProps`, `@atlas/sdk`). Hangi türün veriye uyduğuna
`chart_model.js` karar verir; motor değişirse yalnızca `chart_option.js` ve `chart_engine.js` değişir.

**Yanıltan grafik sunulmaz.** Eksi değerle pay grafiği, toplanamayan ölçüyle yığılmış grafik ve iki farklı dikey eksen yoktur.
Kayıtsız ay sıfır görünür; ortalamada ise boş kalır.

**Grafik tek erişim yolu değildir.** Her grafiğin tablosu sayfadadır; betik yoksa onun yerini tablo alır. Renkler açık ve koyu
temada renk körlüğüne göre denetlenmiştir.

**Tutarlar grafikte sayıya çevrilir.** Yalnızca çizim içindir; yazılan ve kaydedilen tutarlar ondalık metinden gelir.

## Sonuçlar

- Üretilen raporlar gruplama yokken küçük bir pano, kırılım seçilince çok serili tek grafik gösterir. Parçaya tıklanınca o
  kayıtların listesi açılır; süzülemeyen değer bağlantı olmaz.
- Çalışma alanları grafiği rapor sayfasından alır. Rapor izni olmayan kullanıcıda bölüm görünmez.
- Tablodan okunan grafik yalnızca ekrandaki satırları özetler ve bunu yazar.
- Kullanıcının seçtiği tür tarayıcıda saklanır, başka cihaza taşınmaz.

## Değerlendirilen alternatifler

- **Grafana gömmek:** ayrı sunucu, ayrı yetki ve AGPL lisansı getirir; kayda inme ve şirket ayrımı yeniden yazılırdı.
- **Chart.js:** daha küçüktür; ağaç haritası, akış, takvim ve kutu grafiği ayrı eklentilerdedir.
- **Elle SVG:** bağımlılık getirmez, ama 27 türün ipucu, eksen ve yerleşimini bakıma almak gerekirdi.
