# ADR-0018: Planlama tahtasında çizelge hesaplanır, yalnızca planlamacının kararı saklanır

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı manufacturing ("Planlama tahtası", kabul kriteri 7); D365 Supply Chain Management Gantt (Resource view)

## Bağlam

Kitapçık tahtayı ister, sonlu kapasite çizelgelemeyi sonraki sürüme bırakır. İş emrinin yalnızca başlangıç ve termin
tarihi, iş merkezinin günlük kapasitesi vardır. Planlanan iş emrinin operasyon satırı henüz yoktur (serbest bırakınca oluşur).

## Karar

- Operasyonların günleri her okumada saf fonksiyonla (`domain/schedule.ts`) hesaplanır: planlanan başlangıçtan ileriye,
  yalnız termin varsa terminden geriye. Bitmemiş iş geçmişe yazılmaz, bugüne taşınır.
- Kapasite sonsuzdur: işler üst üste binebilir; o günün yükü kapasiteyi aşarsa hücre uyarı verir. Yerleştirme planlamacınındır.
- Yalnızca planlamacının kararı saklanır: `manufacturing_op_plans` (iş emri + operasyon sırası → sabit gün, başka iş merkezi).
  Aynı kayıt planlanan ve serbest iş emrinde geçerlidir.
- Tahta iş emrinin başlangıç ve terminini değiştirmez; termin aşılırsa kart uyarır.
- Birim gündür. İş merkezinde çalışma haftası (5, 6, 7 gün) vardır; `hr` kuruluysa resmî tatiller düşülür (opsiyonel bağımlılık).

## Sonuçlar

- İş merkezi, rota ya da iş emri değişince tahta kendiliğinden doğru kalır; yeniden çizelgeleme işi ve bayat veri yoktur.
- Saat bazlı sıra ve otomatik en iyileme yoktur; gelirse `domain/schedule.ts` değişir, saklanan karar aynı kalır.
- MRP süreleri takvim günüyle hesaplamayı sürdürür; aşırı yük tahtada görülür.

## Değerlendirilen alternatifler

- **Operasyon başına tarih saklamak (D365 iş çizelgeleme):** saatlik plana elverir; her değişiklikte yeniden çizelgeleme ister.
- **Sonlu kapasite:** kitapçıkta sonraki sürümdedir.
