# ADR-0010: Custom field modeli

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 11.2, 13.1, 13.2

## Bağlam

Kurumlar modüllerin kayıtlarına (örn. Product) ek alan eklemek ister. Bu bir extension point'tir
ve şirket kapsamı, doğrulama, arama ve taşınabilirlik kurallarını etkiler. Bölüm 13.2 iki soruyu
açık bırakmıştı: alan tipi kümesi ve arama/indeksleme stratejisi.

## Karar

- **Model:** Tipli ve company kapsamlı alan eklentisi. Alan tanımları (`custom_field_definitions`)
  ve değerleri (`custom_field_values`) ayrı tablolardadır; sahip modülün tablosuna kolon eklenmez.
- **Alan tipleri (v1):** metin, uzun metin, tam sayı, ondalık (Money/Quantity mantığıyla INTEGER
  minor unit + ölçek; float yok), tarih (ISO-8601 TEXT), evet/hayır, seçim listesi (tek/çoklu),
  başka bir kayda bağlantı (kayıt kimliği + hedef tip).
- **Saklama:** Değer tablosunda tipli kolonlar (`value_text`, `value_int`, `value_date`, …); her
  satır `company_id`, hedef kayıt ve alan kimliği taşır. Tanımda doğrulama kuralları (zorunlu,
  uzunluk, aralık, seçenekler) bulunur; doğrulama yazma anında uygulanır.
- **Arama:** Tanımda "filtrelenebilir" işaretli alanlar için `(company_id, field_id, value_*)`
  indeksi kullanılır. JSON içinde sorgu yapılmaz (Bölüm 7.3, JSON1 yasağı).
- **Uygulama zamanı:** Ürün modülü (Product) öncesinde Core extension point'i olarak.

## Sonuçlar

- Özel alan eklemek migration gerektirmez; şirket kapsamı Scoped Repository kurallarıyla korunur.
- Raporlama özel alanlara yayımlanmış view/read model üzerinden erişir (ADR-0006).

## Değerlendirilen alternatifler

- **JSON kolonu:** Basit, ama sorgu ve indeks JSON1 gerektirir; taşınabilirlik kuralına aykırı.
- **Sahip tabloya dinamik kolon:** Migration ve modül sahipliği kurallarıyla çelişir.
