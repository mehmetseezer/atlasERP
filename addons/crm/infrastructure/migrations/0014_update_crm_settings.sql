-- crm · CRM ayarları: yeni ayarlar (üreten: atlas make:settings --update)
ALTER TABLE crm_settings ADD COLUMN silent_days INTEGER NOT NULL DEFAULT 14;
ALTER TABLE crm_settings ADD COLUMN lead_response_days INTEGER NOT NULL DEFAULT 1;
ALTER TABLE crm_settings ADD COLUMN next_step_rule INTEGER NOT NULL DEFAULT 1;
