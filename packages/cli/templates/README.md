# Generator şablonları

`atlas module:new` ve `atlas make:entity` komutlarının şablonları (Mimari Kitapçık 9.4, Modül
Kitapçığı "Module builder"). Şablonlar TypeScript işlevleridir; tip denetiminden geçer ve
referans modüllerin (contacts, product, sales) kalıbını üretir.

- `module/` — module.json, composition root, tablolar, izin, menü, rotalar, çalışma alanı.
- `entity/` — migration, sözleşmeler, işleyiciler, controller, liste/kayıt/silme ekranları, test.

Sonraki dilimlerde: durum makinesinden süreç düğmeleri, seçim listesi ve kayıt bağlantısı alan
türleri, görsel düzenleyici (SortableJS + Turbo Frames, 14.4).
