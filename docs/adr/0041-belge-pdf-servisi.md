# ADR-0041: Belge PDF'i ve ekli gönderim platform servisidir

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** ADR-0024; Modül Kitapçığı sales, "Kapsam" (PDF/e-posta ile gönderim)

## Bağlam

Teklif ve sipariş yalnızca tarayıcının yazdırma penceresinden çıkıyordu. Müşteriye e-postayla göndermek için dosyayı sunucunun
üretmesi gerekir. Aynı ihtiyaç fatura, irsaliye ve mutabakat mektubunda da var.

## Karar

**Modül belgeyi anlatır, platform çizer.** Modül `PrintDocument` verir (taraflar, bilgiler, satırlar, toplamlar, notlar, karekod) ve
`ctx.documents.pdf` A4 dosya döner. Bütün metinler biçimlenmiş gelir; platform tutar hesaplamaz.

**Çizimi pdfmake yapar.** Sunucuda çalışır, tarayıcı istemez. Bağımlılık yalnızca `apps/server/start/pdf.ts` içindedir; motor
değişirse modüller etkilenmez.

**E-posta kaydın yazışmasından çıkar.** Modül `ctx.correspondence.send` ile ekli ileti yazar. İleti "Yazışma" sekmesine düşer ve
ADR-0024'teki kuyruktan gider. Ek ileti ile birlikte saklanır, yani müşteriye giden dosya sonradan da açılabilir.

## Sonuçlar

- Yazdırma sayfası ile PDF ayrı düzenlerdir; belgeye alan eklenince ikisi de güncellenir.
- Ekler veritabanında yer tutar.
- Modül yalnızca kendi kayıt türleri için ileti yazabilir; kaydı görme ve yazma iznini çağıran komut denetler.

## Değerlendirilen alternatifler

- **Yazdırma sayfasını tarayıcıyla PDF'e çevirmek:** tek düzen yeterdi, ama her kuruluma Chromium ve belleği gerekirdi.
- **Her modülde ayrı PDF kodu:** yazı tipi, sayfa bölme ve antet her modülde yeniden yazılırdı.
