/**
 * YALNIZCA GELİŞTİRME (ATLAS_DEV_LOGIN=true, NODE_ENV≠production).
 *
 * Geliştirici kimliği o anda kayıtlı bütün izinlere sahiptir. Base modülü
 * etkinse bütün şirketlere, değilse tek geliştirme şirketine üyedir
 * (core-security IdentityBridge). Üretimde bu seçenek açılırsa uygulama
 * başlamaz (start/kernel.ts).
 */
export const DEV_USER_ID = 'dev'
export const DEV_COMPANY_ID = 'dev-company'
