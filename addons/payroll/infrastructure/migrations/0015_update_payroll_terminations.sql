-- payroll · Kıdem ve ihbar hesabı: kesinleşmeyi geri alma nedeni
ALTER TABLE payroll_terminations ADD COLUMN reverse_reason TEXT NOT NULL DEFAULT '';
