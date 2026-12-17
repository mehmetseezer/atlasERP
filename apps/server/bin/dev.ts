/**
 * Geliştirme girişi. `DEV_MODE=true` önekini npm script'inde yazmak Windows
 * cmd'de çalışmadığı için değişken burada, sunucu yüklenmeden önce kurulur.
 * @adonisjs/vite bu değişkeni görünce Vite dev sunucusunu başlatır.
 */
process.env.DEV_MODE = "true";
await import("./server.ts");
