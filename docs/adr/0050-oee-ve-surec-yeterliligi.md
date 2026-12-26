# ADR-0050: OEE ve süreç yeterliliği raporları

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 14 (Üretim) ve 25 (Kalite), eksikler listesi 12. sıra

## Bağlam

İş merkezinin yalnızca bugünkü durumu tutuluyordu; ne kadar durduğu geriye dönük bulunamıyordu. Kalitede ölçümler vardı, ama sürecin toleransa
uygunluğunu gösteren bir hesap yoktu.

## Karar

- **Duruş ayrı kayıttır.** İş merkezi arızaya ya da bakıma geçince kayıt açılır, çıkınca kapanır. OEE'nin kullanılabilirliği bu kayıtlardan bulunur.
- **OEE raporu hesaplanır, saklanmaz.** Kullanılabilirlik × performans × kalite; planlı süre iş merkezinin takviminden, performans ve
  kalite dönemde biten operasyonlardan gelir. Vardiya saati tutulmadığından duruş, günün kapasitesini aşamaz.
- **Cpk muayene ölçümlerinden hesaplanır.** Muayene içi sapma Cp ve Cpk'yi, bütün ölçümlerin sapması Ppk'yi verir. Tek
  ölçümlü muayenede sapma hareketli açıklıktan bulunur. Alt ya da üst sınırı olmayan özellikte yalnızca tek yönlü değer gösterilir.

## Sonuçlar

- Bu sürümden önceki duruşların kaydı yoktur; eski dönemlerin kullanılabilirliği olduğundan yüksek çıkar.

## Değerlendirilen alternatifler

- **Duruşu denetim kaydından türetmek:** denetim kaydı saklama süresine bağlıdır ve rapor kaynağı değildir.
