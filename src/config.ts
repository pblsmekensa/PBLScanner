/*
 * Membaca konfigurasi dari environment variable Expo (prefix EXPO_PUBLIC_
 * wajib agar terbaca di sisi aplikasi) dan menyediakannya sebagai satu objek.
 */

// trim() membuang spasi tak sengaja; replace menghapus "/" di akhir URL
// supaya penggabungan seperti `${baseUrl}/tickets/scan` tidak jadi "//tickets/scan"
const baseUrl = (process.env.EXPO_PUBLIC_BASE_URL ?? "")
  .trim()
  .replace(/\/+$/, "");
const scannerKey = (process.env.EXPO_PUBLIC_SCANNER_KEY ?? "").trim();

export const Config = {
  baseUrl,
  scannerKey,
  // Konfigurasi dianggap valid hanya jika kedua nilai terisi
  get isValid(): boolean {
    return baseUrl.length > 0 && scannerKey.length > 0;
  },
};
