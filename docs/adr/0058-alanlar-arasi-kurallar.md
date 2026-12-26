# ADR-0058: Alanlar arası kurallar tanımda

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 02 · Module builder

## Bağlam

"Bitiş tarihi başlangıçtan önce olamaz" ya da "teslim edilince teslim tarihi yazılsın" gibi kurallar her modülde elle yazılıyordu.
Kod yazmayan biri oluşturucuyla tam bir program kuramıyordu.

## Karar

- **Kontrol (`checks`)** iki alanı ya da bir alanla sabiti karşılaştırır; oluşturma ve güncellemede, sunucuda denetlenir. Boş alan
  karşılaştırılmaz: doluluk ayrı bir kuraldır.
- **Düğme koşulu (`when`)** sağlanmadan düğme çalışmaz ve açıklamasını gösterir. Onaydan dönen adımda yeniden denetlenmez.
- **Düğmenin yazdığı değer (`set`)** durumla aynı işlemde yazılır: bugün, basan kullanıcı, başka alan, sabit ya da boş.
- Kurallar üretilen koda düz tablo olarak yazılır; karşılaştırma `@atlas/sdk` içindeki `brokenRules` işlevindedir.

## Sonuçlar

- Anahtar verilmezse üretilen kod değişmez; var olan modüller etkilenmez.
- Koşullu düğmeyi olay dinleyicisi çalıştıramaz.
- İzne bağlı alan kurala giremez: hata metni alanın değerini ele verirdi.

## Değerlendirilen alternatifler

- **Serbest formül dili:** daha güçlüdür, ama yazım hatası çalışırken ortaya çıkar ve bilmeyen kullanıcıya kapalıdır.
