-- accounting modülü: yıl sonu kapanışında önerilen vergi karşılığının yüzdesi (iş kuralı 9); boşsa önerilmez.
ALTER TABLE accounting_settings ADD COLUMN tax_rate TEXT NOT NULL DEFAULT '';
